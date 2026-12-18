-- SLN ERP · Phase 11 · Smart helpers
-- reorder_forecast: how many pieces of each item to buy, from recent sales speed, last year's season and stock on hand / on order.
-- watch_list: bills, prices and stock moves that need a second look (big discounts, below-cost sales, cancellations, odd hours…).
-- AI writing and "ask your shop" run in the owner's browser with the owner's own free Gemini key (setting 'ai', owner only).

insert into public.setting (key, value, owner_only) values ('ai', '{"gemini_key": "", "model": "gemini-2.5-flash"}'::jsonb, true)
on conflict (key) do nothing;

create or replace function public.reorder_forecast(p_cover integer default 30, p_lead integer default 7) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare d date := (now() at time zone 'Asia/Kolkata')::date; out jsonb;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  with sold as (
    select sl.variant_id,
           -sum(sl.qty) filter (where sl.at >= now() - interval '30 days') s30,
           -sum(sl.qty) filter (where sl.at >= now() - interval '90 days') s90,
           -- the same weeks last year, for festival seasons
           -sum(sl.qty) filter (where sl.at >= now() - interval '1 year' and sl.at < now() - interval '1 year' + make_interval(days => p_cover + p_lead)) ly_next,
           -sum(sl.qty) filter (where sl.at >= now() - interval '1 year' - interval '30 days' and sl.at < now() - interval '1 year') ly_prev
      from stock_ledger sl where sl.kind in ('SALE','EXCHANGE_IN','ONLINE_SALE') and sl.at >= now() - interval '1 year' - interval '30 days'
     group by sl.variant_id),
  on_order as (select pl.variant_id, sum(pl.qty - pl.received_qty) q from po_line pl join purchase_order po on po.id = pl.po_id
                where po.status in ('open','partial') group by pl.variant_id),
  base as (
    select sv.variant_id, sv.sku, sv.product_name, sv.brand, sv.size, sv.colour, sv.category, greatest(sv.stock_qty, 0) stock, sv.reorder_level,
           coalesce(s.s30, 0) s30, coalesce(s.s90, 0) s90, coalesce(s.ly_next, 0) ly_next, coalesce(s.ly_prev, 0) ly_prev,
           coalesce(o.q, 0) on_order, sv.last_supplier_id, coalesce(sv.last_cost, sv.cost_paise, 0) cost,
           -- daily speed: recent month counts double
           (2 * coalesce(s.s30, 0) / 30.0 + coalesce(s.s90, 0) / 90.0) / 3.0 rate
      from stock_value sv left join sold s on s.variant_id = sv.variant_id left join on_order o on o.variant_id = sv.variant_id
     where sv.is_active),
  calc as (
    select b.*,
           -- season factor: last year's coming weeks vs the month before them (only when last year had real sales), kept between 0.5 and 3
           case when b.ly_prev >= 3 and b.ly_next > 0 then least(3, greatest(0.5, (b.ly_next::numeric / (p_cover + p_lead)) / (b.ly_prev / 30.0))) else 1 end season
      from base b)
  select coalesce(jsonb_agg(x order by x.urgency, x.suggest desc), '[]') into out from (
    select c.variant_id, c.sku, c.product_name, c.brand, c.size, c.colour, c.category, c.stock, c.on_order, c.s30, c.s90,
           round(c.rate * c.season, 2) per_day, round(c.season, 2) season,
           ceil(c.rate * c.season * (p_cover + p_lead)) need,
           greatest(ceil(c.rate * c.season * (p_cover + p_lead)) - c.stock - c.on_order, greatest(c.reorder_level - c.stock - c.on_order, 0))::int suggest,
           case when c.rate > 0 then floor(c.stock / (c.rate * c.season)) end days_left,
           case when c.stock <= 0 then 1 when c.rate > 0 and c.stock / (c.rate * c.season) < p_lead then 2 else 3 end urgency,
           c.last_supplier_id supplier_id, sp.name supplier, c.cost
      from calc c left join supplier sp on sp.id = c.last_supplier_id
     where greatest(ceil(c.rate * c.season * (p_cover + p_lead)) - c.stock - c.on_order, c.reorder_level - c.stock - c.on_order) > 0
       and (c.s90 > 0 or c.reorder_level > 0)
  ) x;
  return out;
end $$;

create or replace function public.watch_list(p_from date, p_to date) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare out jsonb; max_pct numeric := coalesce((select (value #>> '{}')::numeric from setting where key = 'cashier_max_discount_pct'), 10);
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  with items as (
    -- big discount on a bill
    select 'big_discount' kind, 2 sev, b.billed_at at_, s.name who, b.bill_no doc, b.net_total amount,
           round(100.0 * (b.mrp_total - b.net_total) / nullif(b.mrp_total, 0), 1)::text || '% off MRP' detail
      from sale_bill b left join staff s on s.id = b.staff_id
     where b.status = 'final' and b.bill_date between p_from and p_to and b.mrp_total > 0 and b.net_total > 0
       and 100.0 * (b.mrp_total - b.net_total) / b.mrp_total > greatest(max_pct * 2, 25)
    union all
    -- sold below cost
    select 'below_cost', 3, b.billed_at, s.name, b.bill_no, l.line_total,
           l.description || ': sold ' || round(l.taxable::numeric / l.qty / 100, 2) || ' before GST, cost ' || round(vc.cost_paise::numeric / 100, 2)
      from sale_line l join sale_bill b on b.id = l.bill_id left join staff s on s.id = b.staff_id join variant_cost vc on vc.variant_id = l.variant_id
     where b.status = 'final' and b.bill_date between p_from and p_to and l.qty > 0 and vc.cost_paise > 0 and l.taxable < l.qty * vc.cost_paise
    union all
    -- cancelled bills
    select 'cancelled', case when b.voided_at - b.billed_at > interval '1 hour' then 3 else 2 end, b.voided_at, u.full_name, b.bill_no, b.net_total,
           coalesce(b.void_reason, '') || ' · cancelled ' || case when b.voided_at - b.billed_at > interval '1 hour'
             then round(extract(epoch from b.voided_at - b.billed_at) / 3600)::text || ' h after billing' else 'soon after billing' end
      from sale_bill b left join app_user u on u.id = b.voided_by
     where b.status = 'void' and b.bill_date between p_from and p_to
    union all
    -- bills outside shop hours (shop is open 7 am to 10 pm)
    select 'odd_hours', 2, b.billed_at, s.name, b.bill_no, b.net_total, 'billed at ' || to_char(b.billed_at at time zone 'Asia/Kolkata', 'HH24:MI')
      from sale_bill b left join staff s on s.id = b.staff_id
     where b.status = 'final' and b.bill_date between p_from and p_to
       and (extract(hour from b.billed_at at time zone 'Asia/Kolkata') < 7 or extract(hour from b.billed_at at time zone 'Asia/Kolkata') >= 22)
    union all
    -- return without the original bill number
    select 'return_no_bill', 2, b.billed_at, s.name, b.bill_no, -l.line_total, l.description || ' returned without the original bill number'
      from sale_line l join sale_bill b on b.id = l.bill_id left join staff s on s.id = b.staff_id
     where b.status = 'final' and b.bill_date between p_from and p_to and l.qty < 0 and coalesce(l.return_of_bill, '') = ''
    union all
    -- stock taken out by hand
    select 'stock_out', case when sl.qty <= -5 then 3 else 1 end, sl.at, u.full_name, c.sku, (sl.qty * coalesce(vc.cost_paise, 0))::bigint,
           c.product_name || ' ' || coalesce(c.size, '') || ': ' || sl.qty || ' pcs · ' || coalesce(sl.note, '')
      from stock_ledger sl join catalogue c on c.variant_id = sl.variant_id left join app_user u on u.id = sl.user_id left join variant_cost vc on vc.variant_id = sl.variant_id
     where sl.kind = 'ADJUST' and sl.qty < 0 and (sl.at at time zone 'Asia/Kolkata')::date between p_from and p_to
    union all
    -- price cut on an item
    select 'price_cut', 1, a.at, u.full_name, coalesce(a.new_data->>'sku', a.new_data->>'name'), (a.new_data->>'price_paise')::bigint,
           'price ' || round((a.old_data->>'price_paise')::numeric / 100) || ' → ' || round((a.new_data->>'price_paise')::numeric / 100)
      from audit_log a left join app_user u on u.id = a.user_id
     where a.table_name in ('product','product_variant') and a.action = 'UPDATE' and (a.at at time zone 'Asia/Kolkata')::date between p_from and p_to
       and (a.new_data->>'price_paise')::bigint < (a.old_data->>'price_paise')::bigint
    union all
    -- dress taken on staff credit
    select 'staff_credit', 1, b.billed_at, s.name, b.bill_no, p.amount, 'on staff credit'
      from sale_payment p join sale_bill b on b.id = p.bill_id left join staff s on s.id = p.staff_id
     where p.mode = 'staff_credit' and b.status = 'final' and b.bill_date between p_from and p_to
  )
  select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'sev', sev, 'at', at_, 'who', who, 'doc', doc, 'amount', amount, 'detail', detail)
                  order by sev desc, at_ desc), '[]') into out from items;
  return out;
end $$;

revoke execute on function public.reorder_forecast(integer, integer) from public, anon;
grant execute on function public.reorder_forecast(integer, integer) to authenticated;
revoke execute on function public.watch_list(date, date) from public, anon;
grant execute on function public.watch_list(date, date) to authenticated;
