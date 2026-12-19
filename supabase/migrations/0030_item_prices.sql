-- Owner changes MRP / selling price / cost of any items at any time (one item or many at once).
-- Each value is per item (size + colour); null in the input = keep as it is. Cashiers cannot call this.
-- Every change is in the activity log (who, when, old -> new) through the existing audit triggers.
create or replace function public.set_item_prices(p_items jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare it jsonb; v_id uuid; v_mrp bigint; v_price bigint; v_cost bigint; cur_mrp bigint; cur_price bigint; n int := 0; v_sku text;
begin
  if not public.is_owner() then raise exception 'Only the owner can change prices'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 5000 then raise exception 'Bad list'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    v_id := (it->>'variant_id')::uuid;
    v_mrp := nullif(it->>'mrp', '')::bigint; v_price := nullif(it->>'price', '')::bigint; v_cost := nullif(it->>'cost', '')::bigint;
    select coalesce(v.mrp_paise, p.mrp_paise), coalesce(v.price_paise, p.price_paise), v.sku into cur_mrp, cur_price, v_sku
      from product_variant v join product p on p.id = v.product_id where v.id = v_id;
    if not found then raise exception 'Item not found'; end if;
    if coalesce(v_mrp, 0) < 0 or coalesce(v_price, 0) < 0 or coalesce(v_cost, 0) < 0 then raise exception 'SKU %: price cannot be below 0', v_sku; end if;
    if coalesce(v_price, cur_price) > coalesce(v_mrp, cur_mrp) then raise exception 'SKU %: selling price is more than MRP', v_sku; end if;
    if v_mrp is not null or v_price is not null then
      update product_variant set mrp_paise = coalesce(v_mrp, cur_mrp), price_paise = coalesce(v_price, cur_price) where id = v_id;
    end if;
    if v_cost is not null then
      insert into variant_cost (variant_id, cost_paise) values (v_id, v_cost)
      on conflict (variant_id) do update set cost_paise = excluded.cost_paise;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.set_item_prices(jsonb) from public, anon;
grant execute on function public.set_item_prices(jsonb) to authenticated;
