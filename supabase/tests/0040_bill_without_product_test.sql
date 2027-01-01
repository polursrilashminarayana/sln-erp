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
create function pg_temp.q(n int, pr bigint, nm text default 'Hand bag', x jsonb default '{}') returns jsonb language sql as $$
  select pg_temp.sale(jsonb_build_object('stock_check',true,'lines',jsonb_build_array(jsonb_build_object('variant_id',gen_random_uuid(),'qty',n,'unit_price',pr,
    'manual',jsonb_build_object('name',nm,'price',pr,'category_id',(select id from category where name='Shirts' limit 1)))),'payments',jsonb_build_array(pg_temp.pay('cash',n*pr))) || x) $$;
do $t$
declare b jsonb; r jsonb; v uuid; n int;
begin
  perform pg_temp.be('a');
  update setting set value='false' where key='bill_without_stock';
  perform pg_temp.be('b');
  b := pg_temp.q(2, 35000);
  perform pg_temp.ok((select net_total=70000 and cgst_total+sgst_total>0 from sale_bill where id=(b->>'id')::uuid), 'item not in the list billed, with GST, also when bill-without-stock is OFF');
  select variant_id into v from sale_line where bill_id=(b->>'id')::uuid;
  perform pg_temp.ok((select description='Hand bag' from sale_line where bill_id=(b->>'id')::uuid), 'typed name is on the bill');
  perform pg_temp.ok((select not is_active and stock_qty=0 from catalogue where variant_id=v), 'hidden from the list, stock 0');
  r := pg_temp.q(1, 35000, 'hand  BAG');
  perform pg_temp.ok((select variant_id=v from sale_line where bill_id=(r->>'id')::uuid), 'same name and price uses the same hidden item');
  r := pg_temp.q(1, 300000, 'Big coat');
  perform pg_temp.ok((select gst_rate=18 from sale_line where bill_id=(r->>'id')::uuid), 'costly garment gets 18%');
  perform pg_temp.fails('select pg_temp.q(1,35000,''  '')','item name','name needed');
  perform pg_temp.fails('select pg_temp.q(1,0)','price of','price needed');
  perform pg_temp.fails('select pg_temp.q(-1,35000)','Wrong quantity','cannot return a typed item');
  r := pg_temp.sale(jsonb_build_object('lines',jsonb_build_array(jsonb_build_object('variant_id',v,'qty',-1,'unit_price',35000,'return_of_bill',b->>'bill_no'))));
  perform pg_temp.ok((r->>'credit_note_no') is not null and (select stock_qty=0 from catalogue where variant_id=v), 'exchange works, stock still 0');
  perform pg_temp.be('a');
  perform void_sale((r->>'id')::uuid,'test'); perform void_sale((b->>'id')::uuid,'test');
  perform pg_temp.ok((select stock_qty=0 from catalogue where variant_id=v), 'cancelling leaves stock 0');
  update setting set value='false' where key='bill_without_product';
  perform pg_temp.be('b');
  perform pg_temp.fails('select pg_temp.q(1,35000)','switched off','OFF: refused');
  perform pg_temp.q(1,35000,'Hand bag','{"stock_check":null}');
  perform pg_temp.fails('select add_quick_items(''{}'')','permission denied','internal function is locked');
end $t$;
rollback;
