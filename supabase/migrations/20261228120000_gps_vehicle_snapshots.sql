-- Snapshots GPS DAGPS (position + kilometres), reserves au super-admin.
-- Aucun identifiant DAGPS n'est stocke dans cette table.
create table if not exists public.gps_vehicle_snapshots (
  id bigint generated always as identity primary key,
  dagps_user_id text not null,
  device_name text not null,
  plate_number text,
  imei text,
  latitude double precision,
  longitude double precision,
  speed_kmh double precision,
  km_today double precision not null default 0,
  km_week double precision not null default 0,
  km_month double precision not null default 0,
  km_semester double precision not null default 0,
  period_label text,
  captured_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
alter table public.gps_vehicle_snapshots enable row level security;
drop policy if exists gps_snapshots_superadmin_all on public.gps_vehicle_snapshots;
create policy gps_snapshots_superadmin_all on public.gps_vehicle_snapshots
  for all to authenticated
  using ((select is_super_admin()))
  with check ((select is_super_admin()));
create index if not exists gps_snapshots_dagps_user_idx
  on public.gps_vehicle_snapshots(dagps_user_id, captured_at desc);
