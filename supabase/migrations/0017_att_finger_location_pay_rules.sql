-- =========================================================
-- Attendance: phone fingerprint (WebAuthn / passkey) and shop location (geofence).
-- Salary: automatic rules for late cut, permission / early leaving, sales target and incentive.
-- =========================================================

-- ---------- settings ----------
update public.setting set value = value || jsonb_build_object('loc_on', false, 'lat', null, 'lng', null, 'radius_m', 150,
                                                               'finger_on', true, 'pin_allowed', true)
 where key = 'attendance_qr' and not (value ? 'loc_on');

insert into public.setting (key, value, owner_only) values ('pay_rules', jsonb_build_object(
  'close_time', '21:00',          -- shop closes; leaving before this counts as permission
  'late_mode', 'amount',          -- amount: each extra late cuts the staff's "late cut ₹"; half_day: every N extra lates = half a day
  'late_every', 3,
  'late_half_after_min', 60,      -- coming in more than this many minutes late = half day (0 = off)
  'perm_free_min', 120,           -- permission minutes free per salary month
  'early_grace_min', 10,          -- leaving up to this early is not counted
  'inc_mode', 'above_target',     -- above_target: % of sales above the target; all_if_target: % of all sales once the target is reached; off
  'inc_pct', 1), true)
on conflict (key) do nothing;

-- ---------- attendance extras ----------
alter table public.attendance add column perm_min integer not null default 0 check (perm_min between 0 and 720),
                              add column in_lat numeric(9,6), add column in_lng numeric(9,6),
                              add column out_lat numeric(9,6), add column out_lng numeric(9,6),
                              add column method text check (method in ('pin','finger'));
alter table public.staff_pay add column sales_target bigint not null default 0 check (sales_target >= 0),
                             add column inc_pct numeric(5,2) check (inc_pct between 0 and 100);
alter table public.payroll_line add column perm_cut bigint not null default 0, add column incentive bigint not null default 0;

create table public.staff_passkey (
  id          text primary key,              -- credential id (base64url)
  staff_id    uuid not null references public.staff(id) on delete cascade,
  public_key  text not null,                 -- base64url COSE key
  counter     bigint not null default 0,
  transports  text[],
  device      text,
  created_at  timestamptz not null default now(),
  last_used   timestamptz
);
create index staff_passkey_staff_idx on public.staff_passkey (staff_id);
alter table public.staff_passkey enable row level security;

create table public.att_challenge (
  id         uuid primary key default gen_random_uuid(),
  staff_id   uuid not null references public.staff(id) on delete cascade,
  purpose    text not null check (purpose in ('register','login')),
  challenge  text not null,
  created_at timestamptz not null default now()
);
alter table public.att_challenge enable row level security;

-- ---------- one place that records IN / OUT (after PIN or fingerprint was checked) ----------
create or replace function public.att_record(p_token text, p_staff uuid, p_lat numeric, p_lng numeric, p_acc numeric, p_method text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_day date := (now() at time zone 'Asia/Kolkata')::date; s staff; a attendance; cfg jsonb;
        v_late boolean; v_open time; v_action text; v_dist numeric;
begin
  if not public.att_token_ok(p_token) then raise exception 'This QR has expired. Scan the QR on the counter screen again.'; end if;
  select * into s from staff where id = p_staff and is_active;
  if s.id is null then raise exception 'Name not found'; end if;
  if public.attendance_locked(v_day) then raise exception 'Salary for this day is already paid. Ask the owner.'; end if;
  select value into cfg from setting where key = 'attendance_qr';

  if coalesce((cfg->>'loc_on')::boolean, false) and cfg->>'lat' is not null then
    if p_lat is null or p_lng is null then raise exception 'Turn on location (GPS) on your phone and allow it for this page.'; end if;
    v_dist := 6371000 * 2 * asin(sqrt(power(sin(radians(p_lat - (cfg->>'lat')::numeric) / 2), 2)
              + cos(radians((cfg->>'lat')::numeric)) * cos(radians(p_lat)) * power(sin(radians(p_lng - (cfg->>'lng')::numeric) / 2), 2)));
    if v_dist - least(coalesce(p_acc, 0), 100) > coalesce((cfg->>'radius_m')::numeric, 150) then
      raise exception 'You are % m away from the shop. Mark attendance inside the shop.', round(v_dist);
    end if;
  end if;

  v_open := coalesce(nullif(cfg->>'open_time', '')::time, '10:00') + make_interval(mins => coalesce((cfg->>'grace_min')::int, 0));
  select * into a from attendance where staff_id = p_staff and day = v_day for update;
  if a.in_at is null then
    v_late := (now() at time zone 'Asia/Kolkata')::time > v_open;
    insert into attendance (staff_id, day, status, late, in_at, in_lat, in_lng, via, method, marked_by, marked_at)
    values (p_staff, v_day, 'P', v_late, now(), p_lat, p_lng, 'qr', p_method, null, now())
    on conflict (staff_id, day) do update set status = 'P', late = v_late, in_at = now(), in_lat = p_lat, in_lng = p_lng,
      via = 'qr', method = p_method, marked_by = null, marked_at = now();
    v_action := 'in';
  elsif now() - a.in_at < interval '5 minutes' then
    return jsonb_build_object('name', s.name, 'action', 'already_in', 'at', a.in_at, 'late', a.late);
  else
    update attendance set out_at = now(), out_lat = p_lat, out_lng = p_lng, marked_at = now() where staff_id = p_staff and day = v_day;
    v_action := 'out';
  end if;
  select * into a from attendance where staff_id = p_staff and day = v_day;
  return jsonb_build_object('name', s.name, 'action', v_action, 'at', case when v_action = 'in' then a.in_at else a.out_at end,
                            'in_at', a.in_at, 'late', a.late, 'distance_m', round(v_dist));
end $$;

-- PIN check with the 5-tries lock (true / false; raises when locked)
create or replace function public.att_check_pin(p_staff uuid, p_pin text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_hash text;
begin
  select pin_hash into v_hash from staff_pin p join staff s on s.id = p.staff_id and s.is_active where p.staff_id = p_staff;
  if v_hash is null then raise exception 'Name not found'; end if;
  if (select count(*) from att_fail where staff_id = p_staff and at > now() - interval '15 minutes') >= 5 then
    raise exception 'Too many wrong PINs. Wait 15 minutes or ask the owner.';
  end if;
  if coalesce(p_pin, '') !~ '^[0-9]{4}$' or extensions.crypt(p_pin, v_hash) <> v_hash then
    insert into att_fail (staff_id) values (p_staff);
    return false;
  end if;
  delete from att_fail where staff_id = p_staff;
  return true;
end $$;

drop function public.att_punch(text, uuid, text);
create function public.att_punch(p_token text, p_staff uuid, p_pin text, p_lat numeric default null, p_lng numeric default null, p_acc numeric default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.att_token_ok(p_token) then raise exception 'This QR has expired. Scan the QR on the counter screen again.'; end if;
  if not coalesce((select (value->>'pin_allowed')::boolean from setting where key = 'attendance_qr'), true)
     and exists (select 1 from staff_passkey where staff_id = p_staff) then
    raise exception 'Use your fingerprint to mark attendance.';
  end if;
  if not public.att_check_pin(p_staff, p_pin) then return jsonb_build_object('error', 'Wrong PIN'); end if;
  return public.att_record(p_token, p_staff, p_lat, p_lng, p_acc, 'pin');
end $$;

-- what the staff phone page needs
create or replace function public.att_info(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare cfg jsonb;
begin
  if not public.att_token_ok(p_token) then raise exception 'This QR has expired. Scan the QR on the counter screen again.'; end if;
  select value into cfg from setting where key = 'attendance_qr';
  return jsonb_build_object('staff', public.att_staff_list(p_token),
    'loc_on', coalesce((cfg->>'loc_on')::boolean, false) and cfg->>'lat' is not null,
    'finger_on', coalesce((cfg->>'finger_on')::boolean, true), 'pin_allowed', coalesce((cfg->>'pin_allowed')::boolean, true));
end $$;

-- owner: fingerprints per staff, remove them (lost phone)
create or replace function public.staff_finger_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.is_owner() then coalesce(jsonb_object_agg(staff_id, n), '{}'::jsonb) else '{}'::jsonb end
    from (select staff_id, count(*) n from staff_passkey group by staff_id) x
$$;
create or replace function public.remove_staff_fingers(p_staff uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  delete from staff_passkey where staff_id = p_staff;
end $$;

-- owner / cashier: permission minutes given for a day
create or replace function public.set_permission(p_staff uuid, p_day date, p_min integer, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_active_user() then raise exception 'Not allowed'; end if;
  if p_day <> (now() at time zone 'Asia/Kolkata')::date and not public.is_owner() then raise exception 'Only the owner can change past days'; end if;
  if public.attendance_locked(p_day) then raise exception 'Salary for % is already paid.', p_day; end if;
  if p_min < 0 or p_min > 720 then raise exception 'Permission must be 0 to 720 minutes'; end if;
  insert into attendance (staff_id, day, status, perm_min, note) values (p_staff, p_day, 'P', p_min, nullif(trim(p_note), ''))
  on conflict (staff_id, day) do update set perm_min = p_min, note = coalesce(nullif(trim(p_note), ''), attendance.note), marked_at = now();
end $$;

-- =========================================================
-- payroll_preview: same as before + permission / early leaving, late rules, sales, target, incentive
-- =========================================================
create or replace function public.payroll_preview(p_start date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_end date; v_days integer; v_free integer; out jsonb := '[]'::jsonb; r record; ru jsonb; aq jsonb;
        f date; t date; c_h integer; c_a integer; c_l integer; c_late integer; c_marked integer; c_longlate integer;
        work integer; extra_l numeric; absent numeric; paid numeric; gross bigint; cut bigint; due bigint;
        v_open time; v_close time; shift_min integer; perm_manual integer; perm_early integer; perm_total integer; perm_extra integer;
        perm_cut bigint; sales bigint; inc bigint; pct numeric; day_pay numeric; extra_lates integer;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if extract(day from p_start) <> 16 then raise exception 'A salary month starts on the 16th'; end if;
  v_end := (p_start + interval '1 month' - interval '1 day')::date;
  v_days := v_end - p_start + 1;
  v_free := coalesce((select (value #>> '{}')::integer from setting where key = 'late_free_per_month'), 2);
  select value into ru from setting where key = 'pay_rules';
  select value into aq from setting where key = 'attendance_qr';
  v_open := coalesce(nullif(aq->>'open_time','')::time, '10:00');
  v_close := coalesce(nullif(ru->>'close_time','')::time, '21:00');
  shift_min := greatest(60, extract(epoch from (v_close - v_open))::int / 60);

  for r in select s.id, s.name, s.is_active, sp.monthly_salary, sp.joining_date, sp.leaving_date, sp.paid_leaves, sp.late_cut,
                  sp.sales_target, sp.inc_pct
             from staff s join staff_pay sp on sp.staff_id = s.id
            where sp.monthly_salary > 0 order by s.sort_order, s.name loop
    f := greatest(p_start, coalesce(r.joining_date, p_start));      -- joined in the middle: paid from the joining day
    t := least(v_end, coalesce(r.leaving_date, v_end));             -- left in the middle: paid to the leaving day
    if t < f then continue; end if;
    work := t - f + 1;
    day_pay := r.monthly_salary::numeric / v_days;

    select count(*) filter (where status = 'H'), count(*) filter (where status = 'A'), count(*) filter (where status = 'L'),
           count(*) filter (where late and status in ('P','H')), count(*),
           count(*) filter (where status = 'P' and in_at is not null and coalesce((ru->>'late_half_after_min')::int, 0) > 0
                            and (in_at at time zone 'Asia/Kolkata')::time > v_open + make_interval(mins => (ru->>'late_half_after_min')::int)),
           coalesce(sum(perm_min) filter (where status in ('P','H')), 0),
           coalesce(sum(greatest(0, extract(epoch from (v_close - (out_at at time zone 'Asia/Kolkata')::time))::int / 60))
                    filter (where status = 'P' and out_at is not null
                            and (out_at at time zone 'Asia/Kolkata')::time < v_close - make_interval(mins => coalesce((ru->>'early_grace_min')::int, 10)))
                    , 0)
      into c_h, c_a, c_l, c_late, c_marked, c_longlate, perm_manual, perm_early
      from attendance where staff_id = r.id and day between f and t;

    extra_l := greatest(c_l - r.paid_leaves, 0);
    absent := c_a + extra_l + 0.5 * c_h + 0.5 * c_longlate;           -- very late = half day
    paid := work - absent;
    gross := round(day_pay * paid);

    -- late cut (lates already counted as half days are not cut again)
    extra_lates := greatest(c_late - c_longlate - v_free, 0);
    if coalesce(ru->>'late_mode', 'amount') = 'half_day' then
      cut := round(floor(extra_lates::numeric / greatest(coalesce((ru->>'late_every')::int, 3), 1)) * 0.5 * day_pay);
    else
      cut := extra_lates * r.late_cut;
    end if;

    -- permission + leaving early, beyond the free minutes, cut at the per-minute rate
    perm_total := perm_manual + perm_early;
    perm_extra := greatest(perm_total - coalesce((ru->>'perm_free_min')::int, 120), 0);
    perm_cut := round(day_pay / shift_min * perm_extra);
    cut := least(cut, gross);
    perm_cut := least(perm_cut, gross - cut);

    -- incentive on the staff member's own sales (returns reduce it)
    select coalesce(sum(net_total), 0) into sales from sale_bill where staff_id = r.id and status = 'final' and bill_date between f and t;
    pct := coalesce(r.inc_pct, (ru->>'inc_pct')::numeric, 0);
    inc := case coalesce(ru->>'inc_mode', 'above_target')
             when 'above_target' then round(greatest(sales - r.sales_target, 0) * pct / 100)
             when 'all_if_target' then case when sales >= r.sales_target and sales > 0 then round(sales * pct / 100) else 0 end
             else 0 end;

    select coalesce(d.due, 0) into due from staff_due d where d.staff_id = r.id;
    out := out || jsonb_build_object(
      'staff_id', r.id, 'name', r.name, 'is_active', r.is_active, 'monthly_salary', r.monthly_salary,
      'from', f, 'to', t, 'period_days', v_days, 'work_days', work,
      'half', c_h, 'absent', c_a, 'leave', c_l, 'extra_leave', extra_l, 'unmarked', work - c_marked, 'very_late', c_longlate,
      'absent_days', absent, 'paid_days', paid, 'lates', c_late, 'late_free', v_free,
      'gross', gross, 'late_cut', cut, 'perm_min', perm_manual, 'early_min', perm_early, 'perm_free', coalesce((ru->>'perm_free_min')::int, 120),
      'perm_extra', perm_extra, 'perm_cut', perm_cut,
      'sales', sales, 'target', r.sales_target, 'inc_pct', pct, 'incentive', inc, 'due', coalesce(due, 0));
  end loop;
  return jsonb_build_object('period_start', p_start, 'period_end', v_end, 'period_days', v_days,
    'paid', exists (select 1 from payroll_run where status = 'final' and period_start = p_start), 'rows', out);
end $$;

-- run_payroll: earned now also takes off the permission cut and adds the incentive (the bonus box stays for extra money)
do $$ declare d text; begin
  select pg_get_functiondef('public.run_payroll(jsonb)'::regprocedure) into d;
  d := replace(d, 'earned := (rw->>''gross'')::bigint - (rw->>''late_cut'')::bigint + bonus;',
                  'earned := (rw->>''gross'')::bigint - (rw->>''late_cut'')::bigint - coalesce((rw->>''perm_cut'')::bigint, 0)
              + case when coalesce((l->>''incentive'')::boolean, true) then coalesce((rw->>''incentive'')::bigint, 0) else 0 end + bonus;');
  d := replace(d, '    n := n + 1;
  end loop;', '    update payroll_line set perm_cut = coalesce((rw->>''perm_cut'')::bigint, 0),
           incentive = case when coalesce((l->>''incentive'')::boolean, true) then coalesce((rw->>''incentive'')::bigint, 0) else 0 end
     where run_id = v_run and staff_id = (rw->>''staff_id'')::uuid;
    n := n + 1;
  end loop;');
  if position('perm_cut' in d) = 0 or position('update payroll_line' in d) = 0 then raise exception 'Could not patch run_payroll'; end if;
  execute d;
end $$;

-- ---------- permissions ----------
revoke execute on function public.att_record(text, uuid, numeric, numeric, numeric, text) from public, anon, authenticated;
revoke execute on function public.att_check_pin(uuid, text) from public, anon, authenticated;
grant execute on function public.att_record(text, uuid, numeric, numeric, numeric, text) to service_role;
grant execute on function public.att_check_pin(uuid, text) to service_role;
grant execute on function public.att_token_ok(text) to service_role;
do $$ declare f text; begin
  foreach f in array array['att_punch(text, uuid, text, numeric, numeric, numeric)','att_info(text)'] loop
    execute format('revoke execute on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
  foreach f in array array['staff_finger_status()','remove_staff_fingers(uuid)','set_permission(uuid, date, integer, text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
