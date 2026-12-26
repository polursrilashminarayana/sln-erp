-- SLN ERP · Advanced billing
--  1. GST bill for a business customer (buyer GSTIN) → GSTR-1 table 4A / 9B
--  2. Exchange against the original bill: price really paid, never more pieces than were sold
--  3. Bookings (wedding / festival) with advance, and estimates
--  4. Day close: count the cash drawer, short / excess
-- The app calls create_sale_v2(), which checks the new rules and then uses create_sale() as before.

-- ---------------------------------------------------------
-- 1. Buyer details on the bill
-- ---------------------------------------------------------
alter table public.sale_bill
  add column if not exists buyer_gstin   text check (buyer_gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  add column if not exists buyer_name    text,
  add column if not exists buyer_address text;

-- ---------------------------------------------------------
-- 3a. Bookings and estimates
-- ---------------------------------------------------------
alter table public.doc_series drop constraint doc_series_doc_type_check;
alter table public.doc_series add constraint doc_series_doc_type_check check (doc_type in
  ('PO','PURCHASE','DEBIT_NOTE','SUPPLIER_PAYMENT','STOCK_COUNT','ADJUSTMENT','PAYMENT_V','RECEIPT_V','CONTRA','JOURNAL','TRANSFER','BOOKING','ESTIMATE'));

insert into public.ledger (name, group_id, system_key)
select 'Customer advances (bookings)', g.id, 'customer_advances' from public.ledger_group g
 where g.name = 'Current Liabilities' and not exists (select 1 from public.ledger where system_key = 'customer_advances');

create table public.sale_order (
  id            uuid primary key default gen_random_uuid(),
  client_uuid   uuid not null unique,                  -- the same booking sent twice is saved once
  order_no      text not null unique,
  kind          text not null check (kind in ('booking','estimate')),
  status        text not null default 'open' check (status in ('open','billed','cancelled')),
  branch_id     uuid not null references public.branch(id),
  customer_id   uuid references public.customer(id),
  staff_id      uuid references public.staff(id),
  need_by       date,                                  -- booking: function / pick-up date; estimate: valid until
  discount      bigint not null default 0 check (discount >= 0),
  total         bigint not null,
  note          text,
  sale_bill_id  uuid references public.sale_bill(id),
  cancel_reason text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index sale_order_status_idx on public.sale_order (status, need_by);
create index sale_order_customer_idx on public.sale_order (customer_id);
create index sale_order_bill_idx on public.sale_order (sale_bill_id);

create table public.sale_order_line (
  id          bigint generated always as identity primary key,
  order_id    uuid not null references public.sale_order(id) on delete cascade,
  variant_id  uuid not null references public.product_variant(id),
  sku         text not null,
  description text not null,
  qty         integer not null check (qty between 1 and 999),
  mrp         bigint not null,
  unit_price  bigint not null check (unit_price >= 0)
);
create index sale_order_line_order_idx on public.sale_order_line (order_id);
create index sale_order_line_variant_idx on public.sale_order_line (variant_id);

-- every advance received (+) or given back (−) is a voucher in the books
create table public.sale_order_advance (
  voucher_id  uuid primary key references public.voucher(id) on delete cascade,
  order_id    uuid not null references public.sale_order(id) on delete cascade,
  amount      bigint not null check (amount <> 0),
  mode        text not null check (mode in ('cash','upi','card')),
  created_at  timestamptz not null default now()
);
create index sale_order_advance_order_idx on public.sale_order_advance (order_id);

create trigger t_sale_order_touch before update on public.sale_order for each row execute function public.touch_updated_at();
create trigger a_sale_order after insert or update or delete on public.sale_order for each row execute function public.write_audit();

alter table public.sale_order         enable row level security;
alter table public.sale_order_line    enable row level security;
alter table public.sale_order_advance enable row level security;
create policy sale_order_read         on public.sale_order         for select to authenticated using (public.is_active_user());
create policy sale_order_line_read    on public.sale_order_line    for select to authenticated using (public.is_active_user());
create policy sale_order_advance_read on public.sale_order_advance for select to authenticated using (public.is_active_user());

-- advance still held for a booking = received − given back − used on bills (worked out from the books, never stored)
create or replace function public.order_advance_left(p_order uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce((select sum(a.amount) from sale_order_advance a join voucher v on v.id = a.voucher_id
                    where a.order_id = p_order and v.status = 'final'), 0)::bigint
       - coalesce((select sum(p.amount) from sale_payment p join sale_bill b on b.id = p.bill_id
                    where p.mode = 'advance' and b.status = 'final' and p.ref = (select order_no from sale_order where id = p_order)), 0)::bigint
$$;

-- internal: advance money in (+) or back to the customer (−)
create or replace function public.post_order_advance(p_order uuid, p_amount bigint, p_mode text) returns void
language plpgsql security definer set search_path = public as $$
declare o sale_order; v_id uuid := gen_random_uuid(); v_day date := (now() at time zone 'Asia/Kolkata')::date; v_type text;
begin
  select * into o from sale_order where id = p_order;
  if p_mode is null or p_mode not in ('cash','upi','card') then raise exception 'Choose cash, UPI or card'; end if;
  if public.is_date_locked(v_day) then raise exception 'Books are locked for %', v_day; end if;
  v_type := case when p_amount > 0 then 'RECEIPT' else 'PAYMENT' end;
  insert into voucher (id, voucher_no, vtype, vdate, narration, customer_id)
  values (v_id, public.next_series_no(v_type || '_V'), v_type, v_day,
          case when p_amount > 0 then 'Advance · ' else 'Advance returned · ' end || o.order_no, o.customer_id);
  insert into voucher_line (voucher_id, ledger_id, amount) values
    (v_id, public.sys_ledger(case when p_mode = 'cash' then 'cash' else 'bank' end), p_amount),
    (v_id, public.sys_ledger('customer_advances'), -p_amount);
  insert into sale_order_advance (voucher_id, order_id, amount, mode) values (v_id, p_order, p_amount, p_mode);
end $$;

create or replace function public.save_order(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o sale_order; v_id uuid := gen_random_uuid(); v_kind text := p->>'kind'; v_no text; f financial_year; l jsonb; v record;
        v_qty integer; v_unit bigint; v_gross bigint := 0; v_list bigint := 0; v_disc bigint := greatest(coalesce((p->>'discount')::bigint, 0), 0);
        v_total bigint; v_cust uuid; v_adv bigint := coalesce((p#>>'{advance,amount}')::bigint, 0); v_pct numeric; v_br uuid;
        v_mobile text := nullif(regexp_replace(coalesce(p#>>'{customer,mobile}',''), '\D', '', 'g'), '');
begin
  if not public.is_active_user() then raise exception 'Not allowed'; end if;
  select * into o from sale_order where client_uuid = (p->>'client_uuid')::uuid;
  if o.id is not null then return jsonb_build_object('id', o.id, 'order_no', o.order_no, 'existing', true); end if;
  if v_kind is null or v_kind not in ('booking','estimate') then raise exception 'Choose booking or estimate'; end if;
  if v_kind = 'booking' and v_mobile is null then raise exception 'A booking needs the customer mobile number'; end if;
  if v_kind = 'booking' and nullif(p->>'need_by','') is null then raise exception 'Choose the date the customer needs it'; end if;
  if v_mobile is not null and v_mobile !~ '^[6-9][0-9]{9}$' then raise exception 'Mobile number must be 10 digits'; end if;
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add the items first'; end if;
  if v_adv < 0 or (v_adv > 0 and v_kind <> 'booking') then raise exception 'Wrong advance amount'; end if;
  if nullif(p->>'staff_id','') is null or not exists (select 1 from staff where id = (p->>'staff_id')::uuid and is_active) then
    raise exception 'Choose the staff member who served the customer'; end if;

  for l in select * from jsonb_array_elements(p->'lines') loop
    v_qty := (l->>'qty')::int; v_unit := (l->>'unit_price')::bigint;
    select c.* into v from catalogue c where c.variant_id = (l->>'variant_id')::uuid;
    if v.variant_id is null then raise exception 'Item not found'; end if;
    if v_qty is null or v_qty not between 1 and 999 then raise exception 'Wrong quantity'; end if;
    if v_unit is null or v_unit < 0 or v_unit > v.mrp_paise then raise exception 'Price for % must be between 0 and MRP', v.sku; end if;
    v_gross := v_gross + v_unit * v_qty; v_list := v_list + v.price_paise * v_qty;
  end loop;
  if v_disc > v_gross then raise exception 'Bill discount is more than the items sold'; end if;
  if not public.is_owner() and v_list > 0 then
    select coalesce((value #>> '{}')::numeric, 10) into v_pct from setting where key = 'cashier_max_discount_pct';
    if (v_list - (v_gross - v_disc)) * 100.0 / v_list > coalesce(v_pct, 10) + 0.001 then
      raise exception 'Discount is more than the % %% allowed. Ask the owner.', coalesce(v_pct, 10); end if;
  end if;
  v_total := round((v_gross - v_disc) / 100.0) * 100;
  if v_adv > v_total then raise exception 'The advance is more than the total'; end if;

  if v_mobile is not null then
    insert into customer (mobile, name) values (v_mobile, nullif(trim(p#>>'{customer,name}'),''))
    on conflict (mobile) do update set name = coalesce(nullif(trim(excluded.name),''), customer.name) returning id into v_cust;
  end if;

  select * into f from financial_year where is_current;
  if f.id is null then raise exception 'No current financial year'; end if;
  insert into doc_series (doc_type, fy_id, prefix)
  values (upper(v_kind), f.id, case v_kind when 'booking' then 'BK' else 'EST' end || '/' || f.label || '/') on conflict do nothing;
  v_no := public.next_series_no(upper(v_kind));
  v_br := coalesce((select branch_id from counter where id = nullif(p->>'counter_id','')::uuid), public.work_branch());

  insert into sale_order (id, client_uuid, order_no, kind, branch_id, customer_id, staff_id, need_by, discount, total, note)
  values (v_id, (p->>'client_uuid')::uuid, v_no, v_kind, v_br, v_cust, (p->>'staff_id')::uuid, nullif(p->>'need_by','')::date, v_disc, v_total,
          nullif(trim(p->>'note'),''));
  insert into sale_order_line (order_id, variant_id, sku, description, qty, mrp, unit_price)
  select v_id, c.variant_id, c.sku, trim(concat_ws(' ', c.brand, c.product_name, nullif(concat_ws(' / ', nullif(c.size,''), c.colour), ''))),
         (x->>'qty')::int, c.mrp_paise, (x->>'unit_price')::bigint
    from jsonb_array_elements(p->'lines') with ordinality e(x, n) join catalogue c on c.variant_id = (x->>'variant_id')::uuid order by n;
  if v_adv > 0 then perform public.post_order_advance(v_id, v_adv, p#>>'{advance,mode}'); end if;
  return jsonb_build_object('id', v_id, 'order_no', v_no, 'existing', false);
end $$;

create or replace function public.add_order_advance(p_order uuid, p_amount bigint, p_mode text) returns bigint
language plpgsql security definer set search_path = public as $$
declare o sale_order;
begin
  if not public.is_active_user() then raise exception 'Not allowed'; end if;
  select * into o from sale_order where id = p_order for update;
  if o.id is null or o.kind <> 'booking' or o.status <> 'open' then raise exception 'This booking is not open'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter the amount'; end if;
  if public.order_advance_left(o.id) + p_amount > o.total then raise exception 'The advance is more than the total'; end if;
  perform public.post_order_advance(o.id, p_amount, p_mode);
  return public.order_advance_left(o.id);
end $$;

-- Cancel an open booking / estimate, and give back whatever advance is left (also what is left after billing).
-- Money going back to a customer is for the owner only.
create or replace function public.close_order(p_order uuid, p_reason text, p_refund_mode text default null) returns void
language plpgsql security definer set search_path = public as $$
declare o sale_order; v_left bigint;
begin
  if not public.is_active_user() then raise exception 'Not allowed'; end if;
  select * into o from sale_order where id = p_order for update;
  if o.id is null then raise exception 'Booking not found'; end if;
  v_left := public.order_advance_left(o.id);
  if o.status <> 'open' and v_left <= 0 then raise exception 'Nothing to do: this one is already %', o.status; end if;
  if v_left > 0 and not public.is_owner() then raise exception 'Only the owner can give back an advance'; end if;
  if o.status = 'open' then
    if coalesce(trim(p_reason),'') = '' then raise exception 'Give a reason'; end if;
    update sale_order set status = 'cancelled', cancel_reason = trim(p_reason) where id = o.id;
  end if;
  if v_left > 0 then perform public.post_order_advance(o.id, -v_left, p_refund_mode); end if;
end $$;

-- pieces kept aside for open bookings (shown at billing)
create or replace function public.booked_pieces() returns table (variant_id uuid, qty bigint)
language sql stable security definer set search_path = public as $$
  select l.variant_id, sum(l.qty) from sale_order_line l join sale_order o on o.id = l.order_id
   where o.kind = 'booking' and o.status = 'open' and public.is_active_user() group by l.variant_id
$$;

-- ---------------------------------------------------------
-- 3b. "advance" as a payment on the bill
-- ---------------------------------------------------------
alter table public.sale_payment drop constraint sale_payment_mode_check;
alter table public.sale_payment add constraint sale_payment_mode_check check (mode in
  ('cash','upi','card','credit','staff_credit','credit_note','credit_note_issued','points','marketplace','advance'));

create or replace function public.use_order_advance(p_no text, p_amount bigint, p_customer uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o sale_order;
begin
  select * into o from sale_order where order_no = p_no for update;
  if o.id is null or o.kind <> 'booking' or o.status <> 'open' then raise exception 'Booking % is not open', p_no; end if;
  if o.customer_id is distinct from p_customer then raise exception 'The advance belongs to another customer'; end if;
  if public.order_advance_left(o.id) < p_amount then raise exception 'The advance on % is less than that', p_no; end if;
end $$;

do $$ declare d text; begin
  select pg_get_functiondef('public.create_sale(jsonb)'::regprocedure) into d;
  if position('use_order_advance' in d) = 0 then
    d := replace(d, '''points'',''marketplace'') then raise exception ''Unknown payment type''; end if;',
      '''points'',''marketplace'',''advance'') then raise exception ''Unknown payment type''; end if;
      if pay->>''mode'' = ''advance'' then perform public.use_order_advance(pay->>''ref'', (pay->>''amount'')::bigint, cust_id); end if;');
    if position('use_order_advance' in d) = 0 then raise exception 'Could not patch create_sale'; end if;
    execute d;
  end if;
  d := pg_get_viewdef('public.ledger_entry'::regclass, true);
  if position('customer_advances' in d) = 0 then
    d := replace(d, 'WHEN ''points''::text THEN ''loyalty_points''::text', 'WHEN ''points''::text THEN ''loyalty_points''::text WHEN ''advance''::text THEN ''customer_advances''::text');
    if position('customer_advances' in d) = 0 then raise exception 'Could not patch ledger_entry'; end if;
    execute 'create or replace view public.ledger_entry with (security_invoker = true) as ' || d;
  end if;
end $$;

-- ---------------------------------------------------------
-- 2. Exchange against the original bill
-- ---------------------------------------------------------
create index if not exists sale_line_return_idx on public.sale_line (return_of_bill) where return_of_bill is not null;

create or replace function public.returned_pieces(p_bill_no text, p_variant uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(-sum(l.qty), 0) from sale_line l join sale_bill b on b.id = l.bill_id
   where l.return_of_bill = p_bill_no and l.variant_id = p_variant and l.qty < 0 and b.status = 'final'
$$;

-- what was sold on a bill, what was really paid per piece, and how many can still come back
create or replace function public.bill_for_return(p_bill_no text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare b sale_bill;
begin
  if not public.is_active_user() then raise exception 'Not allowed'; end if;
  select * into b from sale_bill where bill_no = upper(trim(p_bill_no));
  if b.id is null then raise exception 'Bill % not found', p_bill_no; end if;
  if b.status <> 'final' then raise exception 'Bill % was cancelled', b.bill_no; end if;
  return jsonb_build_object('bill_no', b.bill_no, 'bill_date', b.bill_date, 'days', (now() at time zone 'Asia/Kolkata')::date - b.bill_date,
    'buyer_gstin', b.buyer_gstin, 'buyer_name', b.buyer_name, 'buyer_address', b.buyer_address,
    'customer', (select jsonb_build_object('mobile', mobile, 'name', name) from customer where id = b.customer_id),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('variant_id', x.variant_id, 'sku', x.sku, 'description', x.description, 'sold', x.sold,
                       'paid', x.paid, 'left', greatest(x.sold - public.returned_pieces(b.bill_no, x.variant_id), 0)) order by x.n), '[]')
                from (select variant_id, min(sku) sku, min(description) description, sum(qty) sold, floor(sum(line_total)::numeric / sum(qty))::bigint paid, min(line_no) n
                        from sale_line where bill_id = b.id and qty > 0 group by variant_id) x));
end $$;

-- a bill cannot be cancelled once its items came back on another bill; cancelling a booking's bill opens the booking again
create or replace function public.before_bill_void() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_other text;
begin
  if old.status = 'final' and new.status = 'void' then
    select b.bill_no into v_other from sale_line l join sale_bill b on b.id = l.bill_id
     where l.return_of_bill = new.bill_no and b.status = 'final' limit 1;
    if v_other is not null then raise exception 'Items of this bill were exchanged on %. Cancel that bill first.', v_other; end if;
    update sale_order set status = 'open', sale_bill_id = null where sale_bill_id = new.id;
  end if;
  return new;
end $$;
create trigger t_before_bill_void before update of status on public.sale_bill for each row execute function public.before_bill_void();

-- ---------------------------------------------------------
-- create_sale_v2: the new checks, then create_sale()
-- ---------------------------------------------------------
create or replace function public.create_sale_v2(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare res jsonb; r record; b sale_bill; o sale_order; v_gstin text := nullif(upper(trim(coalesce(p#>>'{buyer,gstin}',''))), '');
        v_sold integer; v_ret integer; v_paid bigint; v_had bigint; v_lines jsonb;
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
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p->'payments','[]')) x where x->>'mode' = 'advance' and x->>'ref' is distinct from o.order_no) then
    raise exception 'Open the booking and press Make bill to use its advance'; end if;

  res := public.create_sale(p);
  if v_gstin is not null then
    update sale_bill set buyer_gstin = v_gstin, buyer_name = trim(p#>>'{buyer,name}'), buyer_address = nullif(trim(p#>>'{buyer,address}'),'')
     where id = (res->>'id')::uuid;
  end if;
  if o.id is not null then update sale_order set status = 'billed', sale_bill_id = (res->>'id')::uuid where id = o.id; end if;
  return res;
end $$;

-- ---------------------------------------------------------
-- 4. Day close
-- ---------------------------------------------------------
create table public.day_close (
  id          uuid primary key default gen_random_uuid(),
  branch_id   uuid not null references public.branch(id),
  from_date   date not null,                 -- the day after the last close, so a missed day is not lost
  close_date  date not null,
  opening     bigint not null,
  cash_sales  bigint not null,
  other_in    bigint not null,
  paid_out    bigint not null,
  expected    bigint not null,
  counted     bigint not null check (counted >= 0),
  difference  bigint not null,               -- counted − expected: below 0 = short
  taken       bigint not null default 0,     -- to the bank / home
  left_in     bigint not null,               -- stays in the drawer for tomorrow
  notes       jsonb not null default '{}',   -- how many of each note; "coins" in rupees
  remark      text,
  closed_by   uuid default auth.uid(),
  closed_at   timestamptz not null default now(),
  unique (branch_id, close_date),
  check (taken >= 0 and left_in >= 0 and close_date >= from_date)
);
alter table public.day_close enable row level security;
create policy day_close_owner_read on public.day_close for select to authenticated using (public.is_owner());
create trigger a_day_close after insert or update or delete on public.day_close for each row execute function public.write_audit();

-- drawer cash between two days. Cash ↔ bank transfers (contra) are the "taken" amount, so they are left out here.
-- Vouchers and supplier payments have no branch: they belong to the main shop's drawer.
create or replace function public.drawer_flow(p_branch uuid, p_from date, p_to date, out cash_sales bigint, out other_in bigint, out paid_out bigint)
language sql stable security definer set search_path = public as $$
  with v as (select vl.amount from voucher v join voucher_line vl on vl.voucher_id = v.id
              where v.status = 'final' and v.vtype <> 'CONTRA' and v.vdate between p_from and p_to
                and vl.ledger_id = public.sys_ledger('cash') and p_branch = public.main_branch())
  select coalesce((select sum(p.amount) from sale_payment p join sale_bill b on b.id = p.bill_id
                    where p.mode = 'cash' and b.status = 'final' and b.branch_id = p_branch and b.bill_date between p_from and p_to), 0)::bigint,
         coalesce((select sum(amount) from v where amount > 0), 0)::bigint,
         (coalesce((select -sum(amount) from v where amount < 0), 0)
          + coalesce((select sum(amount) from supplier_payment where status = 'final' and mode = 'cash' and pay_date between p_from and p_to
                        and p_branch = public.main_branch()), 0))::bigint
$$;

-- internal: figures for closing p_day (opening is null before the very first close)
create or replace function public.drawer_figures(p_branch uuid, p_day date, out from_date date, out opening bigint, out cash_sales bigint, out other_in bigint, out paid_out bigint)
language plpgsql stable security definer set search_path = public as $$
declare d day_close; x record;
begin
  select * into d from day_close c where c.branch_id = p_branch and c.close_date < p_day order by c.close_date desc limit 1;
  from_date := coalesce(d.close_date + 1, p_day);
  if d.id is not null then
    -- anything billed or changed after that close moves into the next opening cash
    select * into x from public.drawer_flow(p_branch, d.from_date, d.close_date);
    opening := d.left_in + (x.cash_sales + x.other_in - x.paid_out) - (d.cash_sales + d.other_in - d.paid_out);
  end if;
  select f.cash_sales, f.other_in, f.paid_out into cash_sales, other_in, paid_out from public.drawer_flow(p_branch, from_date, p_day) f;
end $$;

-- What the screen may show. A cashier counts first and sees the expected cash only after closing.
create or replace function public.day_status(p_day date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_today date := (now() at time zone 'Asia/Kolkata')::date; v_day date := coalesce(p_day, v_today); v_br uuid := public.work_branch(); d day_close; f record; res jsonb;
begin
  if not public.is_active_user() then raise exception 'Not allowed'; end if;
  if not public.is_owner() then v_day := v_today; end if;
  select * into d from day_close where branch_id = v_br and close_date = v_day;
  select * into f from public.drawer_figures(v_br, v_day);
  res := jsonb_build_object('day', v_day, 'first_time', f.opening is null, 'from_date', f.from_date,
    'closed', case when d.id is null then null else to_jsonb(d) || jsonb_build_object('by', (select full_name from app_user where id = d.closed_by)) end);
  if public.is_owner() then
    res := res || jsonb_build_object('opening', f.opening, 'cash_sales', f.cash_sales, 'other_in', f.other_in, 'paid_out', f.paid_out);
  end if;
  return res;
end $$;

create or replace function public.close_day(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_today date := (now() at time zone 'Asia/Kolkata')::date; v_day date := coalesce(nullif(p->>'day','')::date, v_today); v_br uuid := public.work_branch();
        f record; v_open bigint; v_exp bigint; v_cnt bigint := 0; k text; v_n numeric; v_taken bigint := coalesce((p->>'taken')::bigint, 0); d day_close;
begin
  if not public.is_active_user() then raise exception 'Not allowed'; end if;
  perform pg_advisory_xact_lock(hashtext('day_close' || v_br::text));
  if v_day > v_today then raise exception 'That day has not come yet'; end if;
  if not public.is_owner() then
    if v_day <> v_today then raise exception 'Only the owner can close another day'; end if;
    if exists (select 1 from day_close where branch_id = v_br and close_date = v_day) then raise exception 'Today is already closed. Ask the owner to change it.'; end if;
  end if;
  if exists (select 1 from day_close where branch_id = v_br and close_date > v_day) then raise exception 'A later day is already closed'; end if;

  for k, v_n in select key, value::numeric from jsonb_each_text(coalesce(p->'notes','{}')) loop
    if k not in ('500','200','100','50','20','10','coins') or v_n < 0 or v_n <> trunc(v_n) then raise exception 'Check the count of %', k; end if;
    v_cnt := v_cnt + (v_n * (case when k = 'coins' then 1 else k::int end) * 100)::bigint;
  end loop;

  select * into f from public.drawer_figures(v_br, v_day);
  v_open := coalesce(f.opening, (p->>'opening')::bigint);
  if v_open is null or (f.opening is null and v_open < 0) then raise exception 'Enter the cash that was in the drawer when the shop opened'; end if;
  if v_taken < 0 or v_taken > v_cnt then raise exception 'Cash taken out cannot be more than the cash counted'; end if;
  v_exp := v_open + f.cash_sales + f.other_in - f.paid_out;
  insert into day_close as c (branch_id, from_date, close_date, opening, cash_sales, other_in, paid_out, expected, counted, difference, taken, left_in, notes, remark)
  values (v_br, f.from_date, v_day, v_open, f.cash_sales, f.other_in, f.paid_out, v_exp, v_cnt, v_cnt - v_exp, v_taken, v_cnt - v_taken,
          coalesce(p->'notes','{}'), nullif(trim(p->>'remark'),''))
  on conflict (branch_id, close_date) do update set from_date = excluded.from_date, opening = excluded.opening, cash_sales = excluded.cash_sales,
     other_in = excluded.other_in, paid_out = excluded.paid_out, expected = excluded.expected, counted = excluded.counted, difference = excluded.difference,
     taken = excluded.taken, left_in = excluded.left_in, notes = excluded.notes, remark = excluded.remark, closed_by = auth.uid(), closed_at = now()
  returning * into d;
  return to_jsonb(d);
end $$;

-- ---------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------
do $$ declare f text; begin
  foreach f in array array['order_advance_left(uuid)','post_order_advance(uuid, bigint, text)','use_order_advance(text, bigint, uuid)','returned_pieces(text, uuid)',
                           'before_bill_void()','drawer_flow(uuid, date, date)','drawer_figures(uuid, date)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['save_order(jsonb)','add_order_advance(uuid, bigint, text)','close_order(uuid, text, text)','booked_pieces()','bill_for_return(text)',
                           'create_sale_v2(jsonb)','day_status(date)','close_day(jsonb)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- list for the Bookings page, with the advance still held
create or replace function public.order_list(p_status text default 'open') returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_active_user() then raise exception 'Not allowed'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(o) || jsonb_build_object('advance_left', public.order_advance_left(o.id),
            'customer', (select jsonb_build_object('name', c.name, 'mobile', c.mobile) from customer c where c.id = o.customer_id),
            'staff', (select s.name from staff s where s.id = o.staff_id), 'bill_no', (select b.bill_no from sale_bill b where b.id = o.sale_bill_id),
            'lines', (select jsonb_agg(to_jsonb(l) order by l.id) from sale_order_line l where l.order_id = o.id))
            order by case when p_status = 'open' then o.need_by end nulls last, o.created_at desc), '[]')
            from (select * from sale_order where status = p_status order by created_at desc limit 300) o);
end $$;
revoke execute on function public.order_list(text) from public, anon;
grant execute on function public.order_list(text) to authenticated;
