-- Livre de comptes interne : les coûts propriétaire ne sont jamais ajoutés à la table
-- publique vehicles. Les tarifs sont privés et les réservations conservent le tarif
-- applicable au moment de leur création / changement de voiture ou de mode.

create table if not exists public.vehicle_financial_terms (
  vehicle_id uuid primary key references public.vehicles(id) on delete cascade,
  owner_rate_12h_without_driver numeric not null default 0 check (owner_rate_12h_without_driver >= 0),
  owner_rate_24h_without_driver numeric not null default 0 check (owner_rate_24h_without_driver >= 0),
  owner_rate_12h_with_driver numeric not null default 0 check (owner_rate_12h_with_driver >= 0),
  owner_rate_24h_with_driver numeric not null default 0 check (owner_rate_24h_with_driver >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

alter table public.vehicle_financial_terms enable row level security;
drop policy if exists "Super admins manage vehicle financial terms" on public.vehicle_financial_terms;
create policy "Super admins manage vehicle financial terms"
  on public.vehicle_financial_terms for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
grant select, insert, update, delete on public.vehicle_financial_terms to authenticated;

alter table public.reservations
  add column if not exists owner_rate_12h numeric,
  add column if not exists owner_rate_24h numeric;

-- Reprise des anciens tarifs internes disponibles au moment de la migration.
update public.reservations r
set owner_rate_12h = nullif(case when coalesce(r.with_driver, false) then t.owner_rate_12h_with_driver else t.owner_rate_12h_without_driver end, 0),
    owner_rate_24h = nullif(case when coalesce(r.with_driver, false) then t.owner_rate_24h_with_driver else t.owner_rate_24h_without_driver end, 0)
from public.vehicle_financial_terms t
where t.vehicle_id = r.vehicle_id
  and (r.owner_rate_12h is null or r.owner_rate_24h is null);

create or replace function public.snapshot_reservation_owner_rates()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rate12 numeric;
  v_rate24 numeric;
begin
  if tg_op = 'INSERT'
     or new.vehicle_id is distinct from old.vehicle_id
     or new.with_driver is distinct from old.with_driver then
    select
      case when coalesce(new.with_driver, false) then t.owner_rate_12h_with_driver else t.owner_rate_12h_without_driver end,
      case when coalesce(new.with_driver, false) then t.owner_rate_24h_with_driver else t.owner_rate_24h_without_driver end
    into v_rate12, v_rate24
    from public.vehicle_financial_terms t
    where t.vehicle_id = new.vehicle_id;

    if found then
      new.owner_rate_12h := nullif(v_rate12, 0);
      new.owner_rate_24h := nullif(v_rate24, 0);
    elsif new.owner_rate_12h is null or new.vehicle_id is distinct from old.vehicle_id or new.with_driver is distinct from old.with_driver then
      new.owner_rate_12h := null;
      new.owner_rate_24h := null;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists reservations_snapshot_owner_rates on public.reservations;
create trigger reservations_snapshot_owner_rates
  before insert or update of vehicle_id, with_driver, owner_rate_12h, owner_rate_24h
  on public.reservations
  for each row execute function public.snapshot_reservation_owner_rates();

-- Une réservation créée avant la saisie des coûts est complétée une seule fois
-- lorsque les tarifs de sa voiture sont renseignés. Les instantanés non nuls ne
-- changent pas lors des modifications futures de tarifs.
create or replace function public.fill_missing_reservation_owner_rates()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.reservations r
  set owner_rate_12h = case
        when coalesce(r.owner_rate_12h, 0) = 0
         and (case when coalesce(r.with_driver, false) then new.owner_rate_12h_with_driver else new.owner_rate_12h_without_driver end) > 0
        then case when coalesce(r.with_driver, false) then new.owner_rate_12h_with_driver else new.owner_rate_12h_without_driver end
        else r.owner_rate_12h end,
      owner_rate_24h = case
        when coalesce(r.owner_rate_24h, 0) = 0
         and (case when coalesce(r.with_driver, false) then new.owner_rate_24h_with_driver else new.owner_rate_24h_without_driver end) > 0
        then case when coalesce(r.with_driver, false) then new.owner_rate_24h_with_driver else new.owner_rate_24h_without_driver end
        else r.owner_rate_24h end
  where r.vehicle_id = new.vehicle_id
    and (
      (coalesce(r.owner_rate_12h, 0) = 0 and (case when coalesce(r.with_driver, false) then new.owner_rate_12h_with_driver else new.owner_rate_12h_without_driver end) > 0)
      or (coalesce(r.owner_rate_24h, 0) = 0 and (case when coalesce(r.with_driver, false) then new.owner_rate_24h_with_driver else new.owner_rate_24h_without_driver end) > 0)
    );
  return new;
end;
$$;

drop trigger if exists vehicle_financial_terms_fill_snapshots on public.vehicle_financial_terms;
create trigger vehicle_financial_terms_fill_snapshots
  after insert or update on public.vehicle_financial_terms
  for each row execute function public.fill_missing_reservation_owner_rates();

create table if not exists public.owner_payouts (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid references public.vehicles(id) on delete set null,
  vehicle_name text not null,
  owner_name text,
  amount numeric not null check (amount > 0),
  paid_at timestamptz not null default now(),
  method text not null default 'non précisé',
  note text,
  recorded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists owner_payouts_vehicle_paid_at_idx
  on public.owner_payouts (vehicle_id, paid_at desc);
alter table public.owner_payouts enable row level security;
drop policy if exists "Super admins manage owner payouts" on public.owner_payouts;
create policy "Super admins manage owner payouts"
  on public.owner_payouts for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
grant select, insert, update, delete on public.owner_payouts to authenticated;

-- Les clôtures demandées par l'administrateur sont traçables, mais ne doivent pas être
-- interprétées comme des entrées de caisse réelles dans financial.js.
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
  if not coalesce(public.is_super_admin(), false) then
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
        'Clôture financière automatique — solde réputé réglé selon la règle administrative; régularisation, pas une preuve d’encaissement.',
        'admin',
        now()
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

revoke all on function public.admin_close_overdue_reservations() from public;
grant execute on function public.admin_close_overdue_reservations() to authenticated;
