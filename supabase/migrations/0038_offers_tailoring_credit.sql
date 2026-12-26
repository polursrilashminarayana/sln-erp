-- SLN ERP · Counter offers, tailoring jobs, customer credit limit, correcting a payment type

-- ---------------------------------------------------------
-- 1. Offers at the billing counter (applied by themselves; the best one wins)
--    percent: value % off · flat: value (paise) off · buy_get: buy N get M free (cheapest free) · bundle: any N pieces for value
-- ---------------------------------------------------------
create table public.counter_offer (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (trim(title) <> ''),
  kind         text not null check (kind in ('percent','flat','buy_get','bundle')),
  value        bigint not null default 0 check (value >= 0),
  buy_qty      integer not null default 0 check (buy_qty between 0 and 99),
  get_qty      integer not null default 0 check (get_qty between 0 and 99),
  min_amount   bigint not null default 0 check (min_amount >= 0),
  category_ids uuid[] not null default '{}',      -- empty = all items
  starts_on    date,
  ends_on      date,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (kind <> 'percent' or value between 1 and 90),
  check (kind <> 'flat' or (value > 0 and min_amount >= value)),
  check (kind <> 'buy_get' or (buy_qty > 0 and get_qty > 0)),
  check (kind <> 'bundle' or (buy_qty > 1 and value > 0)),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
alter table public.counter_offer enable row level security;
create policy counter_offer_read  on public.counter_offer for select to authenticated using (public.is_active_user());
create policy counter_offer_write on public.counter_offer for all to authenticated using (public.is_owner()) with check (public.is_owner());
create trigger t_counter_offer_touch before update on public.counter_offer for each row execute function public.touch_updated_at();
create trigger a_counter_offer after insert or update or delete on public.counter_offer for each row execute function public.write_audit();

alter table public.sale_bill
  add column if not exists offer_id       uuid references public.counter_offer(id) on delete set null,
  add column if not exists offer_title    text,
  add column if not exists offer_discount bigint not null default 0;

-- What an offer takes off. Lines carry unit_price (after the offer) and offer_disc (taken off per piece). Same rules as web/src/lib/offers.ts.
create or replace function public.offer_amount(o public.counter_offer, p_lines jsonb) returns bigint
language sql stable security definer set search_path = public as $$
  with piece as (
    select (x->>'unit_price')::bigint + coalesce((x->>'offer_disc')::bigint, 0) as price
      from jsonb_array_elements(p_lines) x join catalogue c on c.variant_id = (x->>'variant_id')::uuid
      cross join lateral generate_series(1, least((x->>'qty')::int, 999))
     where (x->>'qty')::int > 0 and (o.category_ids = '{}' or c.category_id = any(o.category_ids))),
  n as (select count(*)::int as cnt, coalesce(sum(price), 0)::bigint as total from piece)
  select case when n.cnt = 0 or n.total < o.min_amount then 0
    when o.kind = 'percent' then floor(n.total * o.value / 100.0)::bigint
    when o.kind = 'flat' then least(o.value, n.total)
    when o.kind = 'buy_get' then coalesce((select sum(price) from (select price from piece order by price limit (n.cnt / (o.buy_qty + o.get_qty)) * o.get_qty) f), 0)::bigint
    else greatest(coalesce((select sum(price) from (select price from piece order by price desc limit (n.cnt / o.buy_qty) * o.buy_qty) f), 0) - (n.cnt / o.buy_qty) * o.value, 0)::bigint end
  from n
$$;

-- internal: is the offer on this bill / booking real, and is the rest within the cashier's discount limit? Returns the offer's amount.
create or replace function public.check_offer(p jsonb, p_bill_disc bigint) returns bigint
language plpgsql stable security definer set search_path = public as $$
declare o counter_offer; v_at timestamptz := coalesce(nullif(p->>'billed_at','')::timestamptz, now()); v_day date; v_given bigint; v_list bigint; v_charged bigint; v_pct numeric; v_bad text;
begin
  if v_at > now() or v_at < now() - interval '7 days' then v_at := now(); end if;
  v_day := (v_at at time zone 'Asia/Kolkata')::date;
  select * into o from counter_offer where id = (p#>>'{offer,id}')::uuid;
  if o.id is null then raise exception 'Offer not found'; end if;
  -- a bill made without internet keeps an offer that was switched off afterwards
  if (not o.is_active and o.updated_at <= v_at) or v_day < coalesce(o.starts_on, v_day) or v_day > coalesce(o.ends_on, v_day) then raise exception 'The offer "%" is not running', o.title; end if;
  select c.sku into v_bad from jsonb_array_elements(p->'lines') x join catalogue c on c.variant_id = (x->>'variant_id')::uuid
   where coalesce((x->>'offer_disc')::bigint, 0) < 0 or (x->>'unit_price')::bigint + coalesce((x->>'offer_disc')::bigint, 0) > c.mrp_paise
      or (coalesce((x->>'offer_disc')::bigint, 0) > 0 and ((x->>'qty')::int < 0 or not (o.category_ids = '{}' or c.category_id = any(o.category_ids)))) limit 1;
  if v_bad is not null then raise exception 'The offer does not fit item %', v_bad; end if;
  select coalesce(sum(coalesce((x->>'offer_disc')::bigint, 0) * (x->>'qty')::int), 0), coalesce(sum(c.price_paise * (x->>'qty')::int), 0), coalesce(sum((x->>'unit_price')::bigint * (x->>'qty')::int), 0)
    into v_given, v_list, v_charged from jsonb_array_elements(p->'lines') x join catalogue c on c.variant_id = (x->>'variant_id')::uuid where (x->>'qty')::int > 0;
  if v_given > public.offer_amount(o, p->'lines') then raise exception 'The offer "%" gives less than that', o.title; end if;
  v_list := v_list - v_given;
  if not public.is_owner() and v_list > 0 then
    select coalesce((value #>> '{}')::numeric, 10) into v_pct from setting where key = 'cashier_max_discount_pct';
    if (v_list - (v_charged - p_bill_disc)) * 100.0 / v_list > coalesce(v_pct, 10) + 0.001 then
      raise exception 'Discount is more than the % %% allowed. Ask the owner.', coalesce(v_pct, 10); end if;
  end if;
  return v_given;
end $$;

-- how each offer is doing (owner)
create or replace function public.offer_stats() returns table (offer_id uuid, bills bigint, sales bigint, given bigint)
language sql stable security definer set search_path = public as $$
  select b.offer_id, count(*), sum(b.net_total)::bigint, sum(b.offer_discount)::bigint from sale_bill b
   where b.offer_id is not null and b.status = 'final' and public.is_owner() group by b.offer_id
$$;

-- create_sale(): skip its own cashier limit only when create_sale_v2 has already checked the prices in this same call
do $$ declare d text; begin
  select pg_get_functiondef('public.create_sale(jsonb)'::regprocedure) into d;
  if position('sln.price_ok' in d) = 0 then
    d := replace(d, 'if me.role <> ''owner'' and list_value > 0 then', 'if me.role <> ''owner'' and list_value > 0 and coalesce(current_setting(''sln.price_ok'', true), '''') <> ''1'' then');
    if position('sln.price_ok' in d) = 0 then raise exception 'Could not patch create_sale'; end if;
    execute d;
  end if;
  select pg_get_functiondef('public.save_order(jsonb)'::regprocedure) into d;
  if position('check_offer' in d) = 0 then
    d := replace(d, 'if not public.is_owner() and v_list > 0 then', 'if p ? ''offer'' then perform public.check_offer(p, v_disc);
  elsif not public.is_owner() and v_list > 0 then');
    if position('check_offer' in d) = 0 then raise exception 'Could not patch save_order'; end if;
    execute d;
  end if;
end $$;

-- ---------------------------------------------------------
-- 2. Customer credit: what is owed, and a limit for cashiers (0 = no limit)
-- ---------------------------------------------------------
insert into public.setting (key, value, owner_only) values ('customer_credit_limit', '0', false) on conflict (key) do nothing;

create or replace function public.customer_owes(p_customer uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select (coalesce((select sum(p.amount) from sale_payment p join sale_bill b on b.id = p.bill_id
                     where b.customer_id = p_customer and b.status = 'final' and p.mode = 'credit'), 0)
        - coalesce((select sum(-vl.amount) from voucher v join voucher_line vl on vl.voucher_id = v.id
                     where v.customer_id = p_customer and v.status = 'final' and vl.ledger_id = public.sys_ledger('customer_dues')), 0))::bigint
$$;
create or replace function public.customer_credit(p_mobile text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('due', coalesce((select public.customer_owes(c.id) from customer c where c.mobile = p_mobile), 0),
                            'limit', coalesce((select (value #>> '{}')::bigint from setting where key = 'customer_credit_limit'), 0))
   where public.is_active_user()
$$;

-- ---------------------------------------------------------
-- create_sale_v2: now also offers, booking prices and the credit limit
-- ---------------------------------------------------------
create or replace function public.create_sale_v2(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare res jsonb; r record; b sale_bill; o sale_order; v_gstin text := nullif(upper(trim(coalesce(p#>>'{buyer,gstin}',''))), '');
        v_sold integer; v_ret integer; v_paid bigint; v_had bigint; v_lines jsonb; v_disc bigint := greatest(coalesce((p->>'bill_discount_paise')::bigint, 0), 0);
        v_offer bigint := 0; v_ok boolean := false; v_credit bigint; v_limit bigint; v_due bigint;
begin
  if not public.is_active_user() then raise exception 'Not allowed'; end if;
  if exists (select 1 from sale_bill where client_uuid = (p->>'client_uuid')::uuid) then return public.create_sale(p); end if;

  -- bill numbers of returned items, written one way
  select jsonb_agg(case when nullif(trim(x->>'return_of_bill'),'') is null then x - 'return_of_bill'
                        else x || jsonb_build_object('return_of_bill', upper(trim(x->>'return_of_bill'))) end order by n)
    into v_lines from jsonb_array_elements(coalesce(p->'lines','[]')) with ordinality e(x, n);
  p := p || jsonb_build_object('lines', coalesce(v_lines, '[]'));
  select count(*) filter (where (x->>'qty')::int > 0), count(*) filter (where (x->>'qty')::int < 0) into v_sold, v_ret from jsonb_array_elements(p->'lines') x;

  if v_gstin is not null then
    if v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then raise exception 'GSTIN % looks wrong', v_gstin; end if;
    if coalesce(trim(p#>>'{buyer,name}'),'') = '' then raise exception 'Enter the business name'; end if;
    if v_sold > 0 and v_ret > 0 then raise exception 'For a business GST bill, make returned items a separate bill'; end if;
  end if;

  for r in select x->>'return_of_bill' no, (x->>'variant_id')::uuid variant_id, sum(-(x->>'qty')::int) qty, max((x->>'unit_price')::bigint) unit
             from jsonb_array_elements(p->'lines') x where (x->>'qty')::int < 0 and x ? 'return_of_bill' group by 1, 2 order by 1, 2 loop
    select * into b from sale_bill where bill_no = r.no for update;       -- two counters taking back the same piece
    if b.id is null then raise exception 'Bill % not found', r.no; end if;
    if b.status <> 'final' then raise exception 'Bill % was cancelled', b.bill_no; end if;
    if b.buyer_gstin is distinct from v_gstin then
      raise exception 'Bill % is % business GST bill. Make a separate bill for its returned items.', b.bill_no, case when b.buyer_gstin is null then 'not a' else 'a' end; end if;
    select sum(qty), floor(sum(line_total)::numeric / nullif(sum(qty), 0)) into v_had, v_paid from sale_line where bill_id = b.id and variant_id = r.variant_id and qty > 0;
    if v_had is null then raise exception 'That item is not on bill %', b.bill_no; end if;
    if public.returned_pieces(b.bill_no, r.variant_id) + r.qty > v_had then raise exception 'More pieces than bill % still has to return', b.bill_no; end if;
    if r.unit > v_paid then raise exception 'The customer paid % on bill %, not more', to_char(v_paid / 100.0, 'FM999999990.00'), b.bill_no; end if;
  end loop;

  if nullif(p->>'order_id','') is not null then
    select * into o from sale_order where id = (p->>'order_id')::uuid for update;
    if o.id is null or o.status <> 'open' then raise exception 'This booking is already billed or cancelled'; end if;
    if p ? 'offer' then raise exception 'A booking keeps its own price; offers are not added again'; end if;
    -- the price agreed in the booking stands, even if the item's price went up since
    v_ok := v_disc <= o.discount and not exists (
      select 1 from (select (x->>'variant_id')::uuid v, sum((x->>'qty')::int) q, sum((x->>'qty')::int * (x->>'unit_price')::bigint) amt
                       from jsonb_array_elements(p->'lines') x where (x->>'qty')::int > 0 group by 1) a
        left join (select variant_id v, sum(qty) q, sum(qty * unit_price) amt from sale_order_line where order_id = o.id group by 1) ol on ol.v = a.v
       where ol.v is null or a.q <> ol.q or a.amt < ol.amt)
      and (select count(distinct x->>'variant_id') from jsonb_array_elements(p->'lines') x where (x->>'qty')::int > 0) = (select count(distinct variant_id) from sale_order_line where order_id = o.id);
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p->'payments','[]')) x where x->>'mode' = 'advance' and x->>'ref' is distinct from o.order_no) then
    raise exception 'Open the booking and press Make bill to use its advance'; end if;

  if p ? 'offer' then v_offer := public.check_offer(p, v_disc); v_ok := true; end if;

  select sum((x->>'amount')::bigint) into v_credit from jsonb_array_elements(coalesce(p->'payments','[]')) x where x->>'mode' = 'credit';
  if v_credit > 0 and not public.is_owner() then
    select coalesce((value #>> '{}')::bigint, 0) into v_limit from setting where key = 'customer_credit_limit';
    v_due := coalesce((select public.customer_owes(c.id) from customer c where c.mobile = regexp_replace(coalesce(p#>>'{customer,mobile}',''), '\D', '', 'g')), 0);
    if v_limit > 0 and v_due + v_credit > v_limit then
      raise exception 'This customer already owes %. The credit limit is %. Ask the owner.', to_char(v_due / 100.0, 'FM999999990.00'), to_char(v_limit / 100.0, 'FM999999990.00'); end if;
  end if;

  perform set_config('sln.price_ok', case when v_ok then '1' else '' end, true);
  res := public.create_sale(p);
  perform set_config('sln.price_ok', '', true);

  if v_offer > 0 then
    update sale_bill set offer_id = c.id, offer_title = c.title, offer_discount = v_offer from counter_offer c
     where sale_bill.id = (res->>'id')::uuid and c.id = (p#>>'{offer,id}')::uuid;
  end if;
  if v_gstin is not null then
    update sale_bill set buyer_gstin = v_gstin, buyer_name = trim(p#>>'{buyer,name}'), buyer_address = nullif(trim(p#>>'{buyer,address}'),'')
     where id = (res->>'id')::uuid;
  end if;
  if o.id is not null then update sale_order set status = 'billed', sale_bill_id = (res->>'id')::uuid where id = o.id; end if;
  return res;
end $$;

-- ---------------------------------------------------------
-- 3. Payment typed wrongly (cash pressed instead of UPI): the owner corrects it, the change is in the activity log
-- ---------------------------------------------------------
create trigger a_sale_payment after update or delete on public.sale_payment for each row execute function public.write_audit();
create or replace function public.change_payment_mode(p_payment bigint, p_mode text, p_ref text default null) returns void
language plpgsql security definer set search_path = public as $$
declare x sale_payment; b sale_bill;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if p_mode is null or p_mode not in ('cash','upi','card') then raise exception 'Choose cash, UPI or card'; end if;
  select * into x from sale_payment where id = p_payment for update;
  if x.id is null or x.mode not in ('cash','upi','card') then raise exception 'Only cash, UPI and card payments can be changed'; end if;
  select * into b from sale_bill where id = x.bill_id;
  if b.status <> 'final' then raise exception 'Bill % was cancelled', b.bill_no; end if;
  if public.is_date_locked(b.bill_date) then raise exception 'Books are locked for %', b.bill_date; end if;
  update sale_payment set mode = p_mode, ref = nullif(trim(p_ref),'') where id = x.id;
end $$;

-- ---------------------------------------------------------
-- 4. Tailoring and finishing jobs (blouse stitching, fall & pico, alteration)
-- ---------------------------------------------------------
alter table public.doc_series drop constraint doc_series_doc_type_check;
alter table public.doc_series add constraint doc_series_doc_type_check check (doc_type in
  ('PO','PURCHASE','DEBIT_NOTE','SUPPLIER_PAYMENT','STOCK_COUNT','ADJUSTMENT','PAYMENT_V','RECEIPT_V','CONTRA','JOURNAL','TRANSFER','BOOKING','ESTIMATE','TAILOR'));

create table public.tailor_job (
  id           uuid primary key default gen_random_uuid(),
  client_uuid  uuid not null unique,
  job_no       text not null unique,
  customer_id  uuid not null references public.customer(id),
  bill_no      text,
  work         text not null check (trim(work) <> ''),
  measurements text,
  tailor       text,
  charge       bigint not null default 0 check (charge >= 0),   -- a note of the price; the money is taken on a bill
  due_on       date not null,
  status       text not null default 'new' check (status in ('new','stitching','ready','delivered','cancelled')),
  note         text,
  ready_at     timestamptz,
  delivered_at timestamptz,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index tailor_job_status_idx on public.tailor_job (status, due_on);
create index tailor_job_customer_idx on public.tailor_job (customer_id, created_at desc);
alter table public.tailor_job enable row level security;
create policy tailor_job_read on public.tailor_job for select to authenticated using (public.is_active_user());
create trigger t_tailor_job_touch before update on public.tailor_job for each row execute function public.touch_updated_at();
create trigger a_tailor_job after insert or update or delete on public.tailor_job for each row execute function public.write_audit();

create or replace function public.save_tailor_job(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare j tailor_job; v_id uuid := nullif(p->>'id','')::uuid; v_mobile text := regexp_replace(coalesce(p->>'mobile',''), '\D', '', 'g'); v_cust uuid; f financial_year; v_bill text := nullif(upper(trim(p->>'bill_no')),'');
begin
  if not public.is_active_user() then raise exception 'Not allowed'; end if;
  if v_mobile !~ '^[6-9][0-9]{9}$' then raise exception 'Mobile number must be 10 digits'; end if;
  if coalesce(trim(p->>'work'),'') = '' then raise exception 'Write the work to be done'; end if;
  if nullif(p->>'due_on','') is null then raise exception 'Choose the date it must be ready'; end if;
  if v_bill is not null and not exists (select 1 from sale_bill where bill_no = v_bill) then raise exception 'Bill % not found', v_bill; end if;
  if v_id is null then select * into j from tailor_job where client_uuid = (p->>'client_uuid')::uuid; if j.id is not null then return to_jsonb(j); end if; end if;
  insert into customer (mobile, name) values (v_mobile, nullif(trim(p->>'name'),''))
  on conflict (mobile) do update set name = coalesce(nullif(trim(excluded.name),''), customer.name) returning id into v_cust;
  if v_id is null then
    select * into f from financial_year where is_current;
    if f.id is null then raise exception 'No current financial year'; end if;
    insert into doc_series (doc_type, fy_id, prefix) values ('TAILOR', f.id, 'ST/' || f.label || '/') on conflict do nothing;
    insert into tailor_job (client_uuid, job_no, customer_id, bill_no, work, measurements, tailor, charge, due_on, note)
    values ((p->>'client_uuid')::uuid, public.next_series_no('TAILOR'), v_cust, v_bill, trim(p->>'work'), nullif(trim(p->>'measurements'),''), nullif(trim(p->>'tailor'),''),
            coalesce((p->>'charge')::bigint, 0), (p->>'due_on')::date, nullif(trim(p->>'note'),'')) returning * into j;
  else
    update tailor_job set customer_id = v_cust, bill_no = v_bill, work = trim(p->>'work'), measurements = nullif(trim(p->>'measurements'),''), tailor = nullif(trim(p->>'tailor'),''),
           charge = coalesce((p->>'charge')::bigint, 0), due_on = (p->>'due_on')::date, note = nullif(trim(p->>'note'),'')
     where id = v_id and status not in ('delivered','cancelled') returning * into j;
    if j.id is null then raise exception 'This job is already finished'; end if;
  end if;
  return to_jsonb(j);
end $$;

create or replace function public.set_tailor_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_active_user() then raise exception 'Not allowed'; end if;
  update tailor_job set status = p_status, ready_at = case when p_status = 'ready' then now() when p_status in ('new','stitching') then null else ready_at end,
         delivered_at = case when p_status = 'delivered' then now() end
   where id = p_id and (public.is_owner() or status not in ('delivered','cancelled'));
  if not found then raise exception 'This job is already finished'; end if;
end $$;

do $$ declare f text; begin
  foreach f in array array['offer_amount(public.counter_offer, jsonb)','check_offer(jsonb, bigint)','customer_owes(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['offer_stats()','customer_credit(text)','create_sale_v2(jsonb)','change_payment_mode(bigint, text, text)','save_tailor_job(jsonb)','set_tailor_status(uuid, text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
