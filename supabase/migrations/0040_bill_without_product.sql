-- Owner's switch: bill an item that is not in the product list, by typing its name and price.
-- Each such item becomes a hidden product (is_quick, not active), so GST, offers, exchange and reports work as for any item.
-- It never shows in the product list or on the website, and its stock always stays 0.
insert into public.setting (key, value, owner_only) values ('bill_without_product', 'true', false) on conflict (key) do nothing;
alter table public.product add column if not exists is_quick boolean not null default false;
create index if not exists product_quick_idx on public.product (category_id, lower(name)) where is_quick;

create or replace function public.add_quick_items(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x jsonb; n bigint; m jsonb; v_out jsonb := '[]'; v_name text; v_price bigint; v_cat category; v_id uuid; v_pid uuid; v_br uuid;
begin
  if exists (select 1 from jsonb_array_elements(coalesce(p->'lines','[]')) l where l ? 'manual') then
    -- as with stock: a bill made without internet is already with the customer
    if (select value from setting where key = 'bill_without_product') = 'false'::jsonb and coalesce((p->>'stock_check')::boolean, false)
       and coalesce(nullif(p->>'billed_at','')::timestamptz, now()) >= now() - interval '2 minutes' then
      raise exception 'Billing without adding the product is switched off'; end if;
    for x, n in select l, o from jsonb_array_elements(p->'lines') with ordinality e(l, o) order by o loop
      if x ? 'manual' then
        m := x->'manual'; v_name := regexp_replace(trim(coalesce(m->>'name','')), '\s+', ' ', 'g'); v_price := (m->>'price')::bigint;
        if v_name = '' or length(v_name) > 60 then raise exception 'Type the item name'; end if;
        if v_price is null or v_price <= 0 or v_price > 100000000 then raise exception 'Type the price of %', v_name; end if;
        if coalesce((x->>'qty')::int, 0) <= 0 then raise exception 'Wrong quantity'; end if;
        select * into v_cat from category where id = nullif(m->>'category_id','')::uuid;
        if v_cat.id is null or v_cat.tax_rule_id is null then raise exception 'Choose the type of %', v_name; end if;
        v_id := null;
        select pv.id into v_id from product pr join product_variant pv on pv.product_id = pr.id
         where pr.is_quick and not pr.is_active and pr.category_id = v_cat.id and lower(pr.name) = lower(v_name) and pr.mrp_paise = v_price and pr.price_paise = v_price
         order by pr.created_at limit 1;
        if v_id is null then
          insert into product (category_id, name, mrp_paise, price_paise, is_active, web_visible, is_quick, created_by)
          values (v_cat.id, v_name, v_price, v_price, false, false, true, auth.uid()) returning id into v_pid;
          v_id := gen_random_uuid();
          insert into product_variant (id, product_id, size, sku, is_active) values (v_id, v_pid, '', 'QK-' || upper(left(replace(v_id::text, '-', ''), 10)), false);
        end if;
        x := (x - 'manual') || jsonb_build_object('variant_id', v_id);
      end if;
      v_out := v_out || jsonb_build_array(x);
    end loop;
    p := p || jsonb_build_object('lines', v_out);
  end if;
  -- the sale (or exchange) moves their stock; this keeps it at 0
  select branch_id into v_br from counter where id = (p->>'counter_id')::uuid and is_active;
  if v_br is not null then
    insert into stock_ledger (variant_id, branch_id, qty, kind, ref_type, note)
    select pv.id, v_br, sum((l->>'qty')::int), 'ADJUST', 'quick_item', 'Billed without adding the product'
      from jsonb_array_elements(coalesce(p->'lines','[]')) l join product_variant pv on pv.id = (l->>'variant_id')::uuid join product pr on pr.id = pv.product_id
     where pr.is_quick group by pv.id having sum((l->>'qty')::int) <> 0;
  end if;
  return p;
end $$;
revoke execute on function public.add_quick_items(jsonb) from public, anon, authenticated;

do $$ declare d text; a text; begin
  select pg_get_functiondef('public.create_sale_v2(jsonb)'::regprocedure) into d;
  a := '  -- bill numbers of returned items, written one way';
  if position(a in d) = 0 then raise exception 'Could not patch create_sale_v2'; end if;
  if position('add_quick_items' in d) = 0 then execute replace(d, a, '  p := public.add_quick_items(p);' || chr(10) || a); end if;

  select pg_get_functiondef('public.before_bill_void()'::regprocedure) into d;
  a := '    update sale_order set status = ''open''';
  if position(a in d) = 0 then raise exception 'Could not patch before_bill_void'; end if;
  if position('quick_item' in d) = 0 then execute replace(d, a,
    '    insert into stock_ledger (variant_id, branch_id, qty, kind, ref_type, note)
      select l.variant_id, new.branch_id, -sum(l.qty), ''ADJUST'', ''quick_item'', ''Billed without adding the product: bill cancelled''
        from sale_line l join product_variant pv on pv.id = l.variant_id join product pr on pr.id = pv.product_id
       where l.bill_id = new.id and pr.is_quick group by l.variant_id having sum(l.qty) <> 0;' || chr(10) || a); end if;
end $$;
