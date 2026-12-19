CREATE OR REPLACE FUNCTION public.prevent_closed_public_bookings()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_online_closed boolean := false;
BEGIN
    IF auth.role() = 'anon' THEN
        SELECT coalesce((s.settings #>> '{booking,online_open}') = 'false', false)
          INTO v_online_closed
          FROM public.site_settings AS s
         WHERE s.id = true;

        IF coalesce(v_online_closed, false) THEN
            RAISE EXCEPTION 'Les réservations en ligne sont temporairement fermées.'
                USING ERRCODE = 'P0001';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS reservations_prevent_closed_public_bookings ON public.reservations;

CREATE TRIGGER reservations_prevent_closed_public_bookings
    BEFORE INSERT ON public.reservations
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_closed_public_bookings();
