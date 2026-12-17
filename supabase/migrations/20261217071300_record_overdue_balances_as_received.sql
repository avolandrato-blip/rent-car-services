-- Règle métier confirmée par l'administrateur : le solde restant est réellement
-- reçu à la fin de la location. Les clôtures sont donc des paiements réels, datés
-- de la fin de location; leur mode demeure non précisé.
create or replace function public.admin_close_overdue_reservations()
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_row record;
  v_paid numeric;
  v_balance numeric;
  v_count integer := 0;
  v_amount numeric := 0;
begin
  -- L'interface appelle la fonction pour les super-admins; pg_cron l'exécute sous postgres.
  if current_user <> 'postgres'
     and not coalesce(public.is_super_admin(), false) then
    raise exception 'Accès réservé au super-administrateur.' using errcode = '42501';
  end if;

  for v_row in
    select r.id, r.total_amount, r.deposit_amount, r.end_at
    from public.reservations r
    where r.status::text in ('reserved', 'completed')
      and r.end_at < now()
      and coalesce(r.total_amount, 0) > 0
    order by r.end_at, r.id
    for update skip locked
  loop
    select greatest(coalesce(v_row.deposit_amount, 0), coalesce(sum(p.amount), 0))
      into v_paid
    from public.payments p
    where p.reservation_id = v_row.id;

    v_balance := greatest(0, coalesce(v_row.total_amount, 0) - coalesce(v_paid, 0));
    if v_balance > 0 then
      insert into public.payments (reservation_id, amount, method, note, source, paid_at)
      values (
        v_row.id,
        v_balance,
        'non précisé',
        'Clôture financière automatique — solde réellement reçu à la fin de location selon la règle métier confirmée; mode de paiement non précisé.',
        'admin',
        v_row.end_at
      );

      update public.reservations
      set deposit_amount = total_amount,
          payment_status = 'paid'::public.payment_status,
          updated_at = now()
      where id = v_row.id;

      v_count := v_count + 1;
      v_amount := v_amount + v_balance;
    end if;
  end loop;

  return jsonb_build_object('updated_count', v_count, 'adjusted_amount', v_amount);
end;
$$;
