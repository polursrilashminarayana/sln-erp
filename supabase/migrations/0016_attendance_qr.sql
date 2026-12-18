-- =========================================================
-- Staff attendance by QR: the counter screen shows a QR that changes every 30 seconds;
-- staff scan it with their phone, choose their name and type their 4-digit PIN → IN, then OUT.
-- In and out times are kept; "late" is set when IN is after opening time + grace minutes.
-- =========================================================
alter table public.attendance add column in_at timestamptz, add column out_at timestamptz,
                              add column via text check (via in ('qr','manual'));

insert into public.setting (key, value, owner_only)
values ('attendance_qr', jsonb_build_object('on', true, 'open_time', '10:00', 'grace_min', 10,
        'secret', encode(extensions.gen_random_bytes(24), 'hex')), true)
on conflict (key) do nothing;

create table public.staff_pin (
  staff_id   uuid primary key references public.staff(id) on delete cascade,
  pin_hash   text not null,
  updated_at timestamptz not null default now()
);
alter table public.staff_pin enable row level security;   -- no policies: only the functions below read it

create table public.att_fail (
  id       bigint generated always as identity primary key,
  staff_id uuid not null references public.staff(id) on delete cascade,
  at       timestamptz not null default now()
);
create index att_fail_idx on public.att_fail (staff_id, at);
alter table public.att_fail enable row level security;

-- token = <30-second window>.<signature>; valid for 3 minutes so there is time to type the PIN
create or replace function public.att_sign(p_w bigint) returns text
language sql stable security definer set search_path = public as $$
  select p_w::text || '.' || left(encode(extensions.hmac(p_w::text, (select value->>'secret' from setting where key = 'attendance_qr'), 'sha256'), 'hex'), 20)
$$;
revoke execute on function public.att_sign(bigint) from public, anon, authenticated;

create or replace function public.att_token_ok(p_token text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare w bigint; now_w bigint := floor(extract(epoch from now()) / 30);
begin
  if coalesce(p_token, '') !~ '^[0-9]+\.[0-9a-f]{20}$' then return false; end if;
  w := split_part(p_token, '.', 1)::bigint;
  return w between now_w - 6 and now_w and public.att_sign(w) = p_token
     and coalesce((select (value->>'on')::boolean from setting where key = 'attendance_qr'), false);
end $$;
revoke execute on function public.att_token_ok(text) from public, anon, authenticated;

-- the counter screen asks for the current QR
create or replace function public.att_qr_token() returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_active_user() then raise exception 'Not allowed'; end if;
  if not coalesce((select (value->>'on')::boolean from setting where key = 'attendance_qr'), false) then raise exception 'QR attendance is switched off'; end if;
  return public.att_sign(floor(extract(epoch from now()) / 30)::bigint);
end $$;

-- staff phone: names to choose from (only with a fresh QR)
create or replace function public.att_staff_list(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_day date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not public.att_token_ok(p_token) then raise exception 'This QR has expired. Scan the QR on the counter screen again.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name,
            'in_at', a.in_at, 'out_at', a.out_at) order by s.sort_order, s.name)
    from staff s join staff_pin p on p.staff_id = s.id
    left join attendance a on a.staff_id = s.id and a.day = v_day
   where s.is_active), '[]'::jsonb);
end $$;

-- staff phone: IN the first time, OUT after that
create or replace function public.att_punch(p_token text, p_staff uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_day date := (now() at time zone 'Asia/Kolkata')::date; s staff; a attendance; cfg jsonb; v_hash text;
        v_late boolean; v_open time; v_action text;
begin
  if not public.att_token_ok(p_token) then raise exception 'This QR has expired. Scan the QR on the counter screen again.'; end if;
  select * into s from staff where id = p_staff and is_active;
  select pin_hash into v_hash from staff_pin where staff_id = p_staff;
  if s.id is null or v_hash is null then raise exception 'Name not found'; end if;
  if (select count(*) from att_fail where staff_id = p_staff and at > now() - interval '15 minutes') >= 5 then
    raise exception 'Too many wrong PINs. Wait 15 minutes or ask the owner.';
  end if;
  if coalesce(p_pin, '') !~ '^[0-9]{4}$' or extensions.crypt(p_pin, v_hash) <> v_hash then
    insert into att_fail (staff_id) values (p_staff);
    return jsonb_build_object('error', 'Wrong PIN');   -- returned, not raised, so the failed try is counted
  end if;
  delete from att_fail where staff_id = p_staff;
  if public.attendance_locked(v_day) then raise exception 'Salary for this day is already paid. Ask the owner.'; end if;

  select value into cfg from setting where key = 'attendance_qr';
  v_open := coalesce(nullif(cfg->>'open_time', '')::time, '10:00') + make_interval(mins => coalesce((cfg->>'grace_min')::int, 0));
  select * into a from attendance where staff_id = p_staff and day = v_day for update;

  if a.in_at is null then
    v_late := (now() at time zone 'Asia/Kolkata')::time > v_open;
    insert into attendance (staff_id, day, status, late, in_at, via, marked_by, marked_at)
    values (p_staff, v_day, 'P', v_late, now(), 'qr', null, now())
    on conflict (staff_id, day) do update set status = 'P', late = v_late, in_at = now(), via = 'qr', marked_by = null, marked_at = now();
    v_action := 'in';
  elsif now() - a.in_at < interval '5 minutes' then
    return jsonb_build_object('name', s.name, 'action', 'already_in', 'at', a.in_at, 'late', a.late);
  else
    update attendance set out_at = now(), marked_at = now() where staff_id = p_staff and day = v_day;
    v_action := 'out';
  end if;
  select * into a from attendance where staff_id = p_staff and day = v_day;
  return jsonb_build_object('name', s.name, 'action', v_action, 'at', case when v_action = 'in' then a.in_at else a.out_at end,
                            'in_at', a.in_at, 'late', a.late);
end $$;

-- owner: set or clear a staff PIN; see who has one
create or replace function public.set_staff_pin(p_staff uuid, p_pin text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if p_pin is null or p_pin = '' then delete from staff_pin where staff_id = p_staff; return; end if;
  if p_pin !~ '^[0-9]{4}$' then raise exception 'PIN must be 4 digits'; end if;
  if p_pin in ('0000','1111','1234','2222','3333','4444','5555','6666','7777','8888','9999','4321') then raise exception 'Choose a less easy PIN'; end if;
  insert into staff_pin (staff_id, pin_hash) values (p_staff, extensions.crypt(p_pin, extensions.gen_salt('bf')))
  on conflict (staff_id) do update set pin_hash = excluded.pin_hash, updated_at = now();
  delete from att_fail where staff_id = p_staff;
end $$;

create or replace function public.staff_pin_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.is_owner() then coalesce(jsonb_agg(staff_id), '[]'::jsonb) else '[]'::jsonb end from staff_pin
$$;

-- manual marks from the Attendance page keep the QR times and say "manual"
do $$ declare d text; begin
  select pg_get_functiondef('public.mark_attendance(jsonb)'::regprocedure) into d;
  d := replace(d, 'marked_by = auth.uid(), marked_at = now();', 'via = coalesce(attendance.via, ''manual''), marked_by = auth.uid(), marked_at = now();');
  if position('''manual''' in d) = 0 then raise exception 'Could not patch mark_attendance'; end if;
  execute d;
end $$;

do $$ declare f text; begin
  foreach f in array array['att_staff_list(text)','att_punch(text, uuid, text)'] loop
    execute format('revoke execute on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
  foreach f in array array['att_qr_token()','set_staff_pin(uuid, text)','staff_pin_status()'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
