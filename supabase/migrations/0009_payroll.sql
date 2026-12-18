-- SLN ERP · Phase 6 · Staff attendance and payroll
-- Salary month runs from the 16th of the previous month to the 15th.
-- Salary details are owner-only. Any active user can mark today's attendance; only the owner can change past days.
-- Unmarked days count as present. Paid leaves above the allowance count as absent.
-- Paying salary posts one payment voucher per staff member: Dr Salary (gross), Cr Staff advances (recovered), Cr Cash/Bank (net).

-- ---------- Salary details (owner only) ----------
create table public.staff_pay (
  staff_id          uuid primary key references public.staff(id) on delete cascade,
  monthly_salary    bigint not null default 0 check (monthly_salary >= 0),   -- paise
  joining_date      date,
  leaving_date      date,
  paid_leaves       numeric(4,1) not null default 0 check (paid_leaves >= 0), -- per salary month
  late_cut          bigint not null default 0 check (late_cut >= 0),         -- paise cut per late after the free lates; 0 = no cut
  weekly_off        smallint check (weekly_off between 0 and 6),              -- 0 = Sunday
  updated_at        timestamptz not null default now()
);
create trigger t_staff_pay_touch before update on public.staff_pay for each row execute function public.touch_updated_at();
create trigger a_staff_pay after insert or update or delete on public.staff_pay for each row execute function public.write_audit();
alter table public.staff_pay enable row level security;
create policy staff_pay_owner on public.staff_pay for all to authenticated using (public.is_owner()) with check (public.is_owner());

insert into public.setting (key, value, owner_only) values ('late_free_per_month', '2'::jsonb, true)
on conflict (key) do nothing;

-- ---------- Attendance ----------
-- P present · H half day · A absent · L leave · O week off / holiday (paid)
create table public.attendance (
  staff_id   uuid not null references public.staff(id) on delete cascade,
  day        date not null,
  status     text not null check (status in ('P','H','A','L','O')),
  late       boolean not null default false,
  note       text,
  marked_by  uuid default auth.uid(),
  marked_at  timestamptz not null default now(),
  primary key (staff_id, day)
);
create index attendance_day_idx on public.attendance (day);
alter table public.attendance enable row level security;
create policy attendance_read on public.attendance for select to authenticated using (public.is_active_user());
-- writes only through mark_attendance()

-- ---------- Payroll ----------
create table public.payroll_run (
  id            uuid primary key default gen_random_uuid(),
  period_start  date not null,
  period_end    date not null,
  status        text not null default 'final' check (status in ('final','void')),
  paid_on       date not null,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now()
);
create unique index payroll_run_period_uq on public.payroll_run (period_start) where status = 'final';
create table public.payroll_line (
  id             bigint generated always as identity primary key,
  run_id         uuid not null references public.payroll_run(id) on delete cascade,
  staff_id       uuid not null references public.staff(id),
  monthly_salary bigint not null,
  period_days    integer not null,
  work_days      integer not null,       -- days employed in the period
  absent_days    numeric(5,1) not null,  -- after leave allowance and half days
  paid_days      numeric(5,1) not null,
  lates          integer not null,
  gross          bigint not null,
  late_cut       bigint not null,
  bonus          bigint not null default 0,
  earned         bigint not null,        -- gross − late cut + bonus
  recovered      bigint not null,        -- taken back from advances and staff credit
  net            bigint not null,
  paid_from      text not null check (paid_from in ('cash','bank')),
  voucher_id     uuid references public.voucher(id),
  detail         jsonb not null default '{}'::jsonb
);
create trigger a_payroll_run after insert or update on public.payroll_run for each row execute function public.write_audit();
alter table public.payroll_run  enable row level security;
alter table public.payroll_line enable row level security;
create policy payroll_run_owner  on public.payroll_run  for select to authenticated using (public.is_owner());
create policy payroll_line_owner on public.payroll_line for select to authenticated using (public.is_owner());

-- Salary month that contains a day: 16th → 15th
create or replace function public.salary_period(p_day date) returns table (period_start date, period_end date)
language sql immutable set search_path = public as $$
  select s, (s + interval '1 month' - interval '1 day')::date
    from (select case when extract(day from p_day) >= 16
                      then (date_trunc('month', p_day) + interval '15 days')::date
                      else (date_trunc('month', p_day) - interval '1 month' + interval '15 days')::date end as s) x
$$;

create or replace function public.attendance_locked(p_day date) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from payroll_run where status = 'final' and p_day between period_start and period_end)
      or public.is_date_locked(p_day)
$$;

-- mark_attendance(p): {day, marks:[{staff_id, status|null, late, note}]}; status null clears the mark
create or replace function public.mark_attendance(p jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare v_day date := coalesce(nullif(p->>'day','')::date, (now() at time zone 'Asia/Kolkata')::date);
        v_today date := (now() at time zone 'Asia/Kolkata')::date; m jsonb; n integer := 0;
begin
  if not public.is_active_user() then raise exception 'Not allowed'; end if;
  if v_day > v_today then raise exception 'Cannot mark a future day'; end if;
  if v_day <> v_today and not public.is_owner() then raise exception 'Only the owner can change past days'; end if;
  if public.attendance_locked(v_day) then raise exception 'Salary for % is already paid. Void that salary run to change attendance.', v_day; end if;
  for m in select * from jsonb_array_elements(coalesce(p->'marks','[]')) loop
    if not exists (select 1 from staff where id = (m->>'staff_id')::uuid) then raise exception 'Staff not found'; end if;
    if nullif(m->>'status','') is null then
      delete from attendance where staff_id = (m->>'staff_id')::uuid and day = v_day;
    else
      insert into attendance (staff_id, day, status, late, note)
      values ((m->>'staff_id')::uuid, v_day, m->>'status', coalesce((m->>'late')::boolean, false), nullif(trim(m->>'note'),''))
      on conflict (staff_id, day) do update set status = excluded.status, late = excluded.late, note = excluded.note,
        marked_by = auth.uid(), marked_at = now();
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- =========================================================
-- payroll_preview(p_start): one row per staff with pay details, for the salary month starting p_start (a 16th)
-- =========================================================
create or replace function public.payroll_preview(p_start date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_end date; v_days integer; v_free integer; out jsonb := '[]'::jsonb; r record;
        f date; t date; c_h integer; c_a integer; c_l integer; c_late integer; c_marked integer;
        work integer; extra_l numeric; absent numeric; paid numeric; gross bigint; cut bigint; due bigint;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if extract(day from p_start) <> 16 then raise exception 'A salary month starts on the 16th'; end if;
  v_end := (p_start + interval '1 month' - interval '1 day')::date;
  v_days := v_end - p_start + 1;
  v_free := coalesce((select (value #>> '{}')::integer from setting where key = 'late_free_per_month'), 2);
  for r in select s.id, s.name, s.is_active, sp.monthly_salary, sp.joining_date, sp.leaving_date, sp.paid_leaves, sp.late_cut
             from staff s join staff_pay sp on sp.staff_id = s.id
            where sp.monthly_salary > 0 order by s.sort_order, s.name loop
    f := greatest(p_start, coalesce(r.joining_date, p_start));
    t := least(v_end, coalesce(r.leaving_date, v_end));
    if t < f then continue; end if;
    work := t - f + 1;
    select count(*) filter (where status = 'H'), count(*) filter (where status = 'A'), count(*) filter (where status = 'L'),
           count(*) filter (where late and status in ('P','H')), count(*)
      into c_h, c_a, c_l, c_late, c_marked
      from attendance where staff_id = r.id and day between f and t;
    extra_l := greatest(c_l - r.paid_leaves, 0);
    absent := c_a + extra_l + 0.5 * c_h;
    paid := work - absent;
    gross := round(r.monthly_salary::numeric * paid / v_days);
    cut := least(greatest(c_late - v_free, 0) * r.late_cut, gross);
    select coalesce(d.due, 0) into due from staff_due d where d.staff_id = r.id;
    out := out || jsonb_build_object(
      'staff_id', r.id, 'name', r.name, 'is_active', r.is_active, 'monthly_salary', r.monthly_salary,
      'from', f, 'to', t, 'period_days', v_days, 'work_days', work,
      'half', c_h, 'absent', c_a, 'leave', c_l, 'extra_leave', extra_l, 'unmarked', work - c_marked,
      'absent_days', absent, 'paid_days', paid, 'lates', c_late, 'late_free', v_free,
      'gross', gross, 'late_cut', cut, 'due', coalesce(due, 0));
  end loop;
  return jsonb_build_object('period_start', p_start, 'period_end', v_end, 'period_days', v_days,
    'paid', exists (select 1 from payroll_run where status = 'final' and period_start = p_start), 'rows', out);
end $$;

-- =========================================================
-- run_payroll(p): {period_start, paid_on, lines:[{staff_id, bonus, recover, paid_from}]}
-- Server recalculates gross and late cut; recover is capped at what the staff owes and at the earned pay.
-- =========================================================
create or replace function public.run_payroll(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_start date := (p->>'period_start')::date; prev jsonb; rw jsonb; l jsonb; v_run uuid := gen_random_uuid();
        v_paid_on date := coalesce(nullif(p->>'paid_on','')::date, (now() at time zone 'Asia/Kolkata')::date);
        bonus bigint; earned bigint; rec bigint; net bigint; via text; lines jsonb; vres jsonb; n integer := 0;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if exists (select 1 from payroll_run where status = 'final' and period_start = v_start) then
    raise exception 'Salary for this month is already paid';
  end if;
  prev := public.payroll_preview(v_start);
  if v_paid_on < (prev->>'period_end')::date - 15 then raise exception 'Pay date is before the salary month'; end if;
  insert into payroll_run (id, period_start, period_end, paid_on) values (v_run, v_start, (prev->>'period_end')::date, v_paid_on);
  for rw in select * from jsonb_array_elements(prev->'rows') loop
    l := null;
    select x into l from jsonb_array_elements(coalesce(p->'lines','[]')) x where x->>'staff_id' = rw->>'staff_id';
    if l is null then continue; end if;                     -- not included this month
    bonus := greatest(coalesce(nullif(l->>'bonus','')::bigint, 0), 0);
    earned := (rw->>'gross')::bigint - (rw->>'late_cut')::bigint + bonus;
    rec := least(greatest(coalesce(nullif(l->>'recover','')::bigint, 0), 0), greatest((rw->>'due')::bigint, 0), earned);
    net := earned - rec;
    via := coalesce(nullif(l->>'paid_from',''), 'cash');
    if via not in ('cash','bank') then raise exception 'Pay from cash or bank'; end if;
    vres := null;
    if earned > 0 then
      lines := jsonb_build_array(jsonb_build_object('ledger_id', public.sys_ledger('salary'), 'amount', earned));
      if rec > 0 then lines := lines || jsonb_build_object('ledger_id', public.sys_ledger('staff_advances'), 'amount', -rec); end if;
      if net > 0 then lines := lines || jsonb_build_object('ledger_id', public.sys_ledger(via), 'amount', -net); end if;
      vres := public.save_voucher(jsonb_build_object('vtype', 'PAYMENT', 'vdate', v_paid_on, 'staff_id', rw->>'staff_id',
        'narration', format('Salary %s to %s · %s', to_char(v_start, 'DD Mon'), to_char((prev->>'period_end')::date, 'DD Mon YYYY'), rw->>'name'),
        'lines', lines));
    end if;
    insert into payroll_line (run_id, staff_id, monthly_salary, period_days, work_days, absent_days, paid_days, lates,
                              gross, late_cut, bonus, earned, recovered, net, paid_from, voucher_id, detail)
    values (v_run, (rw->>'staff_id')::uuid, (rw->>'monthly_salary')::bigint, (rw->>'period_days')::integer,
            (rw->>'work_days')::integer, (rw->>'absent_days')::numeric, (rw->>'paid_days')::numeric, (rw->>'lates')::integer,
            (rw->>'gross')::bigint, (rw->>'late_cut')::bigint, bonus, earned, rec, net, via, (vres->>'id')::uuid, rw);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Choose at least one staff member to pay'; end if;
  return jsonb_build_object('id', v_run, 'count', n);
end $$;

create or replace function public.void_payroll(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  for v in select voucher_id from payroll_line where run_id = p_id and voucher_id is not null loop
    perform public.void_voucher(v);
  end loop;
  update payroll_run set status = 'void' where id = p_id;
end $$;

do $$ declare f text; begin
  foreach f in array array['attendance_locked(date)','mark_attendance(jsonb)','payroll_preview(date)','run_payroll(jsonb)','void_payroll(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
