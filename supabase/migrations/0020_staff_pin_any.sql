-- Staff PIN: the owner may choose any 4-digit PIN (the "easy PIN" block stopped every PIN being saved).
-- 5 wrong tries still lock the name for 15 minutes, and the QR works only at the shop for 3 minutes.
create or replace function public.set_staff_pin(p_staff uuid, p_pin text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  p_pin := btrim(coalesce(p_pin, ''));
  if p_pin = '' then delete from staff_pin where staff_id = p_staff; return; end if;
  if p_pin !~ '^[0-9]{4}$' then raise exception 'PIN must be exactly 4 digits'; end if;
  if not exists (select 1 from staff where id = p_staff) then raise exception 'Staff not found'; end if;
  insert into staff_pin (staff_id, pin_hash) values (p_staff, extensions.crypt(p_pin, extensions.gen_salt('bf')))
  on conflict (staff_id) do update set pin_hash = excluded.pin_hash, updated_at = now();
  delete from att_fail where staff_id = p_staff;
end $$;

revoke execute on function public.set_staff_pin(uuid, text) from public, anon;
grant execute on function public.set_staff_pin(uuid, text) to authenticated;
