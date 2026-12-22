-- Codes fidélité émis automatiquement à partir de la référence de facture.
ALTER TABLE public.promo_codes
  ADD COLUMN IF NOT EXISTS source_reservation_id uuid REFERENCES public.reservations(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS used_at timestamptz,
  ADD COLUMN IF NOT EXISTS used_by_reservation_id uuid REFERENCES public.reservations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reserved_by_reservation_id uuid REFERENCES public.reservations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reserved_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS promo_codes_source_reservation_uidx
  ON public.promo_codes (source_reservation_id) WHERE source_reservation_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS promo_codes_expiry_idx ON public.promo_codes (expires_at);

-- Les codes issus d’une facture ne sont jamais listables par les visiteurs.
DROP POLICY IF EXISTS promo_codes_public_active_read ON public.promo_codes;
CREATE POLICY promo_codes_public_generic_active_read ON public.promo_codes
  FOR SELECT TO anon, authenticated
  USING ((active = true AND source_reservation_id IS NULL) OR public.is_super_admin());

CREATE OR REPLACE FUNCTION public.validate_public_promo_code(p_code text, p_days integer DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_promo public.promo_codes%rowtype;
BEGIN
  IF nullif(trim(coalesce(p_code, '')), '') IS NULL THEN
    RETURN jsonb_build_object('valid', false, 'message', 'Saisissez la référence de votre facture.');
  END IF;
  SELECT pc.* INTO v_promo FROM public.promo_codes pc
    WHERE upper(pc.code) = upper(trim(p_code));
  IF NOT FOUND THEN
    RETURN jsonb_build_object('valid', false, 'message', 'Code inexistant ou incorrect. Vérifiez la référence de votre facture.');
  END IF;
  IF v_promo.used_at IS NOT NULL THEN
    RETURN jsonb_build_object('valid', false, 'message', 'Ce code a déjà été utilisé.');
  END IF;
  IF v_promo.expires_at IS NOT NULL AND v_promo.expires_at <= now() THEN
    RETURN jsonb_build_object('valid', false, 'message', 'Ce code a expiré.');
  END IF;
  IF NOT v_promo.active THEN
    RETURN jsonb_build_object('valid', false, 'message', 'Ce code n’est plus actif.');
  END IF;
  IF v_promo.source_reservation_id IS NOT NULL
     AND v_promo.reserved_by_reservation_id IS NOT NULL THEN
    RETURN jsonb_build_object('valid', false, 'message', 'Ce code est déjà associé à une demande de réservation en cours.');
  END IF;
  IF coalesce(p_days, 0) > 0 AND coalesce(v_promo.minimum_days, 0) > p_days THEN
    RETURN jsonb_build_object('valid', false, 'message', format('Ce code nécessite une location d’au moins %s jour(s).', v_promo.minimum_days));
  END IF;
  RETURN jsonb_build_object(
    'valid', true,
    'message', 'Code valable.',
    'promo', jsonb_build_object(
      'code', v_promo.code,
      'discount_type', v_promo.discount_type,
      'discount_value', v_promo.discount_value,
      'minimum_days', coalesce(v_promo.minimum_days, 0),
      'expires_at', v_promo.expires_at,
      'is_invoice_reference', v_promo.source_reservation_id IS NOT NULL
    )
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.validate_public_promo_code(text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_public_promo_code(text, integer) TO anon, authenticated;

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
  v_promo_candidate numeric := 0;
  v_auto_discount numeric := 0;
  v_rental_before_auto numeric := 0;
  v_promo_code text := null;
  v_promo public.promo_codes%rowtype;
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
      v_rental_before_auto := v_rental;
      IF v_billed_hours > 48 THEN
        v_rental := round(v_rental * CASE WHEN v_days >= 10 THEN 0.90 WHEN v_days >= 5 THEN 0.97 ELSE 1 END);
        v_auto_discount := greatest(0, v_rental_before_auto - v_rental);
      END IF;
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
    -- Le code et la remise automatique sont comparés sur une base non remisée.
    -- Une seule remise est retenue : la plus élevée, sans cumul.
    v_promo_basis := CASE WHEN v_daily_surcharge > 0 THEN v_rental + v_auto_discount ELSE v_base_total + v_auto_discount END;
    v_promo_code := null;
    IF nullif(trim(coalesce(p_payload->>'promo_code','')), '') IS NOT NULL THEN
      SELECT pc.* INTO v_promo
      FROM public.promo_codes pc
      WHERE upper(pc.code) = upper(trim(p_payload->>'promo_code'))
      FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Code inexistant. Vérifiez la référence de votre facture.'; END IF;
      IF v_promo.used_at IS NOT NULL THEN RAISE EXCEPTION 'Ce code a déjà été utilisé.'; END IF;
      IF v_promo.expires_at IS NOT NULL AND v_promo.expires_at <= now() THEN RAISE EXCEPTION 'Ce code a expiré.'; END IF;
      IF NOT v_promo.active THEN RAISE EXCEPTION 'Ce code n’est plus actif.'; END IF;
      IF coalesce(v_promo.minimum_days, 0) > v_days THEN
        RAISE EXCEPTION 'Ce code nécessite une location d’au moins % jour(s).', v_promo.minimum_days;
      END IF;
      IF v_promo.source_reservation_id IS NOT NULL
         AND v_promo.reserved_by_reservation_id IS NOT NULL THEN
        RAISE EXCEPTION 'Ce code est déjà associé à une demande de réservation en cours.';
      END IF;
      v_promo_candidate := CASE WHEN v_promo.discount_type = 'percent'
        THEN v_promo_basis * v_promo.discount_value / 100 ELSE v_promo.discount_value END;
      v_promo_candidate := round(least(v_promo_basis, greatest(0, v_promo_candidate)));
      IF v_promo_candidate > v_auto_discount THEN
        v_discount := v_promo_candidate;
        v_promo_code := upper(trim(p_payload->>'promo_code'));
        v_total := greatest(0, v_base_total + v_auto_discount - v_discount);
      ELSE
        v_discount := 0;
        v_total := greatest(0, v_base_total);
      END IF;
    ELSE
      v_discount := 0;
      v_total := greatest(0, v_base_total);
    END IF;
    v_deposit := greatest(0, coalesce((p_payload->>'deposit_amount')::numeric,0));
    IF v_deposit > v_total THEN RAISE EXCEPTION 'Invalid deposit amount'; END IF;
    IF v_deposit > 0 AND nullif(p_payload->>'payment_method','') IS NULL THEN RAISE EXCEPTION 'Payment method required'; END IF;
    IF coalesce(p_payload->>'payment_method','') NOT IN ('','espece','mobile_money','virement','carte') THEN RAISE EXCEPTION 'Invalid payment method'; END IF;
    IF coalesce(p_payload->>'payment_method','') <> 'mobile_money' AND (nullif(p_payload->>'mobile_reference','') IS NOT NULL OR nullif(p_payload->>'mobile_number','') IS NOT NULL) THEN RAISE EXCEPTION 'Invalid mobile payment details'; END IF;
    IF coalesce((p_payload->>'total_amount')::numeric,-1) <> v_total THEN RAISE EXCEPTION 'Price changed; refresh the quote'; END IF;
  END IF;
  v_owner_confirmation := CASE WHEN v_owner_mode THEN 'pending' ELSE 'not_required' END;
  INSERT INTO public.reservations(vehicle_id, customer_name, customer_phone, whatsapp_phone, customer_email, customer_address, customer_license, customer_cin, cin_is_duplicate, license_acquired_at, license_acquired_place, cin_acquired_at, cin_acquired_place, start_at, end_at, with_driver, rental_type, rate_12h, rate_24h, daily_rate, days, extra_fees, total_amount, deposit_amount, payment_method, mobile_reference, mobile_number, notes, status, trip_from, trip_to, delivery_fee, recovery_fee, chauffeur_fee, promo_code, promo_discount, terms_accepted_at, owner_confirmation_status, distance_band, distance_km, minimum_days, quote_requested, quote_reason)
  VALUES (v_vehicle.id, trim(p_payload->>'customer_name'), trim(p_payload->>'customer_phone'), nullif(p_payload->>'whatsapp_phone',''), nullif(p_payload->>'customer_email',''), nullif(p_payload->>'customer_address',''), nullif(p_payload->>'customer_license',''), nullif(p_payload->>'customer_cin',''), coalesce((p_payload->>'cin_is_duplicate')::boolean,false), nullif(p_payload->>'license_acquired_at','')::date, nullif(p_payload->>'license_acquired_place',''), nullif(p_payload->>'cin_acquired_at','')::date, nullif(p_payload->>'cin_acquired_place',''), v_start, v_end, coalesce((p_payload->>'with_driver')::boolean,false), coalesce(nullif(p_payload->>'rental_type',''),'day'), v_rate12 + v_daily_surcharge, CASE WHEN v_rate24 IS NULL THEN 0 ELSE v_rate24 + v_daily_surcharge END, v_rate12 + v_daily_surcharge, v_days, v_delivery + v_recovery, v_total, CASE WHEN v_owner_mode THEN 0 ELSE v_deposit END, CASE WHEN v_owner_mode THEN null ELSE nullif(p_payload->>'payment_method','') END, CASE WHEN v_owner_mode THEN null ELSE nullif(p_payload->>'mobile_reference','') END, CASE WHEN v_owner_mode THEN null ELSE nullif(p_payload->>'mobile_number','') END, nullif(p_payload->>'notes',''), 'pre_reserved'::public.reservation_status, nullif(p_payload->>'trip_from',''), nullif(p_payload->>'trip_to',''), v_delivery, v_recovery, v_chauffeur, v_promo_code, v_discount, now(), v_owner_confirmation, v_band, nullif(p_payload->>'distance_km','')::numeric, v_minimum_days, v_quote_requested, v_quote_reason)
  RETURNING reservations.id, reservations.reference INTO v_id, v_reference;
  RETURN QUERY SELECT v_id, v_reference;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reserve_invoice_reference_promo_on_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_promo public.promo_codes%rowtype;
  v_previous_status public.reservation_status;
BEGIN
  IF nullif(trim(coalesce(NEW.promo_code, '')), '') IS NULL OR coalesce(NEW.promo_discount, 0) <= 0 THEN
    RETURN NEW;
  END IF;
  SELECT pc.* INTO v_promo FROM public.promo_codes pc
    WHERE upper(pc.code) = upper(trim(NEW.promo_code))
      AND pc.source_reservation_id IS NOT NULL
    FOR UPDATE;
  IF NOT FOUND THEN RETURN NEW; END IF; -- Les promotions manuelles restent hors de ce cycle.
  IF v_promo.used_at IS NOT NULL THEN RAISE EXCEPTION 'Ce code a déjà été utilisé.'; END IF;
  IF v_promo.expires_at IS NOT NULL AND v_promo.expires_at <= now() THEN RAISE EXCEPTION 'Ce code a expiré.'; END IF;
  IF NOT v_promo.active THEN RAISE EXCEPTION 'Ce code n’est plus actif.'; END IF;
  IF v_promo.reserved_by_reservation_id IS NOT NULL
     AND v_promo.reserved_by_reservation_id IS DISTINCT FROM NEW.id THEN
    SELECT r.status INTO v_previous_status
      FROM public.reservations r WHERE r.id = v_promo.reserved_by_reservation_id;
    IF FOUND AND v_previous_status IS DISTINCT FROM 'cancelled'::public.reservation_status THEN
      RAISE EXCEPTION 'Ce code est déjà associé à une réservation en cours. Annulez cette demande avant de réessayer.';
    END IF;
    UPDATE public.promo_codes SET reserved_by_reservation_id = NULL, reserved_at = NULL
      WHERE id = v_promo.id AND used_at IS NULL;
  END IF;
  UPDATE public.promo_codes SET reserved_by_reservation_id = NEW.id, reserved_at = now()
    WHERE id = v_promo.id AND used_at IS NULL;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_invoice_reference_promo_on_cancel()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM NEW.status
     AND NOT coalesce(NEW.invoice_released, false) THEN
    UPDATE public.promo_codes SET reserved_by_reservation_id = NULL, reserved_at = NULL
      WHERE reserved_by_reservation_id = NEW.id AND used_at IS NULL;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.consume_and_issue_invoice_reference_promo()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_promo public.promo_codes%rowtype;
BEGIN
  IF OLD.invoice_released IS TRUE OR NEW.invoice_released IS NOT TRUE OR coalesce(NEW.deposit_amount, 0) <= 0 THEN
    RETURN NEW;
  END IF;
  IF nullif(trim(coalesce(NEW.promo_code, '')), '') IS NOT NULL THEN
    SELECT pc.* INTO v_promo FROM public.promo_codes pc
      WHERE upper(pc.code) = upper(trim(NEW.promo_code))
        AND pc.source_reservation_id IS NOT NULL
      FOR UPDATE;
    IF FOUND THEN
      IF v_promo.used_at IS NOT NULL THEN RAISE EXCEPTION 'Ce code a déjà été utilisé.'; END IF;
      IF v_promo.reserved_by_reservation_id IS DISTINCT FROM NEW.id THEN
        RAISE EXCEPTION 'Le code promo n’est plus réservé à cette demande. Vérifiez la réservation avant de valider l’acompte.';
      END IF;
      UPDATE public.promo_codes
        SET active = false, used_at = now(), used_by_reservation_id = NEW.id,
            reserved_by_reservation_id = NULL, reserved_at = NULL
        WHERE id = v_promo.id;
    END IF;
  END IF;
  -- Une facture multi-périodes est représentée par plusieurs réservations,
  -- mais son code de fidélité est rattaché à sa référence de groupe unique.
  IF NEW.booking_group_id IS NOT NULL
     AND NEW.booking_group_reference IS DISTINCT FROM NEW.reference THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.promo_codes pc
      WHERE upper(pc.code) = upper(NEW.reference)
        AND pc.source_reservation_id IS DISTINCT FROM NEW.id) THEN
    RAISE EXCEPTION 'Impossible de créer le code fidélité : cette référence existe déjà comme code promo.';
  END IF;
  INSERT INTO public.promo_codes
    (code, discount_type, discount_value, active, minimum_days, source_reservation_id, expires_at)
  VALUES
    (NEW.reference, 'percent', 5, true, 0, NEW.id, now() + interval '3 months')
  ON CONFLICT (source_reservation_id) WHERE source_reservation_id IS NOT NULL DO NOTHING;
  IF NOT EXISTS (SELECT 1 FROM public.promo_codes pc
      WHERE pc.source_reservation_id = NEW.id AND upper(pc.code) = upper(NEW.reference)) THEN
    RAISE EXCEPTION 'Impossible de créer le code fidélité lié à cette facture.';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS reservations_reserve_invoice_promo ON public.reservations;
CREATE TRIGGER reservations_reserve_invoice_promo
  AFTER INSERT ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION public.reserve_invoice_reference_promo_on_insert();

DROP TRIGGER IF EXISTS reservations_release_invoice_promo ON public.reservations;
CREATE TRIGGER reservations_release_invoice_promo
  AFTER UPDATE OF status ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION public.release_invoice_reference_promo_on_cancel();

DROP TRIGGER IF EXISTS reservations_issue_invoice_promo ON public.reservations;
CREATE TRIGGER reservations_issue_invoice_promo
  AFTER UPDATE OF invoice_released ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION public.consume_and_issue_invoice_reference_promo();

-- Conserver le contrat OTP déployé; ne lui ajouter que les deux champs promo.
CREATE OR REPLACE FUNCTION public.get_public_invoice_by_otp(p_reference text, p_phone text, p_otp text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_reservation_id uuid;
  v_attempts integer;
  v_result jsonb;
BEGIN
  SELECT r.id INTO v_reservation_id
  FROM public.reservations r
  WHERE r.reference = left(trim(p_reference), 100)
    AND regexp_replace(coalesce(r.customer_phone, ''), '[^0-9]', '', 'g') = regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g')
  LIMIT 1;
  IF v_reservation_id IS NULL THEN RETURN NULL; END IF;

  INSERT INTO public.public_invoice_otp_attempts AS attempts(reservation_id, window_started_at, attempt_count, updated_at)
  VALUES(v_reservation_id, now(), 1, now())
  ON CONFLICT(reservation_id) DO UPDATE
  SET attempt_count = CASE WHEN attempts.window_started_at < now() - interval '1 hour' THEN 1 ELSE attempts.attempt_count + 1 END,
      window_started_at = CASE WHEN attempts.window_started_at < now() - interval '1 hour' THEN now() ELSE attempts.window_started_at END,
      updated_at = now()
  RETURNING attempt_count INTO v_attempts;
  IF v_attempts > 10 THEN RETURN NULL; END IF;

  SELECT jsonb_build_object(
    'reservation', jsonb_build_object(
      'id', r.id,
      'reference', r.reference,
      'customer_name', r.customer_name,
      'customer_phone', r.customer_phone,
      'customer_email', r.customer_email,
      'customer_address', r.customer_address,
      'customer_license', r.customer_license,
      'customer_cin', r.customer_cin,
      'cin_is_duplicate', r.cin_is_duplicate,
      'start_at', r.start_at,
      'end_at', r.end_at,
      'days', r.days,
      'rental_type', r.rental_type,
      'total_amount', r.total_amount,
      'deposit_amount', r.deposit_amount,
      'payment_method', r.payment_method,
      'delivery_fee', r.delivery_fee,
      'recovery_fee', r.recovery_fee,
      'chauffeur_fee', r.chauffeur_fee,
      'trip_from', r.trip_from,
      'trip_to', r.trip_to,
      'with_driver', r.with_driver,
      'promo_code', r.promo_code,
      'promo_discount', r.promo_discount
    ),
    'vehicle', jsonb_build_object(
      'name', v.name,
      'make', v.make,
      'model', v.model,
      'registration_number', v.registration_number,
      'driver_mode', v.driver_mode
    ),
    'owner', jsonb_build_object(
      'name', coalesce(nullif(ap.business_name, ''), CASE WHEN v.owner_user_id IS NULL THEN 'ANDRIANASOLO Volandrato' ELSE ap.display_name END),
      'address', coalesce(nullif(ap.business_address, ''), CASE WHEN v.owner_user_id IS NULL THEN '67 HA Nord-Ouest, Antananarivo, 101' ELSE '' END),
      'phone', coalesce(nullif(ap.business_phone, ''), CASE WHEN v.owner_user_id IS NULL THEN '034 91 207 26' ELSE '' END),
      'email', coalesce(ap.business_email, ''),
      'legal_id', coalesce(ap.business_legal_id, '')
    )
  ) INTO v_result
  FROM public.reservations r
  JOIN public.vehicles v ON v.id = r.vehicle_id
  LEFT JOIN public.account_profiles ap ON ap.user_id = v.owner_user_id
  WHERE r.id = v_reservation_id
    AND r.invoice_released = true
    AND r.otp_code = left(trim(p_otp), 20);
  RETURN v_result;
END;
$function$;
