-- Support multiple vehicles and independent rental periods in one public quote request.
ALTER TABLE public.quote_requests
  ADD COLUMN IF NOT EXISTS items jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'quote_requests_items_array_check'
      AND conrelid = 'public.quote_requests'::regclass
  ) THEN
    ALTER TABLE public.quote_requests
      ADD CONSTRAINT quote_requests_items_array_check
      CHECK (jsonb_typeof(items) = 'array');
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_public_quote(p_payload jsonb)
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
  items_input jsonb;
  items_snapshot jsonb := '[]'::jsonb;
  item_value jsonb;
  line_snapshot jsonb;
  selected_vehicle public.vehicles%ROWTYPE;
  vehicle_id_value uuid;
  first_vehicle_id uuid;
  start_value timestamptz;
  end_value timestamptz;
  first_start_value timestamptz;
  first_end_value timestamptz;
  rate_value numeric;
  first_rate_value numeric;
  line_total numeric;
  known_total numeric := 0;
  total_value numeric;
  line_days integer;
  total_days_value integer := 0;
  line_number integer := 0;
  all_prices_known boolean := true;
BEGIN
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'Données de devis invalides';
  END IF;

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

  -- Keep compatibility with clients that still send the former one-vehicle payload.
  IF coalesce(p_payload ? 'items', false) THEN
    items_input := p_payload->'items';
    IF jsonb_typeof(items_input) <> 'array' THEN
      RAISE EXCEPTION 'La liste des voitures et périodes est invalide';
    END IF;
  ELSIF nullif(p_payload->>'vehicle_id', '') IS NOT NULL THEN
    items_input := jsonb_build_array(jsonb_build_object(
      'vehicle_id', p_payload->>'vehicle_id',
      'start_at', p_payload->>'start_at',
      'end_at', p_payload->>'end_at'
    ));
  ELSE
    RAISE EXCEPTION 'Ajoutez au moins une voiture et une période';
  END IF;

  IF jsonb_array_length(items_input) < 1 THEN
    RAISE EXCEPTION 'Ajoutez au moins une voiture et une période';
  END IF;

  FOR item_value IN SELECT value FROM jsonb_array_elements(items_input)
  LOOP
    line_number := line_number + 1;
    IF jsonb_typeof(item_value) <> 'object' OR nullif(item_value->>'vehicle_id', '') IS NULL THEN
      RAISE EXCEPTION 'Véhicule requis à la ligne %', line_number;
    END IF;

    vehicle_id_value := (item_value->>'vehicle_id')::uuid;
    start_value := nullif(item_value->>'start_at', '')::timestamptz;
    end_value := nullif(item_value->>'end_at', '')::timestamptz;
    IF start_value IS NULL OR end_value IS NULL OR end_value <= start_value THEN
      RAISE EXCEPTION 'Période invalide à la ligne %', line_number;
    END IF;
    line_days := greatest(1, ceil(extract(epoch FROM (end_value - start_value)) / 86400)::integer);
    IF line_days > 365 THEN
      RAISE EXCEPTION 'La période maximale est de 365 jours par voiture';
    END IF;

    SELECT * INTO selected_vehicle
    FROM public.vehicles
    WHERE id = vehicle_id_value AND status = 'available';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Véhicule indisponible ou introuvable à la ligne %', line_number;
    END IF;

    rate_value := NULL;
    IF zone_value = 'city' THEN
      rate_value := coalesce(nullif(selected_vehicle.price_per_day, 0), nullif(selected_vehicle.price_12h, 0), nullif(selected_vehicle.price_24h, 0));
    ELSIF zone_value = 'under_150' THEN
      IF selected_vehicle.province_under_150_mode = 'unavailable' THEN
        RAISE EXCEPTION 'Cette zone n’est pas disponible pour %', selected_vehicle.name;
      ELSIF selected_vehicle.province_under_150_mode = 'price' THEN
        rate_value := nullif(selected_vehicle.province_under_150_price, 0);
      END IF;
    ELSE
      IF selected_vehicle.province_over_150_mode = 'unavailable' THEN
        RAISE EXCEPTION 'Cette zone n’est pas disponible pour %', selected_vehicle.name;
      ELSIF selected_vehicle.province_over_150_mode = 'price' THEN
        rate_value := nullif(selected_vehicle.province_over_150_price, 0);
      END IF;
    END IF;

    line_total := CASE WHEN rate_value IS NULL THEN NULL ELSE rate_value * line_days END;
    IF rate_value IS NULL THEN
      all_prices_known := false;
    ELSE
      known_total := known_total + line_total;
    END IF;

    IF line_number = 1 THEN
      first_vehicle_id := vehicle_id_value;
      first_start_value := start_value;
      first_end_value := end_value;
      first_rate_value := rate_value;
    END IF;

    line_snapshot := jsonb_build_object(
      'vehicle_id', vehicle_id_value,
      'vehicle_name', selected_vehicle.name,
      'vehicle_make', selected_vehicle.make,
      'vehicle_model', selected_vehicle.model,
      'vehicle_uid', selected_vehicle.uid,
      'start_at', start_value,
      'end_at', end_value,
      'destination', destination_value,
      'zone', zone_value,
      'days', line_days,
      'daily_rate', rate_value,
      'total_amount', line_total
    );
    items_snapshot := items_snapshot || jsonb_build_array(line_snapshot);
    total_days_value := total_days_value + line_days;
  END LOOP;

  total_value := CASE WHEN all_prices_known THEN known_total ELSE NULL END;
  new_reference := 'DEV-' || to_char(now(), 'YYYYMMDD-HH24MISS') || '-' || upper(substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 4));
  INSERT INTO public.quote_requests (
    reference, vehicle_id, start_at, end_at, customer_name, customer_first_name,
    whatsapp_phone, customer_address, destination, zone, daily_rate, days, total_amount, items
  ) VALUES (
    new_reference, first_vehicle_id, first_start_value, first_end_value,
    customer_name_value, NULL, phone_value, NULL, destination_value, zone_value,
    first_rate_value, total_days_value, total_value, items_snapshot
  ) RETURNING quote_requests.id, quote_requests.reference INTO new_id, new_reference;

  RETURN QUERY SELECT new_id, new_reference;
END;
$$;
REVOKE ALL ON FUNCTION public.create_public_quote(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_public_quote(jsonb) TO anon, authenticated;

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
    'items', coalesce(q.items, '[]'::jsonb),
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
