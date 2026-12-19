-- One shop-wide low-stock limit (reorder level), default 5: new items get it automatically,
-- and the owner can change it any time and apply it to all or selected items.
insert into public.setting (key, value, owner_only)
values ('stock_limit', '{"min": 5}'::jsonb, false)
on conflict (key) do nothing;

create or replace function public.variant_default_limit() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.reorder_level, 0) = 0 then
    new.reorder_level := coalesce((select (value->>'min')::int from setting where key = 'stock_limit'), 0);
    if new.max_stock is not null and new.max_stock < new.reorder_level then new.reorder_level := new.max_stock; end if;
  end if;
  return new;
end $$;
drop trigger if exists t_variant_default_limit on public.product_variant;
create trigger t_variant_default_limit before insert on public.product_variant
  for each row execute function public.variant_default_limit();

-- owner: save the limit, and put it on all items (p_variants null) or the given items
create or replace function public.set_stock_limit(p_min integer, p_variants uuid[] default null) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if p_min is null or p_min < 0 then raise exception 'Give a limit of 0 or more'; end if;
  if p_variants is null then
    update setting set value = jsonb_build_object('min', p_min) where key = 'stock_limit';
  end if;
  update product_variant set reorder_level = least(p_min, coalesce(max_stock, p_min))
   where is_active and (p_variants is null or id = any(p_variants));
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.set_stock_limit(integer, uuid[]) from public, anon;
grant execute on function public.set_stock_limit(integer, uuid[]) to authenticated;

-- today: every item gets 5
update public.product_variant set reorder_level = least(5, coalesce(max_stock, 5)) where is_active;
