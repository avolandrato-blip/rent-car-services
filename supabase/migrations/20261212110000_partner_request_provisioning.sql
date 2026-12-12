-- Provisionnement sûr des comptes partenaires à partir des demandes soumises.
-- Cette migration est livrée uniquement comme fichier; elle n'est pas appliquée ici.

ALTER TABLE public.partner_requests
  ADD COLUMN IF NOT EXISTS review_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS partner_user_id uuid REFERENCES public.account_profiles(user_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS accepted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS rejected_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS rejected_at timestamptz;

ALTER TABLE public.partner_requests DROP CONSTRAINT IF EXISTS partner_requests_status_check;
UPDATE public.partner_requests SET status = 'pending' WHERE status = 'new';
ALTER TABLE public.partner_requests ALTER COLUMN status SET DEFAULT 'pending';
ALTER TABLE public.partner_requests
  ADD CONSTRAINT partner_requests_status_check
  CHECK (status IN ('pending', 'contacted', 'accepted', 'rejected', 'archived'));

-- Le formulaire P2P ne repose pas sur un statut de candidature générique.
ALTER TABLE public.account_profiles
  ADD COLUMN IF NOT EXISTS partner_contract_start_date date,
  ADD COLUMN IF NOT EXISTS partner_contract_duration_months integer,
  ADD COLUMN IF NOT EXISTS partner_compensation_mode text,
  ADD COLUMN IF NOT EXISTS partner_monthly_fee numeric NOT NULL DEFAULT 150000,
  ADD COLUMN IF NOT EXISTS partner_whatsapp text,
  ADD COLUMN IF NOT EXISTS partner_phone_2 text,
  ADD COLUMN IF NOT EXISTS partner_cin text;

ALTER TABLE public.account_profiles
  DROP CONSTRAINT IF EXISTS account_profiles_partner_duration_check,
  DROP CONSTRAINT IF EXISTS account_profiles_partner_compensation_mode_check,
  DROP CONSTRAINT IF EXISTS account_profiles_partner_monthly_fee_check;
ALTER TABLE public.account_profiles
  ADD CONSTRAINT account_profiles_partner_duration_check
    CHECK (partner_contract_duration_months IS NULL OR partner_contract_duration_months IN (3, 6, 12, 24)),
  ADD CONSTRAINT account_profiles_partner_compensation_mode_check
    CHECK (partner_compensation_mode IS NULL OR partner_compensation_mode IN ('per_booking', 'monthly')),
  ADD CONSTRAINT account_profiles_partner_monthly_fee_check
    CHECK (partner_monthly_fee >= 0);

ALTER TABLE public.vehicles
  ADD COLUMN IF NOT EXISTS gps_installed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS max_distance_km text,
  ADD COLUMN IF NOT EXISTS year integer;

-- Prix contractuels confidentiels : ils ne sont jamais ajoutés à public_fleet_vehicles.
CREATE TABLE IF NOT EXISTS public.partner_vehicle_rates (
  vehicle_id uuid NOT NULL REFERENCES public.vehicles(id) ON DELETE CASCADE,
  partner_user_id uuid NOT NULL REFERENCES public.account_profiles(user_id) ON DELETE CASCADE,
  rate_12h numeric,
  rate_24h numeric,
  rate_per_day numeric,
  rate_30_100_per_day numeric,
  rate_100_200_per_day numeric,
  rate_over_200_per_day numeric,
  driver_fee numeric,
  extra_driver_fee numeric,
  delivery_fee numeric,
  recovery_fee numeric,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (vehicle_id, partner_user_id),
  CONSTRAINT partner_vehicle_rates_nonnegative CHECK (
    (rate_12h IS NULL OR rate_12h >= 0) AND
    (rate_24h IS NULL OR rate_24h >= 0) AND
    (rate_per_day IS NULL OR rate_per_day >= 0) AND
    (rate_30_100_per_day IS NULL OR rate_30_100_per_day >= 0) AND
    (rate_100_200_per_day IS NULL OR rate_100_200_per_day >= 0) AND
    (rate_over_200_per_day IS NULL OR rate_over_200_per_day >= 0) AND
    (driver_fee IS NULL OR driver_fee >= 0) AND
    (extra_driver_fee IS NULL OR extra_driver_fee >= 0) AND
    (delivery_fee IS NULL OR delivery_fee >= 0) AND
    (recovery_fee IS NULL OR recovery_fee >= 0)
  )
);
ALTER TABLE public.partner_vehicle_rates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.partner_vehicle_rates FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.partner_vehicle_rates TO authenticated;
GRANT ALL ON TABLE public.partner_vehicle_rates TO service_role;
DROP POLICY IF EXISTS partner_vehicle_rates_private_read ON public.partner_vehicle_rates;
CREATE POLICY partner_vehicle_rates_private_read ON public.partner_vehicle_rates
  FOR SELECT TO authenticated
  USING (
    (SELECT public.is_super_admin())
    OR (
      partner_user_id = (SELECT auth.uid())
      AND (SELECT public.has_active_partner_access())
      AND EXISTS (
        SELECT 1 FROM public.vehicles v
        WHERE v.id = partner_vehicle_rates.vehicle_id
          AND v.owner_user_id = (SELECT auth.uid())
      )
    )
  );

-- Les demandes ne sont plus accessibles directement aux rôles web.
ALTER TABLE public.partner_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS partner_requests_public_insert ON public.partner_requests;
DROP POLICY IF EXISTS partner_requests_authenticated_read ON public.partner_requests;
DROP POLICY IF EXISTS partner_requests_authenticated_update ON public.partner_requests;
DROP POLICY IF EXISTS partner_requests_superadmin_read ON public.partner_requests;
DROP POLICY IF EXISTS partner_requests_superadmin_update ON public.partner_requests;
REVOKE ALL ON TABLE public.partner_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON TABLE public.partner_requests TO authenticated;
CREATE POLICY partner_requests_superadmin_read ON public.partner_requests
  FOR SELECT TO authenticated USING ((SELECT public.is_super_admin()));
CREATE POLICY partner_requests_superadmin_update ON public.partner_requests
  FOR UPDATE TO authenticated
  USING ((SELECT public.is_super_admin()))
  WITH CHECK ((SELECT public.is_super_admin()));

CREATE OR REPLACE FUNCTION public.submit_partner_request(p_request jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_request_type text;
  v_payload jsonb;
  v_contact_name text;
  v_phone text;
  v_email text;
  v_duration integer;
  v_duration_numeric numeric;
  v_vehicle jsonb;
  v_rates jsonb;
  v_key text;
  v_value numeric;
  v_vehicle_count integer;
  v_id uuid;
  v_legacy_duration integer;
  v_legacy_duration_numeric numeric;
BEGIN
  IF jsonb_typeof(p_request) <> 'object' THEN
    RAISE EXCEPTION 'La demande doit être un objet JSON.' USING ERRCODE = '22023';
  END IF;

  v_request_type := p_request->>'request_type';
  v_payload := CASE WHEN jsonb_typeof(p_request->'payload') = 'object' THEN p_request->'payload' ELSE p_request END;
  IF v_request_type NOT IN ('vehicle_owner', 'business_quote') THEN
    RAISE EXCEPTION 'Type de demande invalide.' USING ERRCODE = '22023';
  END IF;
  v_contact_name := btrim(coalesce(v_payload->>'contact_name', ''));
  v_phone := btrim(coalesce(v_payload->>'phone', ''));
  v_email := btrim(coalesce(v_payload->>'email', ''));
  IF char_length(v_contact_name) < 2 OR char_length(v_contact_name) > 120
     OR char_length(v_phone) < 5 OR char_length(v_phone) > 32
     OR (v_email <> '' AND char_length(v_email) > 254) THEN
    RAISE EXCEPTION 'Coordonnées invalides.' USING ERRCODE = '22023';
  END IF;

  IF v_request_type = 'vehicle_owner' THEN
    IF jsonb_typeof(v_payload->'duration_months') <> 'number' THEN
      RAISE EXCEPTION 'Durée contractuelle invalide.' USING ERRCODE = '22023';
    END IF;
    v_duration_numeric := (v_payload->>'duration_months')::numeric;
    IF v_duration_numeric <> trunc(v_duration_numeric) THEN
      RAISE EXCEPTION 'La durée contractuelle doit être un nombre entier.' USING ERRCODE = '22023';
    END IF;
    v_duration := v_duration_numeric::integer;
    IF v_duration NOT IN (3, 6, 12, 24) THEN
      RAISE EXCEPTION 'Durée contractuelle invalide.' USING ERRCODE = '22023';
    END IF;
    IF jsonb_typeof(v_payload->'vehicles') <> 'array' THEN
      RAISE EXCEPTION 'La liste des véhicules est invalide.' USING ERRCODE = '22023';
    END IF;
    v_vehicle_count := jsonb_array_length(v_payload->'vehicles');
    IF v_vehicle_count < 1 OR v_vehicle_count > 5 THEN
      RAISE EXCEPTION 'La demande doit contenir de 1 à 5 véhicules.' USING ERRCODE = '22023';
    END IF;
    FOR v_vehicle IN SELECT value FROM jsonb_array_elements(v_payload->'vehicles') AS items(value) LOOP
      IF jsonb_typeof(v_vehicle) <> 'object' THEN
        RAISE EXCEPTION 'Informations véhicule invalides.' USING ERRCODE = '22023';
      END IF;
      IF jsonb_typeof(v_vehicle->'gps_installed') <> 'boolean' THEN
        RAISE EXCEPTION 'La déclaration GPS de chaque véhicule est requise.' USING ERRCODE = '22023';
      END IF;
      IF char_length(btrim(coalesce(v_vehicle->>'make',''))) NOT BETWEEN 1 AND 80
         OR char_length(btrim(coalesce(v_vehicle->>'model',''))) NOT BETWEEN 1 AND 100
         OR jsonb_typeof(v_vehicle->'seats') <> 'number'
         OR (v_vehicle->>'seats')::numeric <> trunc((v_vehicle->>'seats')::numeric)
         OR (v_vehicle->>'seats')::integer NOT BETWEEN 1 AND 30
         OR coalesce(v_vehicle->>'max_distance_km','') NOT IN ('30','100','200','over_200') THEN
        RAISE EXCEPTION 'Les caractéristiques du véhicule sont incomplètes ou invalides.' USING ERRCODE = '22023';
      END IF;
      IF nullif(v_vehicle->>'year','') IS NOT NULL AND (
        jsonb_typeof(v_vehicle->'year') <> 'number'
        OR (v_vehicle->>'year')::numeric <> trunc((v_vehicle->>'year')::numeric)
        OR (v_vehicle->>'year')::integer NOT BETWEEN 1900 AND extract(year FROM now())::integer + 1
      ) THEN
        RAISE EXCEPTION 'Année du véhicule invalide.' USING ERRCODE = '22023';
      END IF;
      v_rates := CASE WHEN jsonb_typeof(v_vehicle->'rates') = 'object' THEN v_vehicle->'rates' ELSE v_vehicle END;
      FOREACH v_key IN ARRAY ARRAY[
        'partner_price_12h','partner_price_24h','partner_price_per_day','partner_price_30_100_per_day',
        'partner_price_100_200_per_day','partner_price_over_200_per_day','partner_price_driver_per_day',
        'partner_price_delivery','partner_price_recovery'
      ] LOOP
        IF jsonb_typeof(v_rates->v_key) <> 'number' THEN
          RAISE EXCEPTION 'Tous les tarifs partenaires sont obligatoires.' USING ERRCODE = '22023';
        END IF;
      END LOOP;
      FOREACH v_key IN ARRAY ARRAY[
        'rate_12h','rate_24h','rate_per_day','rate_30_100_per_day','rate_100_200_per_day','rate_over_200_per_day',
        'price_12h','price_24h','price_per_day','price_30_100_per_day','price_100_200_per_day','price_over_200_per_day',
        'partner_price_12h','partner_price_24h','partner_price_per_day','partner_price_30_100_per_day',
        'partner_price_100_200_per_day','partner_price_over_200_per_day','partner_price_driver_per_day',
        'partner_price_delivery','partner_price_recovery',
        'driver_fee','extra_driver_fee','delivery_fee','recovery_fee','driver','delivery','recovery',
        '12h','24h','day','30_100','100_200','over_200'
      ] LOOP
        IF v_rates ? v_key THEN
          IF jsonb_typeof(v_rates->v_key) <> 'number' THEN
            RAISE EXCEPTION 'Tarif invalide.' USING ERRCODE = '22023';
          END IF;
          v_value := (v_rates->>v_key)::numeric;
          IF v_value < 0 THEN RAISE EXCEPTION 'Les tarifs ne peuvent pas être négatifs.' USING ERRCODE = '22023'; END IF;
        END IF;
      END LOOP;
    END LOOP;
  ELSE
    -- Compatibilité avec business_quote et les clés du formulaire historique.
    IF jsonb_typeof(v_payload->'duration_days') = 'number' THEN
      v_legacy_duration_numeric := (v_payload->>'duration_days')::numeric;
      IF v_legacy_duration_numeric <> trunc(v_legacy_duration_numeric) THEN
        RAISE EXCEPTION 'La durée de la demande entreprise doit être un nombre entier.' USING ERRCODE = '22023';
      END IF;
      v_legacy_duration := v_legacy_duration_numeric::integer;
    ELSE
      v_legacy_duration := NULL;
    END IF;
    IF v_legacy_duration IS NULL OR v_legacy_duration < 1 OR v_legacy_duration > 365
       OR char_length(btrim(coalesce(v_payload->>'company_name',''))) > 160
       OR char_length(btrim(coalesce(v_payload->>'car_type',''))) > 120
       OR char_length(btrim(coalesce(v_payload->>'route',''))) > 500 THEN
      RAISE EXCEPTION 'Demande entreprise invalide.' USING ERRCODE = '22023';
    END IF;
  END IF;

  INSERT INTO public.partner_requests(request_type, payload, status)
  VALUES (v_request_type, v_payload, 'pending')
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_partner_request(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_partner_request(jsonb) TO anon, authenticated;
