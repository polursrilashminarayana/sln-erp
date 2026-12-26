-- Run on an EMPTY copy of the database (never on the live one). Everything is rolled back.
begin;
set local client_min_messages = notice;
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000000a','o@x'),('00000000-0000-0000-0000-00000000000b','c@x');
update app_user set role='cashier', is_active=true, counter_id=(select id from counter where code='A' limit 1) where id='00000000-0000-0000-0000-00000000000b';
create function pg_temp.be(w text) returns void language sql as $$ select set_config('app.uid','00000000-0000-0000-0000-00000000000'||w,true) $$;
create function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$ begin if c is not true then raise exception 'TEST FAILED: %', m; end if; raise notice 'ok  %', m; end $$;
create function pg_temp.fails(q text, like_ text, m text) returns void language plpgsql as $$ begin
  begin execute q; exception when others then if sqlerrm ilike '%'||like_||'%' then raise notice 'ok  %', m; return; end if; raise exception 'TEST FAILED: % -> %', m, sqlerrm; end;
  raise exception 'TEST FAILED (no error): %', m; end $$;
select pg_temp.be('a');
insert into staff(name) values ('Test staff');
insert into supplier(name) values ('Test supplier');
select save_product(jsonb_build_object('name','Test saree','category_id',(select id from category limit 1),'tax_rule_id',(select id from tax_rule where rate_high is null limit 1),
  'hsn_code','5007','mrp_paise',120000,'price_paise',100000,'variants',jsonb_build_array(jsonb_build_object('sku','T1','size','Free','opening_qty',40,'cost_paise',60000))));
create temp table k as select (select variant_id from catalogue where sku='T1') v, (select id from counter where code='A' limit 1) c, (select id from staff where name='Test staff') s;
grant select on k to authenticated;
create function pg_temp.sale(x jsonb) returns jsonb language sql as $$ select create_sale_v2(jsonb_build_object('client_uuid',gen_random_uuid(),'counter_id',c,'staff_id',s,'billed_at',now()) || x) from k $$;
create function pg_temp.ln(q int, u bigint, b text default null) returns jsonb language sql as $$ select jsonb_strip_nulls(jsonb_build_object('variant_id',v,'qty',q,'unit_price',u,'return_of_bill',b)) from k $$;
create function pg_temp.pay(m text, a bigint, r text default null) returns jsonb language sql as $$ select jsonb_strip_nulls(jsonb_build_object('mode',m,'amount',a,'ref',r)) $$;
set local role authenticated;
do $t$
declare o uuid; o2 uuid; o3 uuid; b jsonb; d jsonb; n bigint; pid bigint; j jsonb; cat uuid := (select category_id from catalogue where sku='T1');
begin
  perform pg_temp.be('a');
  insert into counter_offer(title,kind,value,category_ids) values ('20% off','percent',20,array[cat]) returning id into o;
  insert into counter_offer(title,kind,buy_qty,get_qty) values ('Buy 2 get 1','buy_get',2,1) returning id into o2;
  insert into counter_offer(title,kind,buy_qty,value) values ('3 for 2500','bundle',3,250000) returning id into o3;
  perform pg_temp.be('b');
  perform pg_temp.fails('insert into counter_offer(title,kind,value) values (''x'',''percent'',50)','row-level security','cashier cannot make offers');
  perform pg_temp.fails('select pg_temp.sale(jsonb_build_object(''lines'',jsonb_build_array(pg_temp.ln(1,80000)),''payments'',jsonb_build_array(pg_temp.pay(''cash'',80000))))','Discount is more','20% without an offer is still refused');
  b := pg_temp.sale(jsonb_build_object('offer',jsonb_build_object('id',o),'lines',jsonb_build_array(pg_temp.ln(1,80000)||'{"offer_disc":20000}'),'payments',jsonb_build_array(pg_temp.pay('cash',80000))));
  perform pg_temp.ok((select offer_discount=20000 and offer_title='20% off' and net_total=80000 from sale_bill where id=(b->>'id')::uuid),'20% offer billed by cashier');
  perform pg_temp.fails('select pg_temp.sale(jsonb_build_object(''lines'',jsonb_build_array(pg_temp.ln(1,80000)),''payments'',jsonb_build_array(pg_temp.pay(''cash'',80000))))','Discount is more','limit is back on right after an offer bill');
  perform pg_temp.fails(format('select pg_temp.sale(jsonb_build_object(''offer'',jsonb_build_object(''id'',%L),''lines'',jsonb_build_array(pg_temp.ln(1,70000)||''{"offer_disc":30000}''),''payments'',jsonb_build_array(pg_temp.pay(''cash'',70000))))',o),'gives less','offer cannot be stretched');
  perform pg_temp.fails(format('select pg_temp.sale(jsonb_build_object(''offer'',jsonb_build_object(''id'',%L),''bill_discount_paise'',20000,''lines'',jsonb_build_array(pg_temp.ln(1,80000)||''{"offer_disc":20000}''),''payments'',jsonb_build_array(pg_temp.pay(''cash'',60000))))',o),'Discount is more','big extra discount on top of an offer refused');
  b := pg_temp.sale(jsonb_build_object('offer',jsonb_build_object('id',o2),'lines',jsonb_build_array(pg_temp.ln(2,66667)||'{"offer_disc":33333}',pg_temp.ln(1,66666)||'{"offer_disc":33334}'),'payments',jsonb_build_array(pg_temp.pay('upi',200000))));
  perform pg_temp.ok((select offer_discount=100000 from sale_bill where id=(b->>'id')::uuid),'buy 2 get 1: one of three free');
  perform pg_temp.ok((bill_for_return(b->>'bill_no')#>>'{lines,0,paid}')::bigint=66666,'returning from a buy 2 get 1 gives the shared price, not full');
  perform pg_temp.fails(format('select pg_temp.sale(jsonb_build_object(''offer'',jsonb_build_object(''id'',%L),''lines'',jsonb_build_array(pg_temp.ln(2,50000)||''{"offer_disc":50000}''),''payments'',jsonb_build_array(pg_temp.pay(''upi'',100000))))',o2),'gives less','2 pieces do not get buy 2 get 1');
  -- payment correction
  perform pg_temp.fails('select change_payment_mode(1,''upi'')','Owner only','cashier cannot change a payment');
  perform pg_temp.be('a');
  select id into pid from sale_payment where bill_id=(b->>'id')::uuid;
  perform change_payment_mode(pid,'cash');
  perform pg_temp.ok((select mode='cash' from sale_payment where id=pid) and (select sum(amount) from ledger_entry)=0 and exists(select 1 from audit_log where table_name='sale_payment'),'owner corrects UPI to cash, books balance, logged');
  update counter_offer set is_active=false where id=o; 
  perform pg_temp.fails(format('select pg_temp.sale(jsonb_build_object(''billed_at'',now(),''offer'',jsonb_build_object(''id'',%L),''lines'',jsonb_build_array(pg_temp.ln(1,80000)||''{"offer_disc":20000}''),''payments'',jsonb_build_array(pg_temp.pay(''cash'',80000))))',o),'not running','stopped offer refused');
  -- credit limit 1500
  update setting set value='150000' where key='customer_credit_limit';
  perform pg_temp.be('b');
  d := '{"customer":{"mobile":"9876543210"}}';
  perform pg_temp.sale(d||jsonb_build_object('lines',jsonb_build_array(pg_temp.ln(1,100000)),'payments',jsonb_build_array(pg_temp.pay('credit',100000))));
  perform pg_temp.ok((customer_credit('9876543210')->>'due')::bigint=100000,'cashier sees what the customer owes');
  perform pg_temp.fails(format('select pg_temp.sale(%L::jsonb||jsonb_build_object(''lines'',jsonb_build_array(pg_temp.ln(1,100000)),''payments'',jsonb_build_array(pg_temp.pay(''credit'',100000))))',d),'credit limit','credit over the limit refused for cashier');
  -- booking with an offer price keeps its price at billing, also for a cashier
  j := save_order(jsonb_build_object('client_uuid',gen_random_uuid(),'kind','booking','need_by',current_date,'staff_id',(select s from k),'customer','{"mobile":"9876543210"}'::jsonb,'offer',jsonb_build_object('id',o3),'lines',jsonb_build_array(pg_temp.ln(2,83333)||'{"offer_disc":16667}',pg_temp.ln(1,83334)||'{"offer_disc":16666}')));
  perform pg_temp.ok((select total=250000 from sale_order where id=(j->>'id')::uuid),'booking saved with bundle price 3 for 2500');
  perform pg_temp.fails(format('select pg_temp.sale(%L::jsonb||jsonb_build_object(''order_id'',%L,''lines'',jsonb_build_array(pg_temp.ln(1,83333)),''payments'',jsonb_build_array(pg_temp.pay(''cash'',83300))))',d,j->>'id'),'Discount is more','bundle price does not hold for fewer pieces');
  b := pg_temp.sale(d||jsonb_build_object('order_id',j->>'id','lines',jsonb_build_array(pg_temp.ln(2,83333),pg_temp.ln(1,83334)),'payments',jsonb_build_array(pg_temp.pay('cash',250000))));
  perform pg_temp.ok((b->>'net_total')::bigint=250000,'cashier bills the booking at its agreed price');
  -- tailoring
  d := jsonb_build_object('client_uuid',gen_random_uuid(),'mobile','9876543210','work','Blouse stitching','due_on',current_date+5,'charge',45000,'measurements','Bust 36');
  j := save_tailor_job(d);
  perform pg_temp.ok(j->>'job_no' like 'ST/%/0001' and save_tailor_job(d)->>'id'=j->>'id','tailoring job saved once: '||(j->>'job_no'));
  perform set_tailor_status((j->>'id')::uuid,'ready'); perform set_tailor_status((j->>'id')::uuid,'delivered');
  perform pg_temp.fails(format('select set_tailor_status(%L,''new'')',j->>'id'),'already finished','cashier cannot reopen a delivered job');
  perform pg_temp.fails('select customer_owes((select id from customer limit 1))','permission denied','internal functions are locked');
end $t$;
reset role;
rollback;
