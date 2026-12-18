-- Stock limits per item: minimum (reorder level, already there) and maximum stock.
alter table public.product_variant add column max_stock integer check (max_stock is null or max_stock >= 0);

-- save_product: store both limits; editing a product without sending them keeps what was there
do $$ declare d text; begin
  select pg_get_functiondef('public.save_product(jsonb)'::regprocedure) into d;
  d := replace(d, 'insert into product_variant (product_id, size, colour_id, sku, barcode, mrp_paise, price_paise, reorder_level)',
                  'insert into product_variant (product_id, size, colour_id, sku, barcode, mrp_paise, price_paise, reorder_level, max_stock)');
  d := replace(d, 'nullif(v->>''price_paise'','''')::bigint, coalesce((v->>''reorder_level'')::int, 0))',
                  'nullif(v->>''price_paise'','''')::bigint, coalesce((v->>''reorder_level'')::int, 0), nullif(v->>''max_stock'','''')::int)');
  d := replace(d, 'reorder_level = coalesce((v->>''reorder_level'')::int, 0),',
                  'reorder_level = coalesce((v->>''reorder_level'')::int, reorder_level),
             max_stock = case when v ? ''max_stock'' then nullif(v->>''max_stock'','''')::int else max_stock end,');
  if position('max_stock = case' in d) = 0 or position(', max_stock)' in d) = 0 then raise exception 'Could not patch save_product'; end if;
  execute d;
end $$;
-- a limit check the client can rely on: max not below min
create or replace function public.variant_limits_ok() returns trigger language plpgsql as $$
begin
  if new.max_stock is not null and new.max_stock < new.reorder_level then
    raise exception 'Max stock (%) cannot be below the reorder level (%) for %', new.max_stock, new.reorder_level, new.sku;
  end if;
  return new;
end $$;
create trigger t_variant_limits before insert or update of max_stock, reorder_level on public.product_variant
  for each row execute function public.variant_limits_ok();

-- catalogue shows the max limit (added at the end)
do $$ declare d text := pg_get_viewdef('public.catalogue'::regclass, true); begin
  if position('max_stock' in d) = 0 then
    d := replace(d, 'AS stock_qty
   FROM product_variant v', 'AS stock_qty,
    v.max_stock
   FROM product_variant v');
    if position('v.max_stock' in d) = 0 then raise exception 'Could not patch catalogue'; end if;
    execute 'create or replace view public.catalogue with (security_invoker = true) as ' || d;
  end if;
end $$;

-- smart reorder never suggests buying above the max stock
do $$ declare d text; begin
  select pg_get_functiondef('public.reorder_forecast(integer, integer)'::regprocedure) into d;
  d := replace(d, 'greatest(ceil(c.rate * c.season * (p_cover + p_lead)) - c.stock - c.on_order, greatest(c.reorder_level - c.stock - c.on_order, 0))::int suggest,',
    'greatest(least(greatest(ceil(c.rate * c.season * (p_cover + p_lead)) - c.stock - c.on_order, greatest(c.reorder_level - c.stock - c.on_order, 0)),
              coalesce((select pv.max_stock from product_variant pv where pv.id = c.variant_id) - c.stock - c.on_order, 1000000)), 0)::int suggest,');
  if position('pv.max_stock' in d) = 0 then raise exception 'Could not patch reorder_forecast'; end if;
  execute d;
end $$;
