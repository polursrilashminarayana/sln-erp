-- SLN ERP · Phase 3 · Billing (POS)
-- Sales staff, customers, sale bills, lines, payments, credit notes (exchange-only policy),
-- create_sale(): the server recalculates every amount and GST, checks limits, numbers the bill, moves stock.

-- ---------- Sales staff (the person who served the customer; not necessarily a login) ----------
create table public.staff (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  phone       text,
  is_active   boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------- Customers ----------
create table public.customer (
  id          uuid primary key default gen_random_uuid(),
  mobile      text not null unique check (mobile ~ '^[6-9][0-9]{9}$'),
  name        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------- Bills ----------
create table public.sale_bill (
  id               uuid primary key default gen_random_uuid(),
  client_uuid      uuid not null unique,              -- from the device; makes offline re-sends safe
  bill_no          text not null unique,
  fy_id            uuid not null references public.financial_year(id),
  branch_id        uuid not null references public.branch(id),
  counter_id       uuid not null references public.counter(id),
  bill_date        date not null,
  billed_at        timestamptz not null,               -- time on the device when billed
  synced_at        timestamptz not null default now(),
  cashier_id       uuid not null default auth.uid(),
  staff_id         uuid not null references public.staff(id),
  customer_id      uuid references public.customer(id),
  items_qty        integer not null,                    -- pieces sold minus pieces returned
  mrp_total        bigint not null,                     -- MRP value of pieces sold
  gross_total      bigint not null,                     -- selling-price value before bill discount (returns negative)
  bill_discount    bigint not null default 0,
  taxable_total    bigint not null,
  cgst_total       bigint not null,
  sgst_total       bigint not null,
  round_off        bigint not null,
  net_total        bigint not null,                     -- amount paid (negative = credit note issued)
  status           text not null default 'final' check (status in ('final','void')),
  void_reason      text,
  voided_at        timestamptz,
  voided_by        uuid,
  renumbered_from  text,                                -- offline number that was already taken
  note             text
);
create index sale_bill_date_idx on public.sale_bill (bill_date desc, counter_id);
create index sale_bill_customer_idx on public.sale_bill (customer_id);

create table public.sale_line (
  id            bigint generated always as identity primary key,
  bill_id       uuid not null references public.sale_bill(id) on delete cascade,
  line_no       integer not null,
  variant_id    uuid not null references public.product_variant(id),
  sku           text not null,
  description   text not null,                         -- brand + name + size + colour at the time of sale
  hsn_code      text,
  qty           integer not null check (qty <> 0),     -- negative = returned (exchange)
  mrp           bigint not null,                       -- per piece
  list_price    bigint not null,                       -- catalogue selling price per piece
  unit_price    bigint not null,                       -- charged per piece before bill discount
  bill_disc     bigint not null default 0,             -- share of bill discount on this line
  line_total    bigint not null,                       -- unit_price*qty - bill_disc (incl. GST)
  gst_rate      numeric(5,2) not null,
  taxable       bigint not null,
  cgst          bigint not null,
  sgst          bigint not null,
  return_of_bill text,                                 -- original bill no for a returned piece (optional)
  unique (bill_id, line_no)
);
create index sale_line_variant_idx on public.sale_line (variant_id);

create table public.sale_payment (
  id              bigint generated always as identity primary key,
  bill_id         uuid not null references public.sale_bill(id) on delete cascade,
  mode            text not null check (mode in ('cash','upi','card','credit','staff_credit','credit_note','credit_note_issued')),
  amount          bigint not null,
  ref             text,
  staff_id        uuid references public.staff(id),     -- for staff_credit: who will pay from salary
  credit_note_id  uuid
);
create index sale_payment_bill_idx on public.sale_payment (bill_id);

-- Credit notes: exchange-only policy, no cash refunds
create table public.credit_note (
  id           uuid primary key default gen_random_uuid(),
  cn_no        text not null unique,
  counter_id   uuid not null references public.counter(id),
  customer_id  uuid references public.customer(id),
  from_bill_id uuid not null references public.sale_bill(id),
  amount       bigint not null check (amount > 0),
  balance      bigint not null check (balance >= 0),
  status       text not null default 'open' check (status in ('open','used','void')),
  created_at   timestamptz not null default now(),
  check (balance <= amount)
);

alter table public.sale_payment add constraint sale_payment_cn_fk foreign key (credit_note_id) references public.credit_note(id);

-- ---------- Triggers ----------
create trigger t_staff_touch    before update on public.staff    for each row execute function public.touch_updated_at();
create trigger t_customer_touch before update on public.customer for each row execute function public.touch_updated_at();
create trigger a_staff    after insert or update or delete on public.staff    for each row execute function public.write_audit();
create trigger a_customer after insert or update or delete on public.customer for each row execute function public.write_audit();
create trigger a_sale_bill_void after update on public.sale_bill for each row when (old.status is distinct from new.status) execute function public.write_audit();
create trigger a_sale_bill_del after delete on public.sale_bill for each row execute function public.write_audit();

-- ---------- RLS: everyone working can read; writes only through the functions below ----------
alter table public.staff        enable row level security;
alter table public.customer     enable row level security;
alter table public.sale_bill    enable row level security;
alter table public.sale_line    enable row level security;
alter table public.sale_payment enable row level security;
alter table public.credit_note  enable row level security;

create policy staff_read  on public.staff for select to authenticated using (public.is_active_user());
create policy staff_write on public.staff for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy customer_read  on public.customer for select to authenticated using (public.is_active_user());
create policy customer_owner on public.customer for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy bill_read on public.sale_bill    for select to authenticated using (public.is_active_user());
create policy line_read on public.sale_line    for select to authenticated using (public.is_active_user());
create policy pay_read  on public.sale_payment for select to authenticated using (public.is_active_user());
create policy cn_read   on public.credit_note  for select to authenticated using (public.is_active_user());

-- ---------- Settings ----------
insert into public.setting (key, value, owner_only) values
  ('cashier_max_discount_pct', '10', false),
  ('upi_id', '""', false),
  ('upi_name', '"Sri Lashmi Narayana"', false)
on conflict (key) do nothing;

-- =========================================================
-- GST rate for one piece's GST-inclusive value (same rule as web/src/lib/gst.ts)
-- =========================================================
create or replace function public.gst_rate_for(p_incl_per_piece numeric, p_rule uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select case
    when r.id is null then 0
    when r.rate_high is null or r.threshold_paise is null then r.rate_low
    when round(abs(p_incl_per_piece) * 100 / (100 + r.rate_low)) > r.threshold_paise then r.rate_high
    else r.rate_low end
  from (select 1) x left join public.tax_rule r on r.id = p_rule
$$;

-- =========================================================
-- create_sale(payload) -> {id, bill_no, renumbered_from, net_total, credit_note_no, existing}
-- =========================================================
create or replace function public.create_sale(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me            public.app_user;
  ctr           public.counter;
  fy            public.financial_year;
  existing      public.sale_bill;
  bill_id       uuid := gen_random_uuid();
  billed_at     timestamptz := coalesce(nullif(p->>'billed_at','')::timestamptz, now());
  bdate         date;
  cust_id       uuid;
  v_mobile      text := nullif(regexp_replace(coalesce(p#>>'{customer,mobile}',''), '\D', '', 'g'), '');
  l             jsonb;
  v             record;
  i             integer := 0;
  n_lines       integer;
  qty           integer;
  unit          bigint;
  bill_disc     bigint := greatest(coalesce((p->>'bill_discount_paise')::bigint, 0), 0);
  sale_gross    bigint := 0;           -- selling-price value of sold pieces (before bill discount)
  list_value    bigint := 0;           -- catalogue price value of sold pieces
  alloc_left    bigint;
  alloc         bigint;
  line_tot      bigint;
  rate          numeric;
  taxable       bigint;
  gst           bigint;
  half          bigint;
  t_items       integer := 0;
  t_mrp         bigint := 0;
  t_gross       bigint := 0;
  t_taxable     bigint := 0;
  t_cgst        bigint := 0;
  t_sgst        bigint := 0;
  total         bigint := 0;
  rounded       bigint;
  pay           jsonb;
  pay_sum       bigint := 0;
  max_pct       numeric;
  proposed      text := nullif(trim(coalesce(p->>'bill_no','')), '');
  prefix        text;
  final_no      text;
  renum         text;
  pnum          integer;
  cn            public.credit_note;
  v_cn_no       text;
  last_sale_idx integer := 0;
begin
  select * into me from app_user where id = auth.uid() and is_active;
  if me.id is null then raise exception 'Not allowed'; end if;

  -- same bill sent again (offline retry) -> return what was saved
  select * into existing from sale_bill where client_uuid = (p->>'client_uuid')::uuid;
  if existing.id is not null then
    return jsonb_build_object('id', existing.id, 'bill_no', existing.bill_no, 'renumbered_from', existing.renumbered_from,
      'net_total', existing.net_total, 'existing', true,
      'credit_note_no', (select c2.cn_no from credit_note c2 where c2.from_bill_id = existing.id limit 1));
  end if;

  select * into ctr from counter where id = (p->>'counter_id')::uuid and is_active;
  if ctr.id is null then raise exception 'Choose an active counter'; end if;
  select * into fy from financial_year where is_current;
  if fy.id is null then raise exception 'No current financial year'; end if;

  -- bill date in shop time; a device clock far off is not trusted
  if billed_at > now() + interval '10 minutes' or billed_at < now() - interval '7 days' then billed_at := now(); end if;
  bdate := (billed_at at time zone 'Asia/Kolkata')::date;
  if bdate not between fy.start_date and fy.end_date then bdate := (now() at time zone 'Asia/Kolkata')::date; end if;
  if public.is_date_locked(bdate) then raise exception 'Books are locked for %', bdate; end if;

  if nullif(p->>'staff_id','') is null or not exists (select 1 from staff where id = (p->>'staff_id')::uuid and is_active) then
    raise exception 'Choose the staff member who served the customer';
  end if;

  if v_mobile is not null then
    if v_mobile !~ '^[6-9][0-9]{9}$' then raise exception 'Mobile number must be 10 digits'; end if;
    insert into customer (mobile, name) values (v_mobile, nullif(trim(p#>>'{customer,name}'),''))
    on conflict (mobile) do update set name = coalesce(nullif(trim(excluded.name),''), customer.name)
    returning id into cust_id;
  end if;

  n_lines := jsonb_array_length(coalesce(p->'lines','[]'));
  if n_lines = 0 then raise exception 'The bill has no items'; end if;

  -- pass 1: check lines, value of sold pieces
  for l in select * from jsonb_array_elements(p->'lines') loop
    qty := (l->>'qty')::int; unit := (l->>'unit_price')::bigint;
    if qty is null or qty = 0 or abs(qty) > 999 then raise exception 'Wrong quantity'; end if;
    select c.* into v from catalogue c where c.variant_id = (l->>'variant_id')::uuid;
    if v.variant_id is null then raise exception 'Item not found'; end if;
    if unit is null or unit < 0 or unit > v.mrp_paise then raise exception 'Price for % must be between 0 and MRP', v.sku; end if;
    if qty > 0 then
      sale_gross := sale_gross + unit * qty;
      list_value := list_value + v.price_paise * qty;
    end if;
  end loop;
  if bill_disc > sale_gross then raise exception 'Bill discount is more than the items sold'; end if;

  -- discount limit for cashiers: everything below the catalogue price, as % of catalogue value
  if me.role <> 'owner' and list_value > 0 then
    select coalesce((value #>> '{}')::numeric, 10) into max_pct from setting where key = 'cashier_max_discount_pct';
    if (list_value - (sale_gross - bill_disc)) * 100.0 / list_value > coalesce(max_pct, 10) + 0.001 then
      raise exception 'Discount is more than the % %% allowed. Ask the owner.', coalesce(max_pct, 10);
    end if;
  end if;

  -- index of the last sold line (takes the rounding remainder of the bill discount)
  select max(ord) into last_sale_idx from jsonb_array_elements(p->'lines') with ordinality e(x, ord) where (x->>'qty')::int > 0;

  -- pass 2: write lines
  alloc_left := bill_disc;
  insert into sale_bill (id, client_uuid, bill_no, fy_id, branch_id, counter_id, bill_date, billed_at, staff_id, customer_id,
                         items_qty, mrp_total, gross_total, bill_discount, taxable_total, cgst_total, sgst_total, round_off, net_total, note)
  values (bill_id, (p->>'client_uuid')::uuid, 'PENDING-' || bill_id, fy.id, ctr.branch_id, ctr.id, bdate, billed_at,
          (p->>'staff_id')::uuid, cust_id, 0, 0, 0, bill_disc, 0, 0, 0, 0, 0, nullif(p->>'note',''));

  for l in select * from jsonb_array_elements(p->'lines') loop
    i := i + 1;
    qty := (l->>'qty')::int; unit := (l->>'unit_price')::bigint;
    select c.* into v from catalogue c where c.variant_id = (l->>'variant_id')::uuid;
    alloc := 0;
    if qty > 0 and bill_disc > 0 then
      alloc := case when i = last_sale_idx then alloc_left else floor(bill_disc::numeric * unit * qty / sale_gross)::bigint end;
      alloc := least(alloc, alloc_left, unit * qty);
      alloc_left := alloc_left - alloc;
    end if;
    line_tot := unit * qty - alloc;
    rate := public.gst_rate_for(line_tot::numeric / abs(qty), v.tax_rule_id);
    taxable := round(line_tot::numeric * 100 / (100 + rate));
    gst := line_tot - taxable;
    half := sign(gst) * floor(abs(gst) / 2.0);
    insert into sale_line (bill_id, line_no, variant_id, sku, description, hsn_code, qty, mrp, list_price, unit_price,
                           bill_disc, line_total, gst_rate, taxable, cgst, sgst, return_of_bill)
    values (bill_id, i, v.variant_id, v.sku,
            trim(concat_ws(' ', v.brand, v.product_name, nullif(concat_ws(' / ', nullif(v.size,''), v.colour), ''))),
            v.hsn_code, qty, v.mrp_paise, v.price_paise, unit, alloc, line_tot, rate, taxable, half, gst - half,
            nullif(l->>'return_of_bill',''));
    insert into stock_ledger (variant_id, branch_id, qty, kind, ref_type, ref_id, note)
    values (v.variant_id, ctr.branch_id, -qty, case when qty > 0 then 'SALE' else 'EXCHANGE_IN' end, 'sale_bill', bill_id::text, null);
    t_items := t_items + qty;
    if qty > 0 then t_mrp := t_mrp + v.mrp_paise * qty; end if;
    t_gross := t_gross + unit * qty;
    t_taxable := t_taxable + taxable; t_cgst := t_cgst + half; t_sgst := t_sgst + (gst - half);
    total := total + line_tot;
  end loop;

  rounded := round(total / 100.0) * 100;

  -- payments must match the rounded total
  if rounded > 0 then
    for pay in select * from jsonb_array_elements(coalesce(p->'payments','[]')) loop
      if (pay->>'amount')::bigint is null or (pay->>'amount')::bigint <= 0 then raise exception 'Payment amounts must be more than 0'; end if;
      if pay->>'mode' not in ('cash','upi','card','credit','staff_credit','credit_note') then raise exception 'Unknown payment type'; end if;
      if pay->>'mode' = 'credit' and cust_id is null then raise exception 'Credit sale needs the customer mobile number'; end if;
      if pay->>'mode' = 'staff_credit' and not exists (select 1 from staff where id = nullif(pay->>'staff_id','')::uuid) then
        raise exception 'Choose the staff member for staff credit';
      end if;
      cn := null;
      if pay->>'mode' = 'credit_note' then
        select * into cn from credit_note c3 where upper(c3.cn_no) = upper(trim(pay->>'ref')) and status = 'open' for update;
        if cn.id is null then raise exception 'Credit note % not found or already used', pay->>'ref'; end if;
        if cn.balance < (pay->>'amount')::bigint then raise exception 'Credit note % has only %', cn.cn_no, cn.balance; end if;
        update credit_note set balance = balance - (pay->>'amount')::bigint,
               status = case when balance - (pay->>'amount')::bigint = 0 then 'used' else 'open' end where id = cn.id;
      end if;
      insert into sale_payment (bill_id, mode, amount, ref, staff_id, credit_note_id)
      values (bill_id, pay->>'mode', (pay->>'amount')::bigint, nullif(pay->>'ref',''), nullif(pay->>'staff_id','')::uuid, cn.id);
      pay_sum := pay_sum + (pay->>'amount')::bigint;
    end loop;
    if pay_sum <> rounded then raise exception 'Payments (%) do not match the bill total (%)', pay_sum, rounded; end if;
  elsif jsonb_array_length(coalesce(p->'payments','[]')) > 0 then
    raise exception 'Nothing to pay on this bill';
  end if;

  -- bill number: keep the device's number when it is free, else take the next one
  select ns.prefix into prefix from number_series ns where ns.counter_id = ctr.id and ns.fy_id = fy.id and ns.doc_type = 'SALE';
  if prefix is null then raise exception 'No bill number series for this counter'; end if;
  if proposed is not null and proposed like prefix || '%' and substr(proposed, length(prefix) + 1) ~ '^[0-9]{1,8}$'
     and not exists (select 1 from sale_bill where bill_no = proposed) then
    final_no := proposed;
    pnum := substr(proposed, length(prefix) + 1)::int;
    update number_series set next_no = greatest(next_no, pnum + 1) where counter_id = ctr.id and fy_id = fy.id and doc_type = 'SALE';
  else
    final_no := public.next_doc_number(ctr.id, 'SALE');
    renum := proposed;
  end if;

  update sale_bill set bill_no = final_no, renumbered_from = renum, items_qty = t_items, mrp_total = t_mrp, gross_total = t_gross,
         taxable_total = t_taxable, cgst_total = t_cgst, sgst_total = t_sgst, round_off = rounded - total, net_total = rounded
   where id = bill_id;

  -- returns worth more than the new items -> credit note for the difference
  if rounded < 0 then
    v_cn_no := public.next_doc_number(ctr.id, 'CREDIT_NOTE');
    insert into credit_note (cn_no, counter_id, customer_id, from_bill_id, amount, balance)
    values (v_cn_no, ctr.id, cust_id, bill_id, -rounded, -rounded) returning * into cn;
    insert into sale_payment (bill_id, mode, amount, ref, credit_note_id) values (bill_id, 'credit_note_issued', rounded, v_cn_no, cn.id);
  end if;

  return jsonb_build_object('id', bill_id, 'bill_no', final_no, 'renumbered_from', renum, 'net_total', rounded,
                            'credit_note_no', v_cn_no, 'existing', false);
end $$;

-- =========================================================
-- void_sale(): owner cancels a bill — stock goes back, credit notes are undone
-- =========================================================
create or replace function public.void_sale(p_bill uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare b public.sale_bill; r record;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if coalesce(trim(p_reason),'') = '' then raise exception 'Give a reason'; end if;
  select * into b from sale_bill where id = p_bill for update;
  if b.id is null or b.status = 'void' then raise exception 'Bill not found or already cancelled'; end if;
  if public.is_date_locked(b.bill_date) then raise exception 'Books are locked for %', b.bill_date; end if;
  -- a credit note issued by this bill must be unused
  if exists (select 1 from credit_note where from_bill_id = b.id and balance <> amount) then
    raise exception 'The credit note from this bill has already been used';
  end if;
  update credit_note set status = 'void', balance = 0 where from_bill_id = b.id;
  -- give back credit notes this bill used
  for r in select credit_note_id, amount from sale_payment where bill_id = b.id and mode = 'credit_note' loop
    update credit_note set balance = balance + r.amount, status = 'open' where id = r.credit_note_id;
  end loop;
  insert into stock_ledger (variant_id, branch_id, qty, kind, ref_type, ref_id, note)
  select variant_id, b.branch_id, qty, 'ADJUST', 'sale_void', b.id::text, 'Bill ' || b.bill_no || ' cancelled'
    from sale_line where bill_id = b.id;
  update sale_bill set status = 'void', void_reason = trim(p_reason), voided_at = now(), voided_by = auth.uid() where id = b.id;
end $$;

-- Owner: manage the cashier discount limit and UPI details via setting table (already owner-writable)

revoke execute on function public.gst_rate_for(numeric, uuid), public.create_sale(jsonb), public.void_sale(uuid, text) from public, anon;
grant execute on function public.gst_rate_for(numeric, uuid), public.create_sale(jsonb), public.void_sale(uuid, text) to authenticated;
