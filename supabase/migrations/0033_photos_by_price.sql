-- Designs: photos for some items of a product only (e.g. the Open Tops sold at ₹155, or one of several designs at ₹335).
-- variant_ids = the items (sizes) this design is available in; null = photo for the whole colour / product, as before.
-- Linked to the items, not to the price number, so a photo stays right when the owner changes a price.
-- design = its number, unique in the product; it is printed on the order so the shop packs the right one.
alter table public.product_photo add column if not exists variant_ids uuid[], add column if not exists design integer;
alter table public.product_photo add constraint product_photo_design_ck check ((variant_ids is null) = (design is null) and (design is null or design > 0));
alter table public.online_order_line add column if not exists design integer;

do $$
declare d text; n text;
begin
  -- website catalogue
  d := pg_get_functiondef('public.shop_catalogue()'::regprocedure);
  n := replace(d, 'ph.colour_id is null and ph.kind = ''photo'')', 'ph.colour_id is null and ph.kind = ''photo'' and ph.variant_ids is null)');
  if n = d then raise exception 'shop_catalogue patch 1 not found'; end if;
  d := n;
  n := replace(d, 'ph.colour_id is not null and ph.kind = ''photo''), ''[]''),',
    'ph.colour_id is not null and ph.kind = ''photo'' and ph.variant_ids is null), ''[]''), ''item_photos'', coalesce((select jsonb_agg(jsonb_build_object(''path'', ph.path, ''ids'', ph.variant_ids, ''design'', ph.design) order by ph.design, ph.sort_order, ph.created_at) from product_photo ph where ph.product_id = pr.id and ph.colour_id is not distinct from v.colour_id and ph.kind = ''photo'' and ph.variant_ids is not null), ''[]''),');
  if n = d then raise exception 'shop_catalogue patch 2 not found'; end if;
  execute n;

  -- orders: keep the design, and count earlier lines of the same order when two designs share one item's stock
  d := pg_get_functiondef('public.place_order(jsonb)'::regprocedure);
  n := replace(d, 'o.sale_bill_id is null and o.id <> o_id), 0);', 'o.sale_bill_id is null), 0);');
  if n = d then raise exception 'place_order patch 1 not found'; end if;
  d := n;
  n := replace(d, 'insert into online_order_line (order_id, variant_id, description, qty, mrp, price)', 'v_design := case when it->>''design'' ~ ''^[0-9]{1,6}$'' then (select ph.design from product_photo ph where ph.design = (it->>''design'')::int and v.id = any(ph.variant_ids) limit 1) end;
    insert into online_order_line (order_id, variant_id, design, description, qty, mrp, price)');
  if n = d then raise exception 'place_order patch 2 not found'; end if;
  d := n;
  n := replace(d, 'values (o_id, v.id, trim(concat_ws('' '', v.name, nullif(concat_ws('' / '', nullif(v.size,''''), v.colour), ''''))),', 'values (o_id, v.id, v_design, trim(concat_ws('' '', v.name, nullif(concat_ws('' / '', nullif(v.size,''''), v.colour), ''''))) || coalesce('' · Design '' || v_design, ''''),');
  if n = d then raise exception 'place_order patch 3 not found'; end if;
  d := n;
  n := replace(d, 'v_key uuid;', 'v_key uuid; v_design integer;');
  if n = d then raise exception 'place_order patch 4 not found'; end if;
  execute n;
end $$;
