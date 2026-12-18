-- SLN ERP · Phase 2 · save_product(): one call saves a product, its variants, costs and opening stock.
create or replace function public.save_product(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  pid uuid := nullif(p->>'id','')::uuid;
  bid uuid;
  br  uuid;
  v   jsonb;
  vid uuid;
  dup text;
  other text;
  qty integer;
  cost bigint;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if coalesce(trim(p->>'name'),'') = '' then raise exception 'Product name is required'; end if;
  if nullif(p->>'category_id','') is null then raise exception 'Category is required'; end if;
  if (p->>'price_paise')::bigint > (p->>'mrp_paise')::bigint then raise exception 'Selling price cannot be more than MRP'; end if;

  -- SKUs repeated inside this product?
  select s into dup from (select upper(trim(x->>'sku')) s from jsonb_array_elements(coalesce(p->'variants','[]')) x) q
   group by s having count(*) > 1 limit 1;
  if dup is not null then raise exception 'SKU % is entered twice in this product', dup; end if;

  -- SKUs already used by another product?
  select x->>'sku', coalesce(b.name || ' ', '') || pr.name into dup, other
    from jsonb_array_elements(coalesce(p->'variants','[]')) x
    join product_variant pv on upper(pv.sku) = upper(trim(x->>'sku'))
    join product pr on pr.id = pv.product_id
    left join brand b on b.id = pr.brand_id
   where pv.id is distinct from nullif(x->>'id','')::uuid
   limit 1;
  if dup is not null then raise exception 'SKU % is already used for %', dup, other; end if;

  -- brand by name (create if new)
  if coalesce(trim(p->>'brand_name'),'') <> '' then
    select id into bid from brand where lower(name) = lower(trim(p->>'brand_name'));
    if bid is null then insert into brand (name) values (trim(p->>'brand_name')) returning id into bid; end if;
  end if;

  if pid is null then
    insert into product (brand_id, category_id, name, description, size_set_id, mrp_paise, price_paise, tax_rule_id, hsn_code)
    values (bid, (p->>'category_id')::uuid, trim(p->>'name'), nullif(p->>'description',''),
            nullif(p->>'size_set_id','')::uuid, (p->>'mrp_paise')::bigint, (p->>'price_paise')::bigint,
            nullif(p->>'tax_rule_id','')::uuid, nullif(p->>'hsn_code',''))
    returning id into pid;
  else
    update product set brand_id = bid, category_id = (p->>'category_id')::uuid, name = trim(p->>'name'),
           description = nullif(p->>'description',''), size_set_id = nullif(p->>'size_set_id','')::uuid,
           mrp_paise = (p->>'mrp_paise')::bigint, price_paise = (p->>'price_paise')::bigint,
           tax_rule_id = nullif(p->>'tax_rule_id','')::uuid, hsn_code = nullif(p->>'hsn_code',''),
           is_active = coalesce((p->>'is_active')::boolean, true)
     where id = pid;
    if not found then raise exception 'Product not found'; end if;
  end if;

  select id into br from branch where is_active order by created_at limit 1;

  for v in select * from jsonb_array_elements(coalesce(p->'variants','[]')) loop
    vid := nullif(v->>'id','')::uuid;
    if vid is null then
      insert into product_variant (product_id, size, colour_id, sku, barcode, mrp_paise, price_paise, reorder_level)
      values (pid, coalesce(v->>'size',''), nullif(v->>'colour_id','')::uuid, upper(trim(v->>'sku')),
              nullif(upper(trim(v->>'barcode')),''), nullif(v->>'mrp_paise','')::bigint,
              nullif(v->>'price_paise','')::bigint, coalesce((v->>'reorder_level')::int, 0))
      returning id into vid;
      qty := coalesce((v->>'opening_qty')::int, 0);
      if qty <> 0 then
        insert into stock_ledger (variant_id, branch_id, qty, kind, note) values (vid, br, qty, 'OPENING', 'Opening stock');
      end if;
    else
      update product_variant set sku = upper(trim(v->>'sku')), barcode = nullif(upper(trim(v->>'barcode')),''),
             mrp_paise = nullif(v->>'mrp_paise','')::bigint, price_paise = nullif(v->>'price_paise','')::bigint,
             reorder_level = coalesce((v->>'reorder_level')::int, 0),
             is_active = coalesce((v->>'is_active')::boolean, true)
       where id = vid and product_id = pid;
    end if;
    cost := coalesce(nullif(v->>'cost_paise','')::bigint, nullif(p->>'cost_paise','')::bigint);
    if cost is not null then
      insert into variant_cost (variant_id, cost_paise) values (vid, cost)
      on conflict (variant_id) do update set cost_paise = excluded.cost_paise;
    end if;
  end loop;

  return pid;
end $$;

revoke execute on function public.save_product(jsonb) from public, anon;
grant execute on function public.save_product(jsonb) to authenticated;
