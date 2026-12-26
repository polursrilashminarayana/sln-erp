-- Run on an EMPTY copy of the database. Everything is rolled back.
begin;
create function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$ begin if c is not true then raise exception 'TEST FAILED: %', m; end if; raise notice 'ok  %', m; end $$;
create function pg_temp.fails(q text, like_ text, m text) returns void language plpgsql as $$ begin
  begin execute q; exception when others then if sqlerrm ilike '%'||like_||'%' then raise notice 'ok  %', m; return; end if; raise exception 'TEST FAILED: % -> %', m, sqlerrm; end; raise exception 'TEST FAILED (no error): %', m; end $$;
select pg_temp.ok((select (s,e)=('2026-11-17','2026-12-16') from staff_month('2025-03-17','2026-12-26',0)),'joined 17th: 17 Nov to 16 Dec');
select pg_temp.ok((select (s,e)=('2026-11-01','2026-11-30') from staff_month('2024-06-01','2026-12-26',0)),'joined 1st: whole November');
select pg_temp.ok((select (s,e)=('2026-12-01','2026-12-31') from staff_month('2024-06-01','2026-12-31',0)),'last day counts as over');
select pg_temp.ok((select (s,e)=('2026-10-17','2026-11-16') from staff_month('2025-03-17','2026-12-26',1)),'one month back');
select pg_temp.ok((select (s,e)=('2026-12-17','2027-01-16') from staff_month('2025-03-17','2026-12-26',-1)),'month running now');
select pg_temp.ok((select (s,e)=('2027-02-28','2027-03-30') from staff_month('2026-08-31','2027-03-30',0)),'joined 31st: February handled');
select pg_temp.ok((select (s,e)=('2026-12-13','2027-01-12') from staff_month('2026-12-13','2026-12-26',0)),'new staff: first month shown while running');
select pg_temp.ok((select s is null from staff_month('2026-12-13','2026-12-26',1)),'nothing before joining');
do $$ declare j date; d date; i int; a record; b record; begin   -- months never overlap and never leave a gap
  foreach j in array array['2024-01-01','2024-01-13','2024-01-29','2024-01-30','2024-01-31']::date[] loop for i in 1..30 loop d := date '2026-12-31';
    select * into a from staff_month(j,d,i); select * into b from staff_month(j,d,i-1); if a.s is not null and a.e + 1 <> b.s then raise exception 'TEST FAILED gap % % %', j,a,b; end if; end loop; end loop; raise notice 'ok  no gaps or overlaps over 30 months'; end $$;
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000000a','o@x');
select set_config('app.uid','00000000-0000-0000-0000-00000000000a',true);
insert into staff(id,name) values ('10000000-0000-0000-0000-000000000001','A'),('10000000-0000-0000-0000-000000000002','B');
insert into staff_pay(staff_id,monthly_salary,joining_date) select '10000000-0000-0000-0000-000000000001',1000000,((now() at time zone 'Asia/Kolkata')::date - interval '3 months')::date;
insert into staff_pay(staff_id,monthly_salary,joining_date) select '10000000-0000-0000-0000-000000000002',900000,((now() at time zone 'Asia/Kolkata')::date - 10);
set local role authenticated;
do $$ declare p jsonb; x jsonb; y jsonb; r jsonb; day1 date; begin
  p := payroll_due(0); select v into x from jsonb_array_elements(p->'rows') v where v->>'name'='A'; select v into y from jsonb_array_elements(p->'rows') v where v->>'name'='B';
  perform pg_temp.ok((x->>'gross')::bigint=1000000 and (x->>'over')::boolean and not (y->>'over')::boolean,'full month = full salary; B still in first month');
  perform pg_temp.ok((x->>'pay_on')::date=(x->>'period_end')::date+7,'pay day is a week after the month ends');
  perform pg_temp.fails('select run_payroll(''{"lines":[{"staff_id":"10000000-0000-0000-0000-000000000002"}]}'')','not over','cannot pay B yet');
  r := run_payroll('{"lines":[{"staff_id":"10000000-0000-0000-0000-000000000001"}]}');
  perform pg_temp.fails('select run_payroll(''{"lines":[{"staff_id":"10000000-0000-0000-0000-000000000001"}]}'')','already paid','cannot pay A twice');
  day1 := (x->>'period_start')::date;
  perform pg_temp.fails(format('select mark_attendance(''{"day":"%s","marks":[{"staff_id":"10000000-0000-0000-0000-000000000001","status":"A"}]}'')',day1),'already paid','A''s paid days are locked');
  perform pg_temp.ok(mark_attendance(jsonb_build_object('day',day1,'marks','[{"staff_id":"10000000-0000-0000-0000-000000000002","status":"P"}]'::jsonb))=1,'B''s same day is not locked');
  perform pg_temp.ok(jsonb_array_length(payroll_due(1)->'rows')=1 and (payroll_due(1)#>>'{rows,0,paid_run}') is null,'month before is separate and unpaid');
  perform run_payroll('{"back":1,"lines":[{"staff_id":"10000000-0000-0000-0000-000000000001"}]}');
  perform pg_temp.ok((select sum(amount) from ledger_entry)=0 and (select count(*) from payroll_line)=2,'both months paid, books balance');
  perform void_payroll((r->>'id')::uuid);
  perform pg_temp.ok((payroll_due(0)#>>'{rows,0,paid_run}') is null,'cancelled salary can be paid again');
end $$;
rollback;
