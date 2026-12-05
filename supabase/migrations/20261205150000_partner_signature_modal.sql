create or replace function public.partner_save_reservation_signature(
  p_reservation_id uuid,
  p_signature_data text,
  p_signer_name text,
  p_signer_phone text
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not exists (
    select 1
      from public.account_profiles p
     where p.user_id = auth.uid()
       and p.role = 'partner'
       and p.is_active = true
  ) then
    return false;
  end if;
  if not public.partner_can_manage_reservation(p_reservation_id) then
    return false;
  end if;
  if p_signature_data is null
     or length(p_signature_data) > 500000
     or p_signature_data !~ '^data:image/png;base64,[A-Za-z0-9+/]+={0,2}$' then
    return false;
  end if;
  if nullif(trim(coalesce(p_signer_name, '')), '') is null then
    return false;
  end if;
  insert into public.reservation_client_signatures as saved (reservation_id, signature_data)
  values (p_reservation_id, p_signature_data)
  on conflict (reservation_id) do update
    set signature_data = excluded.signature_data,
        updated_at = now();
  return true;
end;
$function$;

revoke all on function public.partner_save_reservation_signature(uuid,text,text,text) from public, anon;
grant execute on function public.partner_save_reservation_signature(uuid,text,text,text) to authenticated;
