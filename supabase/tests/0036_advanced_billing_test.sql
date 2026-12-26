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
  'hsn_code','5007','mrp_paise',120000,'price_paise',100000,'variants',jsonb_build_array(jsonb_build_object('sku','T1','size','Free','opening_qty',10,'cost_paise',60000))));
create temp table k as select (select variant_id from catalogue where sku='T1') v, (select id from counter where code='A' limit 1) c, (select id from staff where name='Test staff') s;
grant select on k to authenticated;
create function pg_temp.sale(x jsonb) returns jsonb language sql as $$ select create_sale_v2(jsonb_build_object('client_uuid',gen_random_uuid(),'counter_id',c,'staff_id',s,'billed_at',now()) || x) from k $$;
create function pg_temp.ln(q int, u bigint, b text default null) returns jsonb language sql as $$ select jsonb_strip_nulls(jsonb_build_object('variant_id',v,'qty',q,'unit_price',u,'return_of_bill',b)) from k $$;
create function pg_temp.pay(m text, a bigint, r text default null) returns jsonb language sql as $$ select jsonb_strip_nulls(jsonb_build_object('mode',m,'amount',a,'ref',r)) $$;
set local role authenticated;
do $t$
declare b1 jsonb; b2 jsonb; o jsonb; e jsonb; f jsonb; d jsonb; g text := '33ABCDE1234F1Z5'; bz jsonb; n bigint;
begin
  perform pg_temp.be('b');  -- cashier
  -- exchange
  b1 := pg_temp.sale(jsonb_build_object('lines',jsonb_build_array(pg_temp.ln(3,100000)),'bill_discount_paise',30000,'payments',jsonb_build_array(pg_temp.pay('cash',270000))));
  f := bill_for_return(lower(b1->>'bill_no'));
  perform pg_temp.ok((f#>>'{lines,0,paid}')::bigint=90000 and (f#>>'{lines,0,left}')::int=3,'exchange shows price really paid (900, not 1000)');
  perform pg_temp.fails(format('select pg_temp.sale(jsonb_build_object(''lines'',jsonb_build_array(pg_temp.ln(-1,100000,%L))))',b1->>'bill_no'),'customer paid 900.00','cannot return at more than paid');
  perform pg_temp.fails(format('select pg_temp.sale(jsonb_build_object(''lines'',jsonb_build_array(pg_temp.ln(-4,90000,%L))))',b1->>'bill_no'),'More pieces','cannot return more than sold');
  b2 := pg_temp.sale(jsonb_build_object('lines',jsonb_build_array(pg_temp.ln(-2,90000,lower(b1->>'bill_no')))));
  perform pg_temp.ok(b2->>'credit_note_no' is not null and (b2->>'net_total')::bigint=-180000,'return gives credit note 1800');
  perform pg_temp.ok((bill_for_return(b1->>'bill_no')#>>'{lines,0,left}')::int=1,'one piece left to return');
  perform pg_temp.fails(format('select pg_temp.sale(jsonb_build_object(''lines'',jsonb_build_array(pg_temp.ln(-1,90000,%L),pg_temp.ln(-1,90000,%L))))',b1->>'bill_no',b1->>'bill_no'),'More pieces','two lines cannot beat the limit');
  perform pg_temp.fails('select pg_temp.sale(jsonb_build_object(''lines'',jsonb_build_array(pg_temp.ln(-1,90000,''SLN/A/26-27/9999''))))','not found','wrong bill number refused');
  perform pg_temp.be('a');
  perform pg_temp.fails(format('select void_sale(%L,''x'')',b1->>'id'),'exchanged on','bill with an exchange cannot be cancelled');
  -- business bill
  bz := jsonb_build_object('gstin',lower(g),'name','ABC Traders','address','Polur');
  perform pg_temp.fails('select pg_temp.sale(jsonb_build_object(''buyer'',''{"gstin":"33ABC","name":"x"}''::jsonb,''lines'',jsonb_build_array(pg_temp.ln(1,100000)),''payments'',jsonb_build_array(pg_temp.pay(''cash'',100000))))','looks wrong','bad GSTIN refused');
  b2 := pg_temp.sale(jsonb_build_object('buyer',bz,'lines',jsonb_build_array(pg_temp.ln(2,100000)),'payments',jsonb_build_array(pg_temp.pay('upi',200000))));
  perform pg_temp.ok((select buyer_gstin=g and buyer_name='ABC Traders' from sale_bill where id=(b2->>'id')::uuid),'business GSTIN saved');
  perform pg_temp.fails(format('select pg_temp.sale(jsonb_build_object(''lines'',jsonb_build_array(pg_temp.ln(-1,100000,%L))))',b2->>'bill_no'),'separate bill','business return needs a business bill');
  e := pg_temp.sale(jsonb_build_object('buyer',bz,'lines',jsonb_build_array(pg_temp.ln(-1,100000,b2->>'bill_no'))));
  perform pg_temp.ok((e->>'net_total')::bigint=-100000,'business return works');
  -- booking
  perform pg_temp.be('b');
  perform pg_temp.fails('select save_order(jsonb_build_object(''client_uuid'',gen_random_uuid(),''kind'',''booking'',''need_by'',current_date,''staff_id'',(select s from k),''customer'',''{"mobile":"9876543210"}''::jsonb,''lines'',jsonb_build_array(pg_temp.ln(1,80000))))','Discount is more','cashier discount limit holds for bookings');
  d := jsonb_build_object('client_uuid',gen_random_uuid(),'kind','booking','need_by',current_date+20,'staff_id',(select s from k),'customer',jsonb_build_object('mobile','9876543210','name','Mala'),
       'lines',jsonb_build_array(pg_temp.ln(2,100000)),'advance',jsonb_build_object('amount',50000,'mode','cash'));
  o := save_order(d);
  perform pg_temp.ok(save_order(d)->>'order_no'=o->>'order_no' and (select count(*) from sale_order)=1,'same booking sent twice is saved once');
  perform pg_temp.ok((o->>'order_no') like 'BK/%/0001','booking number '||(o->>'order_no'));
  perform pg_temp.ok((select qty from booked_pieces())=2,'pieces kept aside');
  perform pg_temp.ok(add_order_advance((o->>'id')::uuid,20000,'upi')=70000,'second advance added');
  perform pg_temp.fails(format('select add_order_advance(%L,999900,''cash'')',o->>'id'),'more than the total','advance cannot pass the total');
  perform pg_temp.fails(format('select close_order(%L,''x'',''cash'')',o->>'id'),'Only the owner','cashier cannot give back an advance');
  perform pg_temp.fails(format('select pg_temp.sale(jsonb_build_object(''customer'',''{"mobile":"9876543210"}''::jsonb,''lines'',jsonb_build_array(pg_temp.ln(1,100000)),''payments'',jsonb_build_array(pg_temp.pay(''advance'',70000,%L),pg_temp.pay(''cash'',30000))))',o->>'order_no'),'Make bill','advance only through Make bill');
  perform pg_temp.fails(format('select pg_temp.sale(jsonb_build_object(''order_id'',%L,''customer'',''{"mobile":"9876543211"}''::jsonb,''lines'',jsonb_build_array(pg_temp.ln(2,100000)),''payments'',jsonb_build_array(pg_temp.pay(''advance'',70000,%L),pg_temp.pay(''cash'',130000))))',o->>'id',o->>'order_no'),'another customer','advance stays with its customer');
  perform pg_temp.fails(format('select pg_temp.sale(jsonb_build_object(''order_id'',%L,''customer'',''{"mobile":"9876543210"}''::jsonb,''lines'',jsonb_build_array(pg_temp.ln(2,100000)),''payments'',jsonb_build_array(pg_temp.pay(''advance'',50000,%L),pg_temp.pay(''advance'',50000,%L),pg_temp.pay(''cash'',100000))))',o->>'id',o->>'order_no',o->>'order_no'),'less than that','advance cannot be used twice in one bill');
  b2 := pg_temp.sale(jsonb_build_object('order_id',o->>'id','customer',jsonb_build_object('mobile','9876543210'),'lines',jsonb_build_array(pg_temp.ln(2,100000)),
        'payments',jsonb_build_array(pg_temp.pay('advance',70000,o->>'order_no'),pg_temp.pay('cash',130000))));
  perform pg_temp.ok((order_list('billed')#>>'{0,advance_left}')::bigint=0 and order_list('billed')#>>'{0,bill_no}'=b2->>'bill_no','booking billed, advance used up');
  perform pg_temp.fails(format('select pg_temp.sale(jsonb_build_object(''order_id'',%L,''lines'',jsonb_build_array(pg_temp.ln(1,100000)),''payments'',jsonb_build_array(pg_temp.pay(''cash'',100000))))',o->>'id'),'already billed','booking cannot be billed twice');
  perform pg_temp.be('a');
  perform pg_temp.ok((select sum(amount) from ledger_entry)=0,'books balance (debits = credits)');
  perform pg_temp.ok(coalesce((select sum(amount) from ledger_entry where ledger_id=sys_ledger('customer_advances')),0)=0,'advance ledger back to zero after billing');
  perform void_sale((b2->>'id')::uuid,'test');
  perform pg_temp.ok((order_list('open')#>>'{0,advance_left}')::bigint=70000,'cancelling the bill opens the booking with its advance');
  perform close_order((o->>'id')::uuid,'customer changed mind','cash');
  perform pg_temp.ok((order_list('cancelled')#>>'{0,advance_left}')::bigint=0 and (select sum(amount) from ledger_entry)=0,'advance given back, books balance');
  perform pg_temp.fails(format('select close_order(%L,''again'',''cash'')',o->>'id'),'already','advance cannot be given back twice');
  e := save_order(jsonb_build_object('client_uuid',gen_random_uuid(),'kind','estimate','staff_id',(select s from k),'lines',jsonb_build_array(pg_temp.ln(5,100000))));
  perform pg_temp.ok((e->>'order_no') like 'EST/%/0001' and (select count(*) from booked_pieces())=0,'estimate saved, keeps nothing aside');
  -- old app version still works
  b2 := (select create_sale(jsonb_build_object('client_uuid',gen_random_uuid(),'counter_id',c,'staff_id',s,'lines',jsonb_build_array(pg_temp.ln(1,100000)),'payments',jsonb_build_array(pg_temp.pay('cash',100000)))) from k);
  perform pg_temp.ok(b2->>'bill_no' is not null,'old app version can still bill');
  -- day close: cash sales 2700+1000=3700, advance in 500, given back 700 => with 1000 opening = 4500
  perform pg_temp.be('b');
  d := day_status();
  perform pg_temp.ok(not d ? 'cash_sales' and (d->>'first_time')::boolean,'cashier does not see the expected cash before counting');
  perform pg_temp.fails('select close_day(''{"notes":{"500":8}}'')','Enter the cash','first close asks opening cash');
  perform pg_temp.fails('select close_day(''{"opening":100000,"notes":{"2000":1}}'')','Check the count','unknown note refused');
  perform pg_temp.fails('select close_day(''{"opening":100000,"taken":900000,"notes":{"500":8}}'')','more than the cash counted','cannot take out more than counted');
  d := close_day('{"opening":100000,"taken":300000,"notes":{"500":8,"100":4,"coins":50}}');
  perform pg_temp.ok((d->>'expected')::bigint=450000 and (d->>'counted')::bigint=445000 and (d->>'difference')::bigint=-5000 and (d->>'left_in')::bigint=145000,'day close: 50 short found');
  perform pg_temp.fails('select close_day(''{"notes":{"500":1}}'')','already closed','cashier cannot close twice');
  select count(*) into n from day_close; perform pg_temp.ok(n=0,'cashier cannot read the day-close history');
  -- a bill after closing goes into tomorrow's opening
  perform pg_temp.sale(jsonb_build_object('lines',jsonb_build_array(pg_temp.ln(1,100000)),'payments',jsonb_build_array(pg_temp.pay('cash',100000))));
end $t$;
reset role;
do $$ declare r record; begin select * into r from drawer_figures(main_branch(), (now() at time zone 'Asia/Kolkata')::date+1);
  if r.opening <> 245000 or r.cash_sales <> 0 then raise exception 'TEST FAILED: opening %', r; end if; raise notice 'ok  bill after closing carries into tomorrow (2450)'; end $$;
do $$ begin if has_function_privilege('anon','create_sale_v2(jsonb)','execute') or has_function_privilege('authenticated','post_order_advance(uuid,bigint,text)','execute') then raise exception 'TEST FAILED: rights'; end if; raise notice 'ok  internal functions are locked'; end $$;
rollback;
