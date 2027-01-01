-- Owner's switch: bill items that have no stock. ON = as before (stock goes below 0 until it is added). OFF = such bills are refused.
insert into public.setting (key, value, owner_only) values ('bill_without_stock', 'true', false) on conflict (key) do nothing;

create or replace function public.check_bill_stock(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_short text;
begin
  if coalesce((select value from setting where key = 'bill_without_stock'), 'true'::jsonb) <> 'false'::jsonb then return; end if;
  -- a bill made without internet is already with the customer: never refuse it afterwards
  if coalesce((p->>'stock_check')::boolean, false) is not true
     or coalesce(nullif(p->>'billed_at','')::timestamptz, now()) < now() - interval '2 minutes' then return; end if;
  -- two counters selling the last piece: the second one waits here
  perform 1 from product_variant where id in (select (x->>'variant_id')::uuid from jsonb_array_elements(p->'lines') x) order by id for update;
  select string_agg(c.sku || ' (' || greatest(c.stock_qty, 0) || ' left)', ', ' order by c.sku) into v_short
    from (select (x->>'variant_id')::uuid v, sum((x->>'qty')::int) q from jsonb_array_elements(p->'lines') x group by 1) n
    join catalogue c on c.variant_id = n.v
   where n.q > 0 and n.q > c.stock_qty;
  if v_short is not null then raise exception 'Not enough stock: %', v_short; end if;
end $$;
revoke execute on function public.check_bill_stock(jsonb) from public, anon, authenticated;

do $$ declare d text; a text := '  perform set_config(''sln.price_ok'', case when v_ok then'; begin
  select pg_get_functiondef('public.create_sale_v2(jsonb)'::regprocedure) into d;
  if position(a in d) = 0 then raise exception 'Could not patch create_sale_v2'; end if;
  if position('check_bill_stock' in d) = 0 then execute replace(d, a, '  perform public.check_bill_stock(p);' || chr(10) || a); end if;
end $$;
