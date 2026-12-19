-- Online sale vs shop sale, and the online orders waiting for the owner (dashboard).
-- A bill is "online" when it came from a website order (online_order.sale_bill_id)
-- or from a marketplace (sale_bill.channel = meesho / amazon / flipkart). Every other bill is the shop's.
-- Read-only; owner only.

create or replace function public.sales_split(p_day date default null) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare d date := coalesce(p_day, (now() at time zone 'Asia/Kolkata')::date);
        m0 date := date_trunc('month', d)::date;
        out jsonb;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  with b as (
    select sb.bill_date, sb.net_total,
           case when sb.channel is not null then sb.channel
                when exists (select 1 from online_order o where o.sale_bill_id = sb.id) then 'website'
                else 'shop' end src
      from sale_bill sb
     where sb.status = 'final' and sb.bill_date between m0 and d),
  t as (select src, sum(net_total) filter (where bill_date = d) day_amt,
               count(*) filter (where bill_date = d and net_total > 0) day_bills,
               sum(net_total) mtd_amt, count(*) filter (where net_total > 0) mtd_bills
          from b group by src),
  w as (select o.* from online_order o
         where o.status <> 'cancelled'
           and (o.sale_bill_id is null or not exists (select 1 from sale_bill x where x.id = o.sale_bill_id and x.status = 'final')))
  select jsonb_build_object(
    'day', d,
    'today', jsonb_build_object(
       'shop',     coalesce((select day_amt from t where src = 'shop'), 0),
       'website',  coalesce((select day_amt from t where src = 'website'), 0),
       'meesho',   coalesce((select day_amt from t where src = 'meesho'), 0),
       'amazon',   coalesce((select day_amt from t where src = 'amazon'), 0),
       'flipkart', coalesce((select day_amt from t where src = 'flipkart'), 0),
       'online',   coalesce((select sum(day_amt) from t where src <> 'shop'), 0),
       'total',    coalesce((select sum(day_amt) from t), 0),
       'shop_bills',   coalesce((select day_bills from t where src = 'shop'), 0),
       'online_bills', coalesce((select sum(day_bills) from t where src <> 'shop'), 0)),
    'mtd', jsonb_build_object(
       'shop',     coalesce((select mtd_amt from t where src = 'shop'), 0),
       'website',  coalesce((select mtd_amt from t where src = 'website'), 0),
       'meesho',   coalesce((select mtd_amt from t where src = 'meesho'), 0),
       'amazon',   coalesce((select mtd_amt from t where src = 'amazon'), 0),
       'flipkart', coalesce((select mtd_amt from t where src = 'flipkart'), 0),
       'online',   coalesce((select sum(mtd_amt) from t where src <> 'shop'), 0),
       'total',    coalesce((select sum(mtd_amt) from t), 0),
       'shop_bills',   coalesce((select mtd_bills from t where src = 'shop'), 0),
       'online_bills', coalesce((select sum(mtd_bills) from t where src <> 'shop'), 0)),
    'orders', jsonb_build_object(
       'new',          (select count(*) from online_order where status = 'new'),
       'placed_today', (select count(*) from online_order where (created_at at time zone 'Asia/Kolkata')::date = d),
       'placed_today_value', coalesce((select sum(total) from online_order where (created_at at time zone 'Asia/Kolkata')::date = d and status <> 'cancelled'), 0),
       'to_bill',       (select count(*) from w),
       'to_bill_value', coalesce((select sum(total) from w), 0))
  ) into out;
  return out;
end $$;
revoke execute on function public.sales_split(date) from public, anon;
grant execute on function public.sales_split(date) to authenticated;
