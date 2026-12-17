-- Le garde existant calculait payment_status à partir des seules lignes payments.
-- Les réservations historiques peuvent conserver un acompte cumulé dans deposit_amount
-- sans ligne de paiement détaillée; aligner le garde sur la même règle que le livre financier.
create or replace function public.enforce_reservation_payment_status_from_ledger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_paid numeric := 0;
begin
  if tg_op = 'UPDATE'
     and new.total_amount is not distinct from old.total_amount
     and new.payment_status is not distinct from old.payment_status then
    return new;
  end if;

  select greatest(coalesce(new.deposit_amount, 0), coalesce(sum(amount), 0))
    into v_paid
  from public.payments
  where reservation_id = new.id;

  new.payment_status := case
    when new.payment_status = 'refunded'::public.payment_status then 'refunded'::public.payment_status
    when v_paid <= 0 then 'pending'::public.payment_status
    when new.total_amount > 0 and v_paid >= new.total_amount then 'paid'::public.payment_status
    else 'partial'::public.payment_status
  end;
  return new;
end;
$$;

-- Corriger uniquement les réservations déjà traitées comme encaissées à l'échéance.
update public.reservations r
set payment_status = 'paid'::public.payment_status
where r.payment_status is distinct from 'paid'::public.payment_status
  and coalesce(r.deposit_amount, 0) >= coalesce(r.total_amount, 0)
  and exists (
    select 1
    from public.payments p
    where p.reservation_id = r.id
      and p.note like 'Clôture financière automatique — solde réellement reçu à la fin de location%'
  );
