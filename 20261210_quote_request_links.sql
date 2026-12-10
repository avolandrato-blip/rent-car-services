-- Add destination details and expiring bearer links for client quote PDFs.
ALTER TABLE public.quote_requests
  ADD COLUMN IF NOT EXISTS destination text,
  ADD COLUMN IF NOT EXISTS access_token_hash text,
  ADD COLUMN IF NOT EXISTS access_token_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS whatsapp_status text NOT NULL DEFAULT 'pending';

ALTER TABLE public.quote_requests
  ALTER COLUMN customer_address DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS quote_requests_access_token_hash_uidx
  ON public.quote_requests (access_token_hash)
  WHERE access_token_hash IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'quote_requests_whatsapp_status_check'
      AND conrelid = 'public.quote_requests'::regclass
  ) THEN
    ALTER TABLE public.quote_requests
      ADD CONSTRAINT quote_requests_whatsapp_status_check
      CHECK (whatsapp_status IN ('pending', 'prepared', 'sent', 'failed'));
  END IF;
END;
$$;

-- Replace the old return signature: the client submits a request, while an admin
-- separately creates a temporary link after reviewing it.
DROP FUNCTION IF EXISTS public.create_public_quote(jsonb);
CREATE FUNCTION public.create_public_quote(p_payload jsonb)
RETURNS TABLE (id uuid, reference text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO pg_catalog, public, extensions
AS $$
DECLARE
  new_id uuid;
  new_reference text;
  customer_name_value text;
  phone_value text;
  destination_value text;
  zone_value text;
  start_value timestamptz;
  end_value timestamptz;
  vehicle_id_value uuid;
  selected_vehicle public.vehicles%ROWTYPE;
  rate_value numeric;
  day_count integer;
BEGIN
  customer_name_value := nullif(trim(p_payload->>'customer_name'), '');
  phone_value := nullif(trim(p_payload->>'whatsapp_phone'), '');
  destination_value := nullif(trim(p_payload->>'destination'), '');
  zone_value := p_payload->>'zone';

  IF customer_name_value IS NULL OR length(customer_name_value) > 120 THEN
    RAISE EXCEPTION 'Nom du client requis (120 caractères maximum)';
  END IF;
  IF phone_value IS NULL OR length(phone_value) > 32 THEN
    RAISE EXCEPTION 'Numéro WhatsApp requis';
  END IF;
  IF destination_value IS NULL OR length(destination_value) > 250 THEN
    RAISE EXCEPTION 'Destination requise (250 caractères maximum)';
  END IF;
  IF zone_value IS NULL OR zone_value NOT IN ('city', 'under_150', 'over_150') THEN
    RAISE EXCEPTION 'Zone invalide';
  END IF;
  IF nullif(p_payload->>'vehicle_id', '') IS NULL THEN
    RAISE EXCEPTION 'Véhicule requis';
  END IF;
  vehicle_id_value := (p_payload->>'vehicle_id')::uuid;
  start_value := (p_payload->>'start_at')::timestamptz;
  end_value := (p_payload->>'end_at')::timestamptz;
  IF start_value IS NULL OR end_value IS NULL OR end_value <= start_value THEN
    RAISE EXCEPTION 'Période de location invalide';
  END IF;
  day_count := greatest(1, ceil(extract(epoch FROM (end_value - start_value)) / 86400)::integer);
  IF day_count > 365 THEN
    RAISE EXCEPTION 'La période maximale est de 365 jours';
  END IF;

  SELECT * INTO selected_vehicle
  FROM public.vehicles
  WHERE id = vehicle_id_value AND status = 'available';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Véhicule indisponible ou introuvable';
  END IF;

  IF zone_value = 'city' THEN
    rate_value := coalesce(nullif(selected_vehicle.price_per_day, 0), nullif(selected_vehicle.price_12h, 0), nullif(selected_vehicle.price_24h, 0));
  ELSIF zone_value = 'under_150' THEN
    IF selected_vehicle.province_under_150_mode = 'unavailable' THEN
      RAISE EXCEPTION 'Cette zone n’est pas disponible pour ce véhicule';
    ELSIF selected_vehicle.province_under_150_mode = 'price' THEN
      rate_value := nullif(selected_vehicle.province_under_150_price, 0);
    END IF;
  ELSE
    IF selected_vehicle.province_over_150_mode = 'unavailable' THEN
      RAISE EXCEPTION 'Cette zone n’est pas disponible pour ce véhicule';
    ELSIF selected_vehicle.province_over_150_mode = 'price' THEN
      rate_value := nullif(selected_vehicle.province_over_150_price, 0);
    END IF;
  END IF;

  new_reference := 'DEV-' || to_char(now(), 'YYYYMMDD-HH24MISS') || '-' || upper(substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 4));
  INSERT INTO public.quote_requests (
    reference, vehicle_id, start_at, end_at, customer_name, customer_first_name,
    whatsapp_phone, customer_address, destination, zone, daily_rate, days, total_amount
  ) VALUES (
    new_reference, vehicle_id_value, start_value, end_value, customer_name_value, NULL,
    phone_value, NULL, destination_value, zone_value, rate_value, day_count,
    CASE WHEN rate_value IS NULL THEN NULL ELSE rate_value * day_count END
  ) RETURNING quote_requests.id, quote_requests.reference INTO new_id, new_reference;

  RETURN QUERY SELECT new_id, new_reference;
END;
$$;
REVOKE ALL ON FUNCTION public.create_public_quote(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_public_quote(jsonb) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_quote_access_link(p_quote_id uuid)
RETURNS TABLE (access_token text, expires_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO pg_catalog, public, extensions
AS $$
DECLARE
  raw_token text;
  token_expiry timestamptz;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.account_profiles profile
    WHERE profile.user_id = auth.uid()
      AND profile.role = 'super_admin'
      AND profile.is_active = true
      AND (profile.access_ends_on IS NULL OR profile.access_ends_on >= current_date)
  ) THEN
    RAISE EXCEPTION 'Accès réservé à l’administration';
  END IF;

  PERFORM 1 FROM public.quote_requests WHERE id = p_quote_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Demande de devis introuvable';
  END IF;

  raw_token := encode(extensions.gen_random_bytes(32), 'hex');
  token_expiry := now() + interval '14 days';
  UPDATE public.quote_requests
  SET access_token_hash = encode(extensions.digest(raw_token, 'sha256'), 'hex'),
      access_token_expires_at = token_expiry
  WHERE id = p_quote_id;

  RETURN QUERY SELECT raw_token, token_expiry;
END;
$$;
REVOKE ALL ON FUNCTION public.create_quote_access_link(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_quote_access_link(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_public_quote_by_token(p_token text)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path TO pg_catalog, public, extensions
AS $$
  SELECT jsonb_build_object(
    'reference', q.reference,
    'customer_name', q.customer_name,
    'start_at', q.start_at,
    'end_at', q.end_at,
    'destination', q.destination,
    'zone', q.zone,
    'daily_rate', q.daily_rate,
    'days', q.days,
    'total_amount', q.total_amount,
    'created_at', q.created_at,
    'vehicle', CASE WHEN v.id IS NULL THEN NULL ELSE jsonb_build_object(
      'name', v.name, 'make', v.make, 'model', v.model, 'uid', v.uid
    ) END
  )
  FROM public.quote_requests q
  LEFT JOIN public.vehicles v ON v.id = q.vehicle_id
  WHERE p_token IS NOT NULL
    AND length(p_token) = 64
    AND q.access_token_hash = encode(extensions.digest(trim(p_token), 'sha256'), 'hex')
    AND q.access_token_expires_at > now()
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.get_public_quote_by_token(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_quote_by_token(text) TO anon, authenticated;
