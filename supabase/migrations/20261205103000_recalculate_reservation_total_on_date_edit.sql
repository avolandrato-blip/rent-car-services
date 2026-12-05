-- Date edits from the admin also update the total supplied by the admin UI.
-- The existing date RPC remains responsible for all availability guards.
CREATE OR REPLACE FUNCTION public.update_reservation_dates_and_total(
  p_reservation_id uuid,
  p_start_at timestamptz,
  p_end_at timestamptz,
  p_total_amount numeric
)
RETURNS TABLE (
  reservation_id uuid,
  start_at timestamptz,
  end_at timestamptz,
  days integer,
  total_amount numeric,
  payment_status public.payment_status
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_reservation public.reservations%ROWTYPE;
  v_updated public.reservations%ROWTYPE;
  v_paid numeric;
BEGIN
  IF p_total_amount IS NULL OR p_total_amount < 0 THEN
    RAISE EXCEPTION 'Invalid reservation total' USING ERRCODE = '22023';
  END IF;

  SELECT r.* INTO v_reservation
    FROM public.reservations AS r
   WHERE r.id = p_reservation_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reservation not found or access denied' USING ERRCODE = '42501';
  END IF;

  v_paid := greatest(coalesce(v_reservation.deposit_amount, 0), 0);
  IF EXISTS (SELECT 1 FROM public.payments AS p WHERE p.reservation_id = p_reservation_id) THEN
    SELECT greatest(v_paid, coalesce(sum(p.amount), 0)) INTO v_paid
      FROM public.payments AS p WHERE p.reservation_id = p_reservation_id;
  END IF;
  IF p_total_amount < v_paid THEN
    RAISE EXCEPTION 'The total cannot be lower than payments already recorded' USING ERRCODE = '22023';
  END IF;

  PERFORM public.update_confirmed_reservation_dates(p_reservation_id, p_start_at, p_end_at);

  UPDATE public.reservations AS r
     SET total_amount = p_total_amount,
         payment_status = CASE
           WHEN p_total_amount > 0 AND v_paid >= p_total_amount THEN 'paid'::public.payment_status
           WHEN v_paid > 0 THEN 'partial'::public.payment_status
           ELSE 'pending'::public.payment_status
         END,
         updated_at = now()
   WHERE r.id = p_reservation_id
   RETURNING r.* INTO v_updated;

  RETURN QUERY SELECT v_updated.id, v_updated.start_at, v_updated.end_at,
    v_updated.days, v_updated.total_amount, v_updated.payment_status;
END;
$function$;

REVOKE ALL ON FUNCTION public.update_reservation_dates_and_total(uuid, timestamptz, timestamptz, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_reservation_dates_and_total(uuid, timestamptz, timestamptz, numeric) TO authenticated;
