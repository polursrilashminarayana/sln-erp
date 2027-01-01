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
  'hsn_code','5007','mrp_paise',120000,'price_paise',100000,'variants',jsonb_build_array(jsonb_build_object('sku','T1','size','Free','opening_qty',2,'cost_paise',60000))));
create temp table k as select (select variant_id from catalogue where sku='T1') v, (select id from counter where code='A' limit 1) c, (select id from staff where name='Test staff') s;
grant select on k to authenticated;
create function pg_temp.sale(x jsonb) returns jsonb language sql as $$ select create_sale_v2(jsonb_build_object('client_uuid',gen_random_uuid(),'counter_id',c,'staff_id',s,'billed_at',now()) || x) from k $$;
create function pg_temp.ln(q int, u bigint, b text default null) returns jsonb language sql as $$ select jsonb_strip_nulls(jsonb_build_object('variant_id',v,'qty',q,'unit_price',u,'return_of_bill',b)) from k $$;
create function pg_temp.pay(m text, a bigint, r text default null) returns jsonb language sql as $$ select jsonb_strip_nulls(jsonb_build_object('mode',m,'amount',a,'ref',r)) $$;
set local role authenticated;
create function pg_temp.sell(q int, x jsonb default '{"stock_check":true}') returns jsonb language sql as $$
  select pg_temp.sale(jsonb_build_object('lines',jsonb_build_array(pg_temp.ln(q,100000)),'payments',jsonb_build_array(pg_temp.pay('cash',q*100000))) || x) $$;
create function pg_temp.stk() returns int language sql as $$ select stock_qty from catalogue where sku='T1' $$;
do $t$
declare n int;
begin
  perform pg_temp.be('b');
  perform pg_temp.sell(3);
  perform pg_temp.ok(pg_temp.stk() = -1, 'ON: billed with no stock, stock is -1');
  update setting set value='false' where key='bill_without_stock'; get diagnostics n = row_count;
  perform pg_temp.ok(n = 0, 'cashier cannot change the switch');
  perform pg_temp.be('a');
  update setting set value='false' where key='bill_without_stock'; get diagnostics n = row_count;
  perform pg_temp.ok(n = 1, 'owner can switch it off');
  perform pg_temp.be('b');
  perform pg_temp.fails('select pg_temp.sell(1)', 'Not enough stock: T1 (0 left)', 'OFF: refused, and the item is named');
  perform pg_temp.ok(pg_temp.stk() = -1, 'a refused bill leaves stock alone');
  perform pg_temp.sell(1, '{}');
  perform pg_temp.ok(pg_temp.stk() = -2, 'OFF: a bill made without internet is still accepted');
  perform pg_temp.be('a');
  update setting set value='true' where key='bill_without_stock';
  perform pg_temp.be('b');
  perform pg_temp.sell(1);
  perform pg_temp.ok(pg_temp.stk() = -3, 'ON again: billed');
end $t$;
rollback;
