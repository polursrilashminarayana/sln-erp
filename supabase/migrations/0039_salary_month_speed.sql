-- SLN ERP · Salary month from each person's own joining date (paid a week after it ends), and faster database rules

-- ---------------------------------------------------------
-- 1. Salary month: joined on the 17th → 17th to 16th. No joining date → 1st to month end.
--    p_back 0 = the latest month that is over, 1 = the one before, -1 = the month running now.
-- ---------------------------------------------------------
create or replace function public.staff_month(p_join date, p_today date, p_back integer, out s date, out e date)
language plpgsql immutable set search_path = public as $$
declare j date := coalesce(p_join, '2020-01-01'); n integer;
begin
  -- how many whole months are over; counted from the joining date itself, so the 31st stays right after February
  n := (extract(year from p_today) - extract(year from j))::int * 12 + (extract(month from p_today) - extract(month from j))::int + 1;
  while n > 0 and (j + make_interval(months => n))::date - 1 > p_today loop n := n - 1; end loop;
  n := greatest(n, 0) - 1 - p_back;
  if n < 0 then
    if p_back <> 0 or n < -1 then return; end if;
    n := 0;                                   -- first month still running: show it
  end if;
  s := (j + make_interval(months => n))::date;
  e := (j + make_interval(months => n + 1))::date - 1;
end $$;

alter table public.payroll_line add column if not exists period_start date, add column if not exists period_end date;
update public.payroll_line l set period_start = r.period_start, period_end = r.period_end from public.payroll_run r where r.id = l.run_id and l.period_start is null;
alter table public.payroll_line alter column period_start set not null, alter column period_end set not null;
drop index if exists public.payroll_run_period_uq;         -- people are now paid on different days
create index if not exists payroll_line_staff_idx on public.payroll_line (staff_id, period_end);
create index if not exists payroll_line_run_idx on public.payroll_line (run_id);

-- a day is locked for one person once that person's salary for it is paid
create or replace function public.attendance_locked(p_day date, p_staff uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_date_locked(p_day) or exists (select 1 from payroll_line l join payroll_run r on r.id = l.run_id
    where r.status = 'final' and l.staff_id = p_staff and p_day between l.period_start and l.period_end)
$$;
do $$ declare d text; begin
  select pg_get_functiondef('public.mark_attendance(jsonb)'::regprocedure) into d;
  d := replace(d, '  if public.attendance_locked(v_day) then raise exception ''Salary for % is already paid. Void that salary run to change attendance.'', v_day; end if;', '');
  d := replace(d, 'then raise exception ''Staff not found''; end if;', 'then raise exception ''Staff not found''; end if;
    if public.attendance_locked(v_day, (m->>''staff_id'')::uuid) then raise exception ''Salary for % is already paid. Void that salary to change attendance.'', v_day; end if;');
  if position('attendance_locked(v_day, ' in d) = 0 or position('attendance_locked(v_day)' in d) > 0 then raise exception 'Could not patch mark_attendance'; end if;
  execute d;
  select pg_get_functiondef(oid) into d from pg_proc where proname = 'att_record' and pronamespace = 'public'::regnamespace;
  d := replace(d, 'attendance_locked(v_day)', 'attendance_locked(v_day, p_staff)');
  if position('v_day, p_staff)' in d) = 0 then raise exception 'Could not patch att_record'; end if;
  execute d;
  select pg_get_functiondef('public.set_permission(uuid, date, integer, text)'::regprocedure) into d;
  d := replace(d, 'attendance_locked(p_day)', 'attendance_locked(p_day, p_staff)');
  if position('p_day, p_staff)' in d) = 0 then raise exception 'Could not patch set_permission'; end if;
  execute d;
  select pg_get_functiondef(oid) into d from pg_proc where proname = 'report' and pronamespace = 'public'::regnamespace;
  d := replace(replace(d, 'to_char(pr.period_start,', 'to_char(pl.period_start,'), 'to_char(pr.period_end,', 'to_char(pl.period_end,');
  if position('pl.period_end' in d) = 0 then raise exception 'Could not patch report'; end if;
  execute d;
end $$;
drop function public.attendance_locked(date);
drop function public.payroll_preview(date);
drop function public.salary_period(date);

create or replace function public.payroll_due(p_back integer default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p_start date; v_today date := (now() at time zone 'Asia/Kolkata')::date; v_end date; v_days integer; v_free integer; out jsonb := '[]'::jsonb; r record; ru jsonb; aq jsonb;
        f date; t date; c_h integer; c_a integer; c_l integer; c_late integer; c_marked integer; c_longlate integer;
        work integer; extra_l numeric; absent numeric; paid numeric; gross bigint; cut bigint; due bigint;
        v_open time; v_close time; shift_min integer; perm_manual integer; perm_early integer; perm_total integer; perm_extra integer;
        perm_cut bigint; sales bigint; inc bigint; pct numeric; day_pay numeric; extra_lates integer;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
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
    select m.s, m.e into p_start, v_end from public.staff_month(r.joining_date, v_today, p_back) m;
    if p_start is null then continue; end if;                      -- before this person joined
    v_days := v_end - p_start + 1;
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
      'period_start', p_start, 'period_end', v_end, 'pay_on', v_end + 7, 'over', v_end <= v_today, 'no_joining', r.joining_date is null,
      'paid_run', (select pl.run_id from payroll_line pl join payroll_run pr on pr.id = pl.run_id where pr.status = 'final' and pl.staff_id = r.id
                     and pl.period_start <= v_end and pl.period_end >= p_start limit 1),
      'from', f, 'to', t, 'period_days', v_days, 'work_days', work,
      'half', c_h, 'absent', c_a, 'leave', c_l, 'extra_leave', extra_l, 'unmarked', work - c_marked, 'very_late', c_longlate,
      'absent_days', absent, 'paid_days', paid, 'lates', c_late, 'late_free', v_free,
      'gross', gross, 'late_cut', cut, 'perm_min', perm_manual, 'early_min', perm_early, 'perm_free', coalesce((ru->>'perm_free_min')::int, 120),
      'perm_extra', perm_extra, 'perm_cut', perm_cut,
      'sales', sales, 'target', r.sales_target, 'inc_pct', pct, 'incentive', inc, 'due', coalesce(due, 0));
  end loop;
  return jsonb_build_object('back', p_back, 'rows', out);
end $$;

-- run_payroll(p): {back, paid_on, lines:[{staff_id, bonus, recover, paid_from, incentive}]} — each person for their own month
create or replace function public.run_payroll(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_back integer := coalesce((p->>'back')::integer, 0); prev jsonb; rw jsonb; l jsonb; v_run uuid := gen_random_uuid(); v_today date := (now() at time zone 'Asia/Kolkata')::date;
        v_paid_on date := coalesce(nullif(p->>'paid_on','')::date, v_today); v_s date; v_e date; v_min date; v_max date;
        bonus bigint; earned bigint; rec bigint; net bigint; inc bigint; cut_p bigint; via text; lines jsonb; vres jsonb; n integer := 0;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if v_back < 0 then raise exception 'This salary month is not over yet'; end if;
  if v_paid_on > v_today then raise exception 'The pay date has not come yet'; end if;
  perform pg_advisory_xact_lock(hashtext('payroll'));
  prev := public.payroll_due(v_back);
  insert into payroll_run (id, period_start, period_end, paid_on) values (v_run, v_paid_on, v_paid_on, v_paid_on);
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    rw := null;
    select x into rw from jsonb_array_elements(prev->'rows') x where x->>'staff_id' = l->>'staff_id';
    if rw is null then raise exception 'Staff not found'; end if;
    v_s := (rw->>'period_start')::date; v_e := (rw->>'period_end')::date;
    if nullif(l->>'period_start','') is not null and (l->>'period_start')::date <> v_s then raise exception 'The salary month has changed. Open the page again.'; end if;
    if not (rw->>'over')::boolean then raise exception 'The salary month of % is not over yet', rw->>'name'; end if;
    if exists (select 1 from payroll_line pl join payroll_run pr on pr.id = pl.run_id where pr.status = 'final' and pl.staff_id = (rw->>'staff_id')::uuid
                and pl.period_start <= v_e and pl.period_end >= v_s) then raise exception '% is already paid for this salary month', rw->>'name'; end if;
    if v_paid_on < v_e then raise exception 'Pay date is before the salary month of % ends', rw->>'name'; end if;
    v_min := least(v_min, v_s); v_max := greatest(v_max, v_e);
    bonus := greatest(coalesce(nullif(l->>'bonus','')::bigint, 0), 0);
    inc := case when coalesce((l->>'incentive')::boolean, true) then coalesce((rw->>'incentive')::bigint, 0) else 0 end;
    cut_p := coalesce((rw->>'perm_cut')::bigint, 0);
    earned := (rw->>'gross')::bigint - (rw->>'late_cut')::bigint - cut_p + inc + bonus;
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
        'narration', format('Salary %s to %s · %s', to_char(v_s, 'DD Mon'), to_char(v_e, 'DD Mon YYYY'), rw->>'name'), 'lines', lines));
    end if;
    insert into payroll_line (run_id, staff_id, monthly_salary, period_days, work_days, absent_days, paid_days, lates, gross, late_cut, bonus, earned, recovered, net,
                              paid_from, voucher_id, detail, perm_cut, incentive, period_start, period_end)
    values (v_run, (rw->>'staff_id')::uuid, (rw->>'monthly_salary')::bigint, (rw->>'period_days')::integer, (rw->>'work_days')::integer, (rw->>'absent_days')::numeric,
            (rw->>'paid_days')::numeric, (rw->>'lates')::integer, (rw->>'gross')::bigint, (rw->>'late_cut')::bigint, bonus, earned, rec, net, via, (vres->>'id')::uuid, rw,
            cut_p, inc, v_s, v_e);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Choose at least one staff member to pay'; end if;
  update payroll_run set period_start = v_min, period_end = v_max where id = v_run;
  return jsonb_build_object('id', v_run, 'count', n);
end $$;

do $$ declare f text; begin
  foreach f in array array['staff_month(date, date, integer)','attendance_locked(date, uuid)','payroll_due(integer)','run_payroll(jsonb)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------
-- 2. Speed: "is this the owner?" was asked again for every row. Now it is asked once per request.
-- ---------------------------------------------------------
do $$ declare r record; q text; c text; begin
  for r in select * from pg_policies where schemaname = 'public' and (coalesce(qual,'') || coalesce(with_check,'')) ~ '(is_owner|is_active_user|auth\.uid)\(\)'
           and (coalesce(qual,'') || coalesce(with_check,'')) !~* 'select' loop
    q := regexp_replace(r.qual, '((?:public\.)?is_owner\(\)|(?:public\.)?is_active_user\(\)|auth\.uid\(\))', '(select \1)', 'g');
    c := regexp_replace(r.with_check, '((?:public\.)?is_owner\(\)|(?:public\.)?is_active_user\(\)|auth\.uid\(\))', '(select \1)', 'g');
    execute format('alter policy %I on public.%I', r.policyname, r.tablename) || coalesce(' using (' || q || ')', '') || coalesce(' with check (' || c || ')', '');
  end loop;
end $$;

-- indexes the reports, books and dues use
create index if not exists voucher_line_voucher_idx on public.voucher_line (voucher_id);
create index if not exists voucher_line_ledger_idx on public.voucher_line (ledger_id);
create index if not exists voucher_customer_idx on public.voucher (customer_id) where customer_id is not null;
create index if not exists voucher_staff_idx on public.voucher (staff_id) where staff_id is not null;
create index if not exists sale_bill_staff_idx on public.sale_bill (staff_id, bill_date);
create index if not exists sale_bill_counter_idx on public.sale_bill (counter_id);
create index if not exists sale_payment_staff_idx on public.sale_payment (staff_id) where staff_id is not null;
create index if not exists sale_payment_cn_idx on public.sale_payment (credit_note_id) where credit_note_id is not null;
create index if not exists sale_payment_ref_idx on public.sale_payment (ref) where mode = 'advance';
create index if not exists credit_note_bill_idx on public.credit_note (from_bill_id);
create index if not exists credit_note_customer_idx on public.credit_note (customer_id);
create index if not exists supplier_payment_supplier_idx on public.supplier_payment (supplier_id);
create index if not exists stock_count_line_count_idx on public.stock_count_line (count_id);
create index if not exists online_order_line_variant_idx on public.online_order_line (variant_id);
create index if not exists online_order_bill_idx on public.online_order (sale_bill_id);
