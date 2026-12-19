CREATE OR REPLACE VIEW public.partner_calendar_reservations
WITH (security_barrier = true)
AS
SELECT DISTINCT
    r.vehicle_id,
    r.start_at,
    r.end_at,
    r.status::text AS status
FROM public.reservations AS r
JOIN public.vehicles AS v ON v.id = r.vehicle_id
WHERE auth.uid() IS NOT NULL
  AND public.has_active_partner_access()
  AND r.status <> 'cancelled'::public.reservation_status
  AND (v.owner_user_id = auth.uid() OR r.partner_user_id = auth.uid());

REVOKE ALL ON public.partner_calendar_reservations FROM PUBLIC, anon;
GRANT SELECT ON public.partner_calendar_reservations TO authenticated;

COMMENT ON VIEW public.partner_calendar_reservations IS
    'Partner calendar occupancy only: vehicle and time/status, limited to owned or explicitly assigned vehicles.';
