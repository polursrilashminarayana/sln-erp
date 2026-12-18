-- SLN ERP · Phase 8 · Owner dashboard and reports
-- dashboard(day): one call for the owner's home screen.
-- report(name, from, to): every ready-made report; the screen knows the columns, this returns the rows.
-- Profit uses today's average cost of each item (the same cost the books use).

create or replace function public.dashboard(p_day date default null) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare d date := coalesce(p_day, (now() at time zone 'Asia/Kolkata')::date);
        m0 date := date_trunc('month', d)::date;
        pm0 date := (date_trunc('month', d) - interval '1 month')::date;
        pm_same date := least((date_trunc('month', d) - interval '1 month' + (d - date_trunc('month', d)::date) * interval '1 day')::date, m0 - 1);
        out jsonb;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  with b as (select * from sale_bill where status = 'final' and bill_date between least(pm0, d - 35) and d),
  day_tot as (select bill_date, sum(net_total) sales, count(*) filter (where net_total > 0) bills, sum(items_qty) items from b group by bill_date),
  lines as (select l.qty, l.taxable, l.variant_id, b.bill_date from sale_line l join b on b.id = l.bill_id),
  margin as (select lines.bill_date, sum(lines.taxable) taxable, sum(lines.qty * coalesce(vc.cost_paise, 0)) cost
               from lines left join variant_cost vc on vc.variant_id = lines.variant_id group by lines.bill_date)
  select jsonb_build_object(
    'day', d,
    'today', jsonb_build_object(
       'sales', coalesce((select sales from day_tot where bill_date = d), 0),
       'bills', coalesce((select bills from day_tot where bill_date = d), 0),
       'items', coalesce((select items from day_tot where bill_date = d), 0),
       'profit', coalesce((select taxable - cost from margin where bill_date = d), 0),
       'taxable', coalesce((select taxable from margin where bill_date = d), 0)),
    'yesterday', coalesce((select sales from day_tot where bill_date = d - 1), 0),
    'last_week', coalesce((select sales from day_tot where bill_date = d - 7), 0),
    'mtd', jsonb_build_object(
       'sales', coalesce((select sum(sales) from day_tot where bill_date between m0 and d), 0),
       'bills', coalesce((select sum(bills) from day_tot where bill_date between m0 and d), 0),
       'profit', coalesce((select sum(taxable - cost) from margin where bill_date between m0 and d), 0),
       'taxable', coalesce((select sum(taxable) from margin where bill_date between m0 and d), 0),
       'last_month_same', coalesce((select sum(sales) from day_tot where bill_date between pm0 and pm_same), 0)),
    'trend', (select coalesce(jsonb_agg(jsonb_build_object('day', g::date, 'sales', coalesce(t.sales, 0), 'bills', coalesce(t.bills, 0)) order by g), '[]')
                from generate_series(d - 29, d, interval '1 day') g left join day_tot t on t.bill_date = g::date),
    'hours', (select coalesce(jsonb_agg(jsonb_build_object('hour', h, 'sales', s) order by h), '[]') from (
                select extract(hour from billed_at at time zone 'Asia/Kolkata')::int h, sum(net_total) s from b where bill_date = d group by 1) x),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('mode', mode, 'amount', amt) order by amt desc), '[]') from (
                select p.mode, sum(p.amount) amt from sale_payment p join b on b.id = p.bill_id where b.bill_date = d and p.amount > 0 group by p.mode) x),
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('name', s.name, 'sales', x.sales, 'bills', x.bills) order by x.sales desc), '[]') from (
                select staff_id, sum(net_total) sales, count(*) filter (where net_total > 0) bills from b where bill_date = d group by staff_id) x
                join staff s on s.id = x.staff_id),
    'top_items', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'qty', q, 'sales', s) order by q desc), '[]') from (
                select c.product_name || coalesce(' · ' || c.brand, '') name, sum(l.qty) q, sum(l.line_total) s
                  from sale_line l join b on b.id = l.bill_id join catalogue c on c.variant_id = l.variant_id
                 where b.bill_date between d - 6 and d group by 1 having sum(l.qty) > 0 order by 2 desc limit 8) x),
    'cash_today', jsonb_build_object(
       'cash_sales', coalesce((select sum(p.amount) from sale_payment p join b on b.id = p.bill_id where b.bill_date = d and p.mode = 'cash'), 0),
       'cash_out', coalesce((select -sum(amount) from ledger_entry where entry_date = d and source_type in ('voucher','supplier_payment') and ledger_id = sys_ledger('cash') and amount < 0), 0),
       'cash_in_other', coalesce((select sum(amount) from ledger_entry where entry_date = d and source_type = 'voucher' and ledger_id = sys_ledger('cash') and amount > 0), 0)),
    'stock', (select jsonb_build_object('value', coalesce(sum(greatest(value_at_cost, 0)), 0), 'pieces', coalesce(sum(greatest(stock_qty, 0)), 0),
                'low', count(*) filter (where reorder_level > 0 and stock_qty <= reorder_level and is_active),
                'out', count(*) filter (where stock_qty <= 0 and is_active and exists (select 1 from stock_ledger sl where sl.variant_id = stock_value.variant_id and sl.kind = 'SALE' and sl.at > now() - interval '60 days')),
                'dead_value', coalesce(sum(value_at_cost) filter (where stock_qty > 0 and not exists (
                   select 1 from stock_ledger sl where sl.variant_id = stock_value.variant_id and sl.kind = 'SALE' and sl.at > now() - interval '90 days')
                   and coalesce(last_in_at, now() - interval '1 year') < now() - interval '90 days'), 0))
                from stock_value),
    'customer_dues', coalesce((select sum(due) from customer_due where due > 0), 0),
    'supplier_dues', coalesce((select sum(balance) from supplier_balance where balance > 0), 0),
    'expenses_mtd', coalesce((select sum(le.amount) from ledger_entry le join ledger l on l.id = le.ledger_id join ledger_group g on g.id = l.group_id
                               where le.entry_date between m0 and d and g.name in ('Indirect Expenses','Direct Expenses') and le.source_type = 'voucher'), 0),
    'new_customers_mtd', (select count(*) from (select customer_id from sale_bill where status = 'final' and customer_id is not null
                            group by customer_id having min(bill_date) between m0 and d) x),
    'points_out', coalesce((select sum(points) from points_ledger), 0),
    'rating_30', (select round(avg(rating)::numeric, 1) from feedback where created_at > now() - interval '30 days'),
    'ratings_30', (select count(*) from feedback where created_at > now() - interval '30 days'),
    'open_credit_notes', coalesce((select sum(balance) from credit_note where status = 'open'), 0),
    'present_today', (select count(*) from attendance where day = d and status in ('P','H')),
    'staff_count', (select count(*) from staff where is_active)
  ) into out;
  return out;
end $$;

create or replace function public.report(p_name text, p_from date, p_to date) returns jsonb
language plpgsql volatile security invoker set search_path = public as $$
declare r jsonb;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Choose a date range'; end if;

  create temp table if not exists _rb on commit drop as select * from sale_bill limit 0;
  truncate _rb;
  insert into _rb select * from sale_bill where status = 'final' and bill_date between p_from and p_to;
  create temp table if not exists _rl on commit drop as
    select l.*, b.bill_date, b.staff_id, b.counter_id, b.customer_id, b.bill_no from sale_line l join sale_bill b on b.id = l.bill_id limit 0;
  truncate _rl;
  insert into _rl select l.*, b.bill_date, b.staff_id, b.counter_id, b.customer_id, b.bill_no from sale_line l join _rb b on b.id = l.bill_id;

  case p_name
  -- ================= Sales =================
  when 'sales_day' then
    select jsonb_agg(x order by x.day) into r from (select bill_date as day, count(*) filter (where net_total > 0) bills, sum(items_qty) items,
      sum(net_total) sales, sum(taxable_total) taxable, sum(cgst_total + sgst_total) gst, sum(bill_discount) bill_discount,
      round(avg(net_total) filter (where net_total > 0)) avg_bill from _rb group by bill_date) x;
  when 'sales_month' then
    select jsonb_agg(x order by x.month) into r from (select to_char(bill_date, 'YYYY-MM') as month, count(*) filter (where net_total > 0) bills,
      sum(items_qty) items, sum(net_total) sales, sum(taxable_total) taxable, sum(cgst_total + sgst_total) gst,
      round(avg(net_total) filter (where net_total > 0)) avg_bill from _rb group by 1) x;
  when 'sales_hour' then
    select jsonb_agg(x order by x.hour) into r from (select lpad(extract(hour from billed_at at time zone 'Asia/Kolkata')::text, 2, '0') || ':00' as hour,
      count(*) filter (where net_total > 0) bills, sum(net_total) sales, round(avg(net_total) filter (where net_total > 0)) avg_bill from _rb group by 1) x;
  when 'sales_weekday' then
    select jsonb_agg(x order by x.n) into r from (select extract(isodow from bill_date)::int n, to_char(bill_date, 'Day') as weekday,
      count(distinct bill_date) days, count(*) filter (where net_total > 0) bills, sum(net_total) sales,
      round(sum(net_total)::numeric / nullif(count(distinct bill_date), 0)) per_day from _rb group by 1, 2) x;
  when 'sales_staff' then
    select jsonb_agg(x order by x.sales desc) into r from (select s.name as staff, count(*) filter (where b.net_total > 0) bills, sum(b.items_qty) items,
      sum(b.net_total) sales, round(avg(b.net_total) filter (where b.net_total > 0)) avg_bill,
      round(sum(b.items_qty) filter (where b.net_total > 0)::numeric / nullif(count(*) filter (where b.net_total > 0), 0), 1) items_per_bill,
      (select coalesce(-sum(l.qty), 0) from _rl l where l.staff_id = s.id and l.qty < 0) as returns,
      (select round(avg(f.rating), 1) from feedback f join _rb fb on fb.id = f.bill_id where fb.staff_id = s.id) as rating
      from _rb b join staff s on s.id = b.staff_id group by s.id, s.name) x;
  when 'sales_counter' then
    select jsonb_agg(x order by x.counter) into r from (select c.code || ' · ' || c.name as counter, count(*) filter (where b.net_total > 0) bills,
      sum(b.net_total) sales, round(avg(b.net_total) filter (where b.net_total > 0)) avg_bill from _rb b join counter c on c.id = b.counter_id group by 1) x;
  when 'sales_payment' then
    select jsonb_agg(x order by x.amount desc) into r from (select p.mode, count(*) payments, sum(p.amount) amount
      from sale_payment p join _rb b on b.id = p.bill_id group by p.mode) x;
  when 'sales_category' then
    select jsonb_agg(x order by x.sales desc) into r from (select coalesce(pc.name || ' › ', '') || c.category as category, sum(l.qty) qty,
      sum(l.line_total) sales, sum(l.taxable) taxable, sum(l.qty * coalesce(vc.cost_paise, 0)) cost, sum(l.taxable - l.qty * coalesce(vc.cost_paise, 0)) profit,
      round(100.0 * sum(l.taxable - l.qty * coalesce(vc.cost_paise, 0)) / nullif(sum(l.taxable), 0), 1) margin_pct
      from _rl l join catalogue c on c.variant_id = l.variant_id left join category cc on cc.id = c.category_id left join category pc on pc.id = cc.parent_id
      left join variant_cost vc on vc.variant_id = l.variant_id group by 1) x;
  when 'sales_brand' then
    select jsonb_agg(x order by x.sales desc) into r from (select coalesce(c.brand, '—') brand, sum(l.qty) qty, sum(l.line_total) sales,
      sum(l.taxable - l.qty * coalesce(vc.cost_paise, 0)) profit,
      round(100.0 * sum(l.taxable - l.qty * coalesce(vc.cost_paise, 0)) / nullif(sum(l.taxable), 0), 1) margin_pct
      from _rl l join catalogue c on c.variant_id = l.variant_id left join variant_cost vc on vc.variant_id = l.variant_id group by 1) x;
  when 'sales_product' then
    select jsonb_agg(x order by x.qty desc) into r from (select c.product_name as product, coalesce(c.brand, '') brand, c.category, sum(l.qty) qty,
      sum(l.line_total) sales, sum(l.taxable - l.qty * coalesce(vc.cost_paise, 0)) profit,
      round(100.0 * sum(l.taxable - l.qty * coalesce(vc.cost_paise, 0)) / nullif(sum(l.taxable), 0), 1) margin_pct,
      (select coalesce(sum(c2.stock_qty), 0) from catalogue c2 where c2.product_id = c.product_id) stock
      from _rl l join catalogue c on c.variant_id = l.variant_id left join variant_cost vc on vc.variant_id = l.variant_id
      group by c.product_id, c.product_name, c.brand, c.category order by 4 desc limit 1000) x;
  when 'sales_size' then
    select jsonb_agg(x order by x.qty desc) into r from (select coalesce(nullif(c.size, ''), '—') size, sum(l.qty) qty, sum(l.line_total) sales
      from _rl l join catalogue c on c.variant_id = l.variant_id group by 1) x;
  when 'sales_colour' then
    select jsonb_agg(x order by x.qty desc) into r from (select coalesce(c.colour, '—') colour, sum(l.qty) qty, sum(l.line_total) sales
      from _rl l join catalogue c on c.variant_id = l.variant_id group by 1) x;
  when 'sales_gst' then
    select jsonb_agg(x order by x.hsn, x.rate) into r from (select coalesce(hsn_code, '—') hsn, gst_rate rate, sum(qty) qty, sum(line_total) value,
      sum(taxable) taxable, sum(cgst) cgst, sum(sgst) sgst from _rl group by 1, 2) x;
  when 'discounts' then
    select jsonb_agg(x order by x.discount desc) into r from (select s.name as staff, count(distinct l.bill_id) bills,
      sum(l.mrp * l.qty) filter (where l.qty > 0) mrp_value, sum(l.line_total) filter (where l.qty > 0) sold_value,
      sum(l.mrp * l.qty - l.line_total) filter (where l.qty > 0) discount,
      round(100.0 * sum(l.mrp * l.qty - l.line_total) filter (where l.qty > 0) / nullif(sum(l.mrp * l.qty) filter (where l.qty > 0), 0), 1) discount_pct,
      sum(l.bill_disc) bill_discount
      from _rl l join staff s on s.id = l.staff_id group by s.id, s.name) x;
  when 'bill_register' then
    select jsonb_agg(x order by x.time) into r from (select b.bill_no, b.bill_date as date, to_char(b.billed_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') as time,
      s.name as staff, cu.mobile as customer, b.items_qty items, b.taxable_total taxable, b.cgst_total + b.sgst_total gst, b.net_total total, b.status
      from sale_bill b left join staff s on s.id = b.staff_id left join customer cu on cu.id = b.customer_id
      where b.bill_date between p_from and p_to) x;
  when 'void_bills' then
    select jsonb_agg(x order by x.date) into r from (select b.bill_no, b.bill_date as date, b.net_total total, b.void_reason as reason,
      to_char(b.voided_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') voided_at, u.full_name as voided_by
      from sale_bill b left join app_user u on u.id = b.voided_by where b.status = 'void' and b.bill_date between p_from and p_to) x;
  when 'returns' then
    select jsonb_agg(x order by x.date) into r from (select l.bill_date as date, l.bill_no, l.sku, l.description, -l.qty qty, -l.line_total amount,
      l.return_of_bill as original_bill, s.name staff from _rl l left join staff s on s.id = l.staff_id where l.qty < 0) x;
  when 'credit_notes' then
    select jsonb_agg(x order by x.date) into r from (select cn.cn_no, (cn.created_at at time zone 'Asia/Kolkata')::date as date, cn.amount, cn.balance, cn.status,
      cu.mobile customer from credit_note cn left join customer cu on cu.id = cn.customer_id
      where (cn.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to) x;
  -- ================= Stock =================
  when 'stock_category' then
    select jsonb_agg(x order by x.value_cost desc) into r from (select coalesce(pc.name || ' › ', '') || sv.category as category,
      count(*) filter (where sv.stock_qty > 0) items, sum(greatest(sv.stock_qty, 0)) pieces, sum(greatest(sv.value_at_cost, 0)) value_cost,
      sum(greatest(sv.stock_qty, 0) * sv.price_paise) value_selling, sum(greatest(sv.stock_qty, 0) * sv.mrp_paise) value_mrp
      from stock_value sv left join category cc on cc.id = sv.category_id left join category pc on pc.id = cc.parent_id group by 1) x;
  when 'low_stock' then
    select jsonb_agg(x order by x.stock, x.product) into r from (select sv.sku, sv.product_name product, sv.size, sv.colour, sv.stock_qty stock, sv.reorder_level,
      (select coalesce(-sum(sl.qty), 0) from stock_ledger sl where sl.variant_id = sv.variant_id and sl.kind = 'SALE' and sl.at > now() - interval '30 days') sold_30d,
      sp.name last_supplier
      from stock_value sv left join supplier sp on sp.id = sv.last_supplier_id
      where sv.is_active and ((sv.reorder_level > 0 and sv.stock_qty <= sv.reorder_level)
         or (sv.stock_qty <= 0 and exists (select 1 from stock_ledger sl where sl.variant_id = sv.variant_id and sl.kind = 'SALE' and sl.at > now() - interval '60 days')))) x;
  when 'dead_stock' then
    select jsonb_agg(x order by x.value_cost desc) into r from (select sv.sku, sv.product_name product, sv.size, sv.colour, sv.stock_qty stock, sv.value_at_cost value_cost,
      (sv.last_in_at at time zone 'Asia/Kolkata')::date last_in,
      (select (max(sl.at) at time zone 'Asia/Kolkata')::date from stock_ledger sl where sl.variant_id = sv.variant_id and sl.kind = 'SALE') last_sold
      from stock_value sv where sv.stock_qty > 0
        and not exists (select 1 from stock_ledger sl where sl.variant_id = sv.variant_id and sl.kind = 'SALE' and sl.at > (p_to - 90)::timestamptz)
        and coalesce(sv.last_in_at, '2000-01-01') < (p_to - 90)::timestamptz) x;
  when 'sell_through' then
    select jsonb_agg(x order by x.sell_through_pct desc nulls last) into r from (select c.product_name product, coalesce(c.brand, '') brand,
      coalesce(sum(l.qty), 0) sold, (select coalesce(sum(c2.stock_qty), 0) from catalogue c2 where c2.product_id = c.product_id) stock,
      round(100.0 * coalesce(sum(l.qty), 0) / nullif(coalesce(sum(l.qty), 0) + (select coalesce(sum(greatest(c2.stock_qty, 0)), 0) from catalogue c2 where c2.product_id = c.product_id), 0), 1) sell_through_pct
      from catalogue c left join _rl l on l.variant_id = c.variant_id where c.is_active group by c.product_id, c.product_name, c.brand) x;
  when 'stock_ageing' then
    select jsonb_agg(x order by x.n) into r from (select case when age <= 30 then 1 when age <= 90 then 2 when age <= 180 then 3 when age <= 365 then 4 else 5 end n,
      case when age <= 30 then '0–30 days' when age <= 90 then '31–90 days' when age <= 180 then '91–180 days' when age <= 365 then '181–365 days' else 'Over 1 year' end age_band,
      count(*) items, sum(stock_qty) pieces, sum(value_at_cost) value_cost from (
        select sv.*, (current_date - coalesce((sv.last_in_at at time zone 'Asia/Kolkata')::date, current_date - 400)) age from stock_value sv where sv.stock_qty > 0) y group by 1, 2) x;
  when 'stock_moves' then
    select jsonb_agg(x order by x.at) into r from (select to_char(sl.at at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') as at, sl.kind, c.sku, c.product_name product,
      c.size, sl.qty, sl.note, u.full_name by_user
      from stock_ledger sl join catalogue c on c.variant_id = sl.variant_id left join app_user u on u.id = sl.user_id
      where sl.kind in ('ADJUST','OPENING','TRANSFER_IN','TRANSFER_OUT') and (sl.at at time zone 'Asia/Kolkata')::date between p_from and p_to) x;
  -- ================= Purchases =================
  when 'purchase_supplier' then
    select jsonb_agg(x order by x.net desc) into r from (select s.name supplier, count(*) filter (where p.kind = 'purchase') bills,
      sum(p.qty) filter (where p.kind = 'purchase') qty, sum(case when p.kind = 'purchase' then p.taxable_total else -p.taxable_total end) taxable,
      sum(case when p.kind = 'purchase' then p.cgst_total + p.sgst_total + p.igst_total else -(p.cgst_total + p.sgst_total + p.igst_total) end) gst,
      sum(case when p.kind = 'purchase' then p.net_total else -p.net_total end) net, coalesce(sum(p.net_total) filter (where p.kind = 'return'), 0) as returns
      from purchase p join supplier s on s.id = p.supplier_id where p.status = 'final' and p.entry_date between p_from and p_to group by s.id, s.name) x;
  when 'purchase_register' then
    select jsonb_agg(x order by x.date) into r from (select p.doc_no, p.kind, p.entry_date as date, s.name supplier, p.supplier_bill_no, p.qty,
      p.taxable_total taxable, p.cgst_total + p.sgst_total + p.igst_total gst, p.net_total net, p.status
      from purchase p join supplier s on s.id = p.supplier_id where p.entry_date between p_from and p_to) x;
  when 'supplier_dues' then
    select jsonb_agg(x order by x.balance desc) into r from (select sb.name supplier, sb.balance, s.phone,
      (select max(p.entry_date) from purchase p where p.supplier_id = sb.supplier_id and p.status = 'final') last_purchase
      from supplier_balance sb join supplier s on s.id = sb.supplier_id where sb.balance <> 0) x;
  -- ================= Customers =================
  when 'top_customers' then
    select jsonb_agg(x order by x.sales desc) into r from (select coalesce(cu.name, '—') customer, cu.mobile, count(*) filter (where b.net_total > 0) bills,
      sum(b.net_total) sales, round(avg(b.net_total) filter (where b.net_total > 0)) avg_bill, max(b.bill_date) last_visit
      from _rb b join customer cu on cu.id = b.customer_id group by cu.id, cu.name, cu.mobile order by 4 desc limit 500) x;
  when 'customer_month' then
    select jsonb_agg(x order by x.month) into r from (select to_char(bill_date, 'YYYY-MM') as month,
      count(distinct customer_id) customers, count(*) filter (where customer_id is null and net_total > 0) bills_without_mobile,
      round(100.0 * count(*) filter (where customer_id is not null) / nullif(count(*), 0), 1) pct_with_mobile,
      count(distinct customer_id) filter (where customer_id in (select customer_id from sale_bill where status = 'final' and customer_id is not null
         group by customer_id having to_char(min(bill_date), 'YYYY-MM') = to_char(_rb.bill_date, 'YYYY-MM'))) new_customers
      from _rb group by 1) x;
  when 'customer_dues' then
    select jsonb_agg(x order by x.due desc) into r from (select coalesce(name, '—') customer, mobile, due from customer_due where due > 0) x;
  when 'points' then
    select jsonb_agg(x order by x.points desc) into r from (select coalesce(c.name, '—') customer, c.mobile, sum(pl.points) points,
      sum(pl.points) filter (where pl.kind = 'EARN') earned, -coalesce(sum(pl.points) filter (where pl.kind = 'REDEEM'), 0) used
      from points_ledger pl join customer c on c.id = pl.customer_id group by c.id, c.name, c.mobile having sum(pl.points) <> 0) x;
  when 'feedback' then
    select jsonb_agg(x order by x.date) into r from (select (f.created_at at time zone 'Asia/Kolkata')::date as date, f.rating, f.comment, b.bill_no, s.name staff, cu.mobile customer
      from feedback f join sale_bill b on b.id = f.bill_id left join staff s on s.id = b.staff_id left join customer cu on cu.id = b.customer_id
      where (f.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to) x;
  -- ================= Money =================
  when 'expenses' then
    select jsonb_agg(x order by x.amount desc) into r from (select l.name expense, count(*) entries, sum(le.amount) amount
      from ledger_entry le join ledger l on l.id = le.ledger_id join ledger_group g on g.id = l.group_id
      where le.entry_date between p_from and p_to and g.name in ('Indirect Expenses','Direct Expenses') and le.source_type = 'voucher' group by l.name) x;
  when 'cash_daily' then
    select jsonb_agg(x order by x.day) into r from (select entry_date as day, sum(amount) filter (where amount > 0) cash_in, -sum(amount) filter (where amount < 0) cash_out,
      sum(amount) net from ledger_entry where ledger_id = sys_ledger('cash') and entry_date between p_from and p_to group by 1) x;
  when 'profit_month' then
    select jsonb_agg(x order by x.month) into r from (select g.month, g.sales_ex_gst, g.cost_of_goods, g.gross_profit, g.margin_pct,
      coalesce(e.expenses, 0) expenses, g.gross_profit - coalesce(e.expenses, 0) net_profit
      from (select to_char(l.bill_date, 'YYYY-MM') as month, sum(l.taxable) sales_ex_gst,
              sum(l.qty * coalesce(vc.cost_paise, 0)) cost_of_goods, sum(l.taxable - l.qty * coalesce(vc.cost_paise, 0)) gross_profit,
              round(100.0 * sum(l.taxable - l.qty * coalesce(vc.cost_paise, 0)) / nullif(sum(l.taxable), 0), 1) margin_pct
              from _rl l left join variant_cost vc on vc.variant_id = l.variant_id group by 1) g
      left join (select to_char(le.entry_date, 'YYYY-MM') as month, sum(le.amount) expenses
                   from ledger_entry le join ledger lg on lg.id = le.ledger_id join ledger_group gg on gg.id = lg.group_id
                  where le.entry_date between p_from and p_to and gg.name = 'Indirect Expenses' and le.source_type = 'voucher' group by 1) e on e.month = g.month) x;
  when 'attendance' then
    select jsonb_agg(x order by x.staff) into r from (select s.name staff, count(*) filter (where a.status = 'P') present, count(*) filter (where a.status = 'H') half_day,
      count(*) filter (where a.status = 'A') absent, count(*) filter (where a.status = 'L') as leave, count(*) filter (where a.status = 'O') as off,
      count(*) filter (where a.late) as late, (p_to - p_from + 1) - count(a.day) not_marked
      from staff s left join attendance a on a.staff_id = s.id and a.day between p_from and p_to where s.is_active group by s.id, s.name) x;
  when 'salary' then
    select jsonb_agg(x order by x.paid_on, x.staff) into r from (select pr.paid_on, to_char(pr.period_start, 'DD Mon') || ' – ' || to_char(pr.period_end, 'DD Mon YYYY') salary_month,
      s.name staff, pl.paid_days, pl.gross, pl.late_cut, pl.bonus, pl.recovered, pl.net, pl.paid_from
      from payroll_line pl join payroll_run pr on pr.id = pl.run_id join staff s on s.id = pl.staff_id
      where pr.status = 'final' and pr.paid_on between p_from and p_to) x;
  when 'staff_daily' then
    select jsonb_agg(x order by x.day, x.staff) into r from (select b.bill_date as day, s.name staff, count(*) filter (where b.net_total > 0) bills,
      sum(b.items_qty) items, sum(b.net_total) sales from _rb b join staff s on s.id = b.staff_id group by 1, 2) x;
  -- ================= Control =================
  when 'price_changes' then
    select jsonb_agg(x order by x.at) into r from (select to_char(a.at at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') as at, u.full_name by_user, a.table_name,
      coalesce(a.new_data->>'sku', a.new_data->>'name') item, (a.old_data->>'mrp_paise')::bigint old_mrp, (a.new_data->>'mrp_paise')::bigint new_mrp,
      (a.old_data->>'price_paise')::bigint old_price, (a.new_data->>'price_paise')::bigint new_price
      from audit_log a left join app_user u on u.id = a.user_id
      where a.table_name in ('product','product_variant') and a.action = 'UPDATE' and (a.at at time zone 'Asia/Kolkata')::date between p_from and p_to
        and (a.old_data->>'mrp_paise' is distinct from a.new_data->>'mrp_paise' or a.old_data->>'price_paise' is distinct from a.new_data->>'price_paise')) x;
  else
    raise exception 'Unknown report %', p_name;
  end case;
  return coalesce(r, '[]'::jsonb);
end $$;

revoke execute on function public.dashboard(date) from public, anon;
grant execute on function public.dashboard(date) to authenticated;
revoke execute on function public.report(text, date, date) from public, anon;
grant execute on function public.report(text, date, date) to authenticated;
