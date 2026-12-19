CREATE OR REPLACE FUNCTION public.enforce_public_booking_start_date_cutoff()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF auth.role() = 'anon'
       AND NEW.start_at IS NOT NULL
       AND (NEW.start_at AT TIME ZONE 'Indian/Antananarivo')::date < DATE '2027-01-15' THEN
        RAISE EXCEPTION 'Les réservations en ligne doivent commencer à partir du 15 janvier 2027.'
            USING ERRCODE = '22023';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS reservations_public_start_date_cutoff ON public.reservations;

CREATE TRIGGER reservations_public_start_date_cutoff
    BEFORE INSERT ON public.reservations
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_public_booking_start_date_cutoff();
