-- Les véhicules per_booking ont déjà leurs tarifs client majorés de 30 000 Ar/jour
-- par la fonction de provisionnement. Ne jamais ajouter une seconde marge fixe.
CREATE OR REPLACE FUNCTION public.partner_calculate_reservation_quote(
  p_vehicle_id uuid,
  p_start_at timestamptz,
  p_end_at timestamptz,
  p_with_driver boolean,
  p_delivery boolean,
  p_recovery boolean,
  p_distance_band text DEFAULT '0_30'
)
RETURNS TABLE(
  billed_days integer,
  rate_12h numeric,
  rate_24h numeric,
  rental_amount numeric,
  delivery_fee numeric,
  recovery_fee numeric,
  chauffeur_fee numeric,
  total_amount numeric
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v public.vehicles%rowtype;
  v_hours numeric;
  v_days integer;
  v_band_rate numeric;
  v_rental numeric;
  v_rate12 numeric;
  v_rate24 numeric;
  v_daily_surcharge numeric := 0;
  v_compensation_mode text;
  v_delivery numeric := 0;
  v_recovery numeric := 0;
  v_chauffeur numeric := 0;
BEGIN
  IF p_start_at IS NULL OR p_end_at IS NULL OR p_end_at <= p_start_at THEN
    RAISE EXCEPTION 'Période de location invalide.' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v FROM public.vehicles WHERE id=p_vehicle_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Véhicule introuvable.' USING ERRCODE='22023'; END IF;

  SELECT ap.partner_compensation_mode INTO v_compensation_mode
  FROM public.account_profiles ap
  WHERE ap.user_id=v.owner_user_id AND ap.role='partner';
  IF v_compensation_mode='per_booking' THEN v_daily_surcharge := 30000; END IF;

  v_hours := extract(epoch FROM (p_end_at-p_start_at))/3600;
  v_days := greatest(1, ceil(v_hours/24.0)::integer);
  IF v_days > 730 THEN RAISE EXCEPTION 'La période dépasse la durée maximale autorisée.' USING ERRCODE='22023'; END IF;
  v_rate12 := coalesce(nullif(v.price_12h,0), v.price_per_day, 0);
  IF v_rate12 <= 0 THEN RAISE EXCEPTION 'Le tarif 12 h du véhicule est manquant.' USING ERRCODE='22023'; END IF;
  -- Les tarifs publics utilisés ci-dessous intègrent déjà la majoration journalière.
  v_rate24 := coalesce(nullif(v.price_24h,0),greatest(0,v_rate12-v_daily_surcharge)*2+v_daily_surcharge);
  IF coalesce(p_distance_band,'0_30') = '0_30' THEN
    IF v_hours <= 12 THEN v_rental := v_rate12;
    ELSIF v_hours <= 24 THEN v_rental := v_rate24;
    ELSE v_rental := v_rate24 * ceil(v_hours/24.0)::integer;
    END IF;
  ELSE
    v_band_rate := CASE p_distance_band
      WHEN '30_100' THEN coalesce(v.price_30_100_per_day,0)
      WHEN '100_200' THEN coalesce(v.price_100_200_per_day,0)
      WHEN 'over_200' THEN coalesce(v.price_over_200_per_day,0)
      ELSE 0 END;
    IF v_band_rate <= 0 THEN RAISE EXCEPTION 'Le tarif du palier sélectionné n’est pas défini.' USING ERRCODE='22023'; END IF;
    v_rental := v_band_rate * v_days;
  END IF;
  IF coalesce(p_delivery,false) THEN v_delivery := 20000; END IF;
  IF coalesce(p_recovery,false) THEN v_recovery := 20000; END IF;
  IF coalesce(p_with_driver,false) THEN v_chauffeur := coalesce(v.driver_fee,30000) * v_days; END IF;
  RETURN QUERY SELECT v_days, v_rate12, v_rate24, v_rental,
    v_delivery, v_recovery, v_chauffeur,
    v_rental+v_delivery+v_recovery+v_chauffeur;
END;
$function$;
REVOKE ALL ON FUNCTION public.partner_calculate_reservation_quote(uuid,timestamptz,timestamptz,boolean,boolean,boolean,text) FROM PUBLIC, anon, authenticated;

-- Publier uniquement le montant de majoration nécessaire au calcul client.
-- Les tarifs eux-mêmes restent les tarifs client incluant déjà cette majoration.
CREATE OR REPLACE VIEW public.public_fleet_vehicles
WITH (security_barrier = true, security_invoker = false)
AS
SELECT
  v.id,
  v.name,
  v.slug,
  v.description,
  v.price_per_day,
  v.transmission,
  v.fuel,
  v.seats,
  v.status,
  v.image_urls,
  v.make,
  v.model,
  v.price_12h,
  v.price_24h,
  v.driver_mode,
  v.driver_fee,
  v.extra_driver_fee,
  CASE WHEN v.owner_whatsapp_enabled THEN v.owner_phone ELSE NULL::text END AS owner_phone,
  v.owner_whatsapp_enabled,
  v.contract_start_date,
  v.contract_end_date,
  v.province_under_150_mode,
  v.province_under_150_price,
  v.province_over_150_mode,
  v.province_over_150_price,
  v.price_30_100_per_day,
  v.price_100_200_per_day,
  v.price_over_200_per_day,
  v.uid,
  CASE WHEN ap.partner_compensation_mode = 'per_booking' THEN 30000::numeric ELSE 0::numeric END AS partner_daily_surcharge
FROM public.vehicles v
LEFT JOIN public.account_profiles ap
  ON ap.user_id = v.owner_user_id AND ap.role = 'partner'
WHERE v.status = 'available'::public.vehicle_status
  AND (v.contract_end_date IS NULL OR v.contract_end_date >= (now() AT TIME ZONE 'Indian/Antananarivo')::date);

-- Autorité de calcul côté serveur. Les réductions automatiques et codes promo
-- sont calculés sur le tarif de base; la majoration reste intégralement due.
CREATE OR REPLACE FUNCTION public.create_public_distance_reservation(p_payload jsonb)
RETURNS TABLE(id uuid, reference text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_vehicle public.vehicles%rowtype;
  v_id uuid;
  v_reference text;
  v_start timestamptz;
  v_end timestamptz;
  v_hours numeric;
  v_billed_hours integer;
  v_days integer;
  v_rate12 numeric;
  v_rate24 numeric;
  v_rental numeric := 0;
  v_delivery numeric := 0;
  v_recovery numeric := 0;
  v_chauffeur numeric := 0;
  v_base_total numeric := 0;
  v_promo_basis numeric := 0;
  v_daily_surcharge numeric := 0;
  v_surcharge_total numeric := 0;
  v_discount numeric := 0;
  v_total numeric := 0;
  v_deposit numeric := 0;
  v_with_driver boolean;
  v_extra_driver_requested boolean;
  v_owner_confirmation text;
  v_owner_mode boolean := false;
  v_compensation_mode text;
  v_band text;
  v_band_rate numeric := 0;
  v_minimum_days integer := 1;
  v_quote_requested boolean := false;
  v_quote_reason text := null;
BEGIN
  IF coalesce(jsonb_typeof(p_payload),'') <> 'object' THEN RAISE EXCEPTION 'Invalid reservation payload'; END IF;
  v_start := (p_payload->>'start_at')::timestamptz;
  v_end := (p_payload->>'end_at')::timestamptz;
  IF v_start IS NULL OR v_end IS NULL OR v_end <= v_start THEN RAISE EXCEPTION 'Invalid booking dates'; END IF;
  IF nullif(trim(coalesce(p_payload->>'customer_name','')),'') IS NULL OR nullif(regexp_replace(coalesce(p_payload->>'customer_phone',''),'[^0-9]','','g'),'') IS NULL THEN RAISE EXCEPTION 'Customer name and phone are required'; END IF;
  IF nullif(p_payload->>'terms_accepted_at','') IS NULL THEN RAISE EXCEPTION 'Terms acceptance required'; END IF;
  SELECT * INTO v_vehicle FROM public.vehicles v
  WHERE v.id = (p_payload->>'vehicle_id')::uuid AND v.status = 'available';
  IF NOT FOUND THEN RAISE EXCEPTION 'Vehicle unavailable'; END IF;
  IF v_vehicle.contract_start_date IS NOT NULL AND (v_start AT TIME ZONE 'Indian/Antananarivo')::date < v_vehicle.contract_start_date THEN RAISE EXCEPTION 'Vehicle contract has not started'; END IF;
  IF v_vehicle.contract_end_date IS NOT NULL AND (v_end AT TIME ZONE 'Indian/Antananarivo')::date > v_vehicle.contract_end_date THEN RAISE EXCEPTION 'Vehicle contract does not cover these dates'; END IF;
  IF EXISTS (SELECT 1 FROM public.maintenance m WHERE m.vehicle_id = v_vehicle.id AND m.start_at < v_end AND m.end_at > v_start) THEN RAISE EXCEPTION 'Vehicle is in maintenance for these dates' USING ERRCODE = '23P01'; END IF;

  SELECT ap.partner_compensation_mode INTO v_compensation_mode
  FROM public.account_profiles ap
  WHERE ap.user_id = v_vehicle.owner_user_id AND ap.role = 'partner';
  IF v_compensation_mode = 'per_booking' THEN v_daily_surcharge := 30000; END IF;

  v_hours := extract(epoch FROM (v_end - v_start)) / 3600;
  v_billed_hours := greatest(1, ceil(v_hours)::integer);
  v_days := greatest(1, ceil(v_hours / 24)::integer);
  v_rate12 := greatest(0, coalesce(v_vehicle.price_12h, v_vehicle.price_per_day, 0) - v_daily_surcharge);
  v_rate24 := CASE WHEN coalesce(v_vehicle.price_24h, 0) > 0 THEN greatest(0, v_vehicle.price_24h - v_daily_surcharge) ELSE null END;
  v_with_driver := coalesce((p_payload->>'with_driver')::boolean, false);
  v_extra_driver_requested := coalesce((p_payload->>'extra_driver_requested')::boolean, v_with_driver);
  v_owner_mode := coalesce(v_vehicle.owner_whatsapp_enabled, false) AND nullif(trim(coalesce(v_vehicle.owner_phone, '')), '') IS NOT NULL;
  v_band := nullif(p_payload->>'distance_band','');
  IF v_band IS NULL THEN RAISE EXCEPTION 'Distance band required'; END IF;
  IF v_band NOT IN ('0_30','30_100','100_200','over_200') THEN RAISE EXCEPTION 'Invalid distance band'; END IF;
  IF v_band = '0_30' THEN
    IF v_rate12 <= 0 THEN RAISE EXCEPTION 'Vehicle has no valid 12-hour price'; END IF;
    IF v_billed_hours <= 12 THEN v_rental := v_rate12;
    ELSIF v_rate24 IS NULL THEN v_quote_requested := true; v_quote_reason := 'Tarif 24 heures non renseigné';
    ELSIF v_billed_hours <= 24 THEN v_rental := v_rate24;
    ELSIF v_billed_hours <= 36 THEN v_rental := v_rate24 + v_rate12;
    ELSIF v_billed_hours <= 48 THEN v_rental := v_rate24 * 2;
    ELSE
      v_rental := v_rate12 * v_days;
      IF v_billed_hours > 48 THEN v_rental := round(v_rental * CASE WHEN v_days >= 10 THEN 0.90 WHEN v_days >= 5 THEN 0.97 ELSE 1 END); END IF;
    END IF;
  ELSE
    v_band_rate := CASE v_band
      WHEN '30_100' THEN greatest(0, coalesce(v_vehicle.price_30_100_per_day, 0) - v_daily_surcharge)
      WHEN '100_200' THEN greatest(0, coalesce(v_vehicle.price_100_200_per_day, 0) - v_daily_surcharge)
      ELSE greatest(0, coalesce(v_vehicle.price_over_200_per_day, 0) - v_daily_surcharge)
    END;
    IF v_band_rate <= 0 THEN v_quote_requested := true; v_quote_reason := 'Tarif du palier non renseigné'; ELSE v_rental := v_band_rate * v_days; END IF;
  END IF;
  IF coalesce((p_payload->>'quote_requested')::boolean, false) THEN
    v_quote_requested := true;
    v_quote_reason := coalesce(nullif(p_payload->>'quote_reason',''), v_quote_reason, 'Demande de devis client');
  END IF;
  IF v_quote_requested THEN
    v_rental := 0; v_delivery := 0; v_recovery := 0; v_chauffeur := 0; v_total := 0; v_deposit := 0;
  ELSE
    v_delivery := CASE WHEN coalesce((p_payload->>'delivery_requested')::boolean,false) THEN 20000 ELSE 0 END;
    v_recovery := CASE WHEN coalesce((p_payload->>'recovery_requested')::boolean,false) THEN 20000 ELSE 0 END;
    v_chauffeur := CASE
      WHEN v_vehicle.driver_mode = 'with_driver' AND v_extra_driver_requested THEN coalesce(v_vehicle.extra_driver_fee,0) * v_days
      WHEN v_vehicle.driver_mode <> 'with_driver' AND v_extra_driver_requested THEN coalesce(v_vehicle.driver_fee,30000) * v_days
      ELSE 0 END;
    v_surcharge_total := v_daily_surcharge * v_days;
    v_base_total := v_rental + v_delivery + v_recovery + v_chauffeur + v_surcharge_total;
    v_promo_basis := CASE WHEN v_daily_surcharge > 0 THEN v_rental ELSE v_base_total END;
    IF nullif(p_payload->>'promo_code','') IS NOT NULL THEN
      SELECT CASE WHEN pc.discount_type = 'percent' THEN v_promo_basis * pc.discount_value / 100 ELSE pc.discount_value END
      INTO v_discount FROM public.promo_codes pc
      WHERE upper(pc.code) = upper(trim(p_payload->>'promo_code')) AND pc.active = true LIMIT 1;
      IF v_discount IS NULL THEN RAISE EXCEPTION 'Promotion code is invalid or inactive'; END IF;
      v_discount := round(least(v_promo_basis, greatest(0, v_discount)));
    END IF;
    v_total := greatest(0, v_base_total - v_discount);
    v_deposit := greatest(0, coalesce((p_payload->>'deposit_amount')::numeric,0));
    IF v_deposit > v_total THEN RAISE EXCEPTION 'Invalid deposit amount'; END IF;
    IF v_deposit > 0 AND nullif(p_payload->>'payment_method','') IS NULL THEN RAISE EXCEPTION 'Payment method required'; END IF;
    IF coalesce(p_payload->>'payment_method','') NOT IN ('','espece','mobile_money','virement','carte') THEN RAISE EXCEPTION 'Invalid payment method'; END IF;
    IF coalesce(p_payload->>'payment_method','') <> 'mobile_money' AND (nullif(p_payload->>'mobile_reference','') IS NOT NULL OR nullif(p_payload->>'mobile_number','') IS NOT NULL) THEN RAISE EXCEPTION 'Invalid mobile payment details'; END IF;
    IF coalesce((p_payload->>'total_amount')::numeric,-1) <> v_total THEN RAISE EXCEPTION 'Price changed; refresh the quote'; END IF;
  END IF;
  v_owner_confirmation := CASE WHEN v_owner_mode THEN 'pending' ELSE 'not_required' END;
  INSERT INTO public.reservations(vehicle_id, customer_name, customer_phone, whatsapp_phone, customer_email, customer_address, customer_license, customer_cin, cin_is_duplicate, license_acquired_at, license_acquired_place, cin_acquired_at, cin_acquired_place, start_at, end_at, with_driver, rental_type, rate_12h, rate_24h, daily_rate, days, extra_fees, total_amount, deposit_amount, payment_method, mobile_reference, mobile_number, notes, status, trip_from, trip_to, delivery_fee, recovery_fee, chauffeur_fee, promo_code, promo_discount, terms_accepted_at, owner_confirmation_status, distance_band, distance_km, minimum_days, quote_requested, quote_reason)
  VALUES (v_vehicle.id, trim(p_payload->>'customer_name'), trim(p_payload->>'customer_phone'), nullif(p_payload->>'whatsapp_phone',''), nullif(p_payload->>'customer_email',''), nullif(p_payload->>'customer_address',''), nullif(p_payload->>'customer_license',''), nullif(p_payload->>'customer_cin',''), coalesce((p_payload->>'cin_is_duplicate')::boolean,false), nullif(p_payload->>'license_acquired_at','')::date, nullif(p_payload->>'license_acquired_place',''), nullif(p_payload->>'cin_acquired_at','')::date, nullif(p_payload->>'cin_acquired_place',''), v_start, v_end, coalesce((p_payload->>'with_driver')::boolean,false), coalesce(nullif(p_payload->>'rental_type',''),'day'), v_rate12 + v_daily_surcharge, CASE WHEN v_rate24 IS NULL THEN 0 ELSE v_rate24 + v_daily_surcharge END, v_rate12 + v_daily_surcharge, v_days, v_delivery + v_recovery, v_total, CASE WHEN v_owner_mode THEN 0 ELSE v_deposit END, CASE WHEN v_owner_mode THEN null ELSE nullif(p_payload->>'payment_method','') END, CASE WHEN v_owner_mode THEN null ELSE nullif(p_payload->>'mobile_reference','') END, CASE WHEN v_owner_mode THEN null ELSE nullif(p_payload->>'mobile_number','') END, nullif(p_payload->>'notes',''), 'pre_reserved'::public.reservation_status, nullif(p_payload->>'trip_from',''), nullif(p_payload->>'trip_to',''), v_delivery, v_recovery, v_chauffeur, nullif(p_payload->>'promo_code',''), v_discount, now(), v_owner_confirmation, v_band, nullif(p_payload->>'distance_km','')::numeric, v_minimum_days, v_quote_requested, v_quote_reason)
  RETURNING reservations.id, reservations.reference INTO v_id, v_reference;
  RETURN QUERY SELECT v_id, v_reference;
END;
$function$;
