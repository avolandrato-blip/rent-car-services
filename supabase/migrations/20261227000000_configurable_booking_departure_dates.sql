CREATE OR REPLACE FUNCTION public.enforce_public_booking_start_date_cutoff()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_settings jsonb;
    v_min_text text;
    v_max_text text;
    v_min_date date := DATE '2027-01-15';
    v_max_date date;
    v_start_date date;
BEGIN
    IF auth.role() = 'anon' AND NEW.start_at IS NOT NULL THEN
        SELECT s.settings
          INTO v_settings
          FROM public.site_settings AS s
         WHERE s.id = true;

        v_min_text := NULLIF(trim(v_settings #>> '{booking,departure_start_min}'), '');
        v_max_text := NULLIF(trim(v_settings #>> '{booking,departure_start_max}'), '');

        IF v_min_text IS NOT NULL THEN
            BEGIN
                v_min_date := v_min_text::date;
            EXCEPTION WHEN others THEN
                v_min_date := DATE '2027-01-15';
            END;
        END IF;

        IF v_max_text IS NOT NULL THEN
            BEGIN
                v_max_date := v_max_text::date;
            EXCEPTION WHEN others THEN
                v_max_date := NULL;
            END;
        END IF;

        v_start_date := (NEW.start_at AT TIME ZONE 'Indian/Antananarivo')::date;

        IF v_start_date < v_min_date THEN
            RAISE EXCEPTION 'Le départ en ligne doit être à partir du %.', to_char(v_min_date, 'DD/MM/YYYY')
                USING ERRCODE = '22023';
        END IF;

        IF v_max_date IS NOT NULL AND v_start_date > v_max_date THEN
            RAISE EXCEPTION 'Le départ en ligne doit être au plus tard le %.', to_char(v_max_date, 'DD/MM/YYYY')
                USING ERRCODE = '22023';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS reservations_public_start_date_cutoff ON public.reservations;

CREATE TRIGGER reservations_public_start_date_cutoff
    BEFORE INSERT ON public.reservations
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_public_booking_start_date_cutoff();
