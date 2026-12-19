-- Delete items and reuse their SKUs.
-- An item never used anywhere is removed completely. An item with history (opening stock, bills, purchases…)
-- is kept for old bills and reports, but hidden, its stock taken to 0 and its SKU renamed (01 → 01-DEL-3F2A9C),
-- so the same SKU can be given to a new item.

-- a deleted (hidden) item must not block a new item with the same size + colour in the same product
drop index if exists public.variant_combo_uq;
create unique index variant_combo_uq on public.product_variant
  (product_id, size, coalesce(colour_id, '00000000-0000-0000-0000-000000000000'::uuid)) where is_active;

create or replace function public.delete_items(p_variants uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v record; b record;
  n_gone int := 0; n_hidden int := 0;
  prods uuid[];
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  select array_agg(distinct product_id) into prods from product_variant where id = any(p_variants);

  for v in select id, sku from product_variant where id = any(p_variants) loop
    begin
      delete from product_variant where id = v.id;          -- fails if the item has any history
      n_gone := n_gone + 1;
    exception when foreign_key_violation then
      for b in select branch_id, sum(qty)::int q from stock_ledger where variant_id = v.id group by branch_id having sum(qty) <> 0 loop
        insert into stock_ledger (variant_id, branch_id, qty, kind, note) values (v.id, b.branch_id, -b.q, 'ADJUST', 'Item deleted');
      end loop;
      update product_variant
         set is_active = false, barcode = null,
             sku = left(v.sku, 20) || '-DEL-' || upper(left(replace(v.id::text, '-', ''), 6))
       where id = v.id;
      n_hidden := n_hidden + 1;
    end;
  end loop;

  -- products with nothing left: remove; with only deleted items: hide
  delete from product p where p.id = any(coalesce(prods, '{}')) and not exists (select 1 from product_variant x where x.product_id = p.id);
  update product p set is_active = false
   where p.id = any(coalesce(prods, '{}')) and not exists (select 1 from product_variant x where x.product_id = p.id and x.is_active);

  return jsonb_build_object('removed', n_gone, 'hidden', n_hidden);
end $$;

revoke execute on function public.delete_items(uuid[]) from public, anon;
grant execute on function public.delete_items(uuid[]) to authenticated;
