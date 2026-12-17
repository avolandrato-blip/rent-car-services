-- Cette fonction modifie des soldes financiers; seuls les utilisateurs authentifiés
-- (avec le contrôle super-admin dans la fonction) et le job cron propriétaire peuvent l'exécuter.
revoke all on function public.admin_close_overdue_reservations()
  from public, anon, service_role;
grant execute on function public.admin_close_overdue_reservations()
  to authenticated;
