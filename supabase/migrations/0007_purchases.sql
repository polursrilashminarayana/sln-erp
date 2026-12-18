-- SLN ERP · Phase 4 · Stock and purchases (owner only)
-- Suppliers, purchase orders, purchase entries (goods received + supplier bill), returns to supplier (debit notes),
-- supplier payments, stock counts and adjustments, running average cost.

-- ---------- Shop-level document numbers (PO/26-27/0001 ...) ----------
create table public.doc_series (
  doc_type  text not null check (doc_type in ('PO','PURCHASE','DEBIT_NOTE','SUPPLIER_PAYMENT','STOCK_COUNT','ADJUSTMENT')),
  fy_id     uuid not null references public.financial_year(id),
  prefix    text not null,
  next_no   integer not null default 1,
  primary key (doc_type, fy_id)
);
alter table public.doc_series enable row level security;
create policy doc_series_owner on public.doc_series for all to authenticated using (public.is_owner()) with check (public.is_owner());

insert into public.doc_series (doc_type, fy_id, prefix)
select d.t, f.id, d.p || '/' || f.label || '/'
from public.financial_year f
cross join (values ('PO','PO'),('PURCHASE','PU'),('DEBIT_NOTE','DN'),('SUPPLIER_PAYMENT','SP'),('STOCK_COUNT','SC'),('ADJUSTMENT','ADJ')) d(t, p)
where f.is_current;

create or replace function public.next_series_no(p_type text) returns text
language plpgsql security definer set search_path = public as $$
declare s public.doc_series; f public.financial_year;
begin
  select * into f from financial_year where is_current;
  if f.id is null then raise exception 'No current financial year'; end if;
  insert into doc_series (doc_type, fy_id, prefix)
  values (p_type, f.id, case p_type when 'PO' then 'PO' when 'PURCHASE' then 'PU' when 'DEBIT_NOTE' then 'DN'
                                    when 'SUPPLIER_PAYMENT' then 'SP' when 'STOCK_COUNT' then 'SC' else 'ADJ' end || '/' || f.label || '/')
  on conflict do nothing;
  update doc_series set next_no = next_no + 1 where doc_type = p_type and fy_id = f.id returning * into s;
  return s.prefix || lpad((s.next_no - 1)::text, 4, '0');
end $$;

-- ---------- Suppliers ----------
create table public.supplier (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  gstin           text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  state_code      text not null default '33',
  phone           text,
  address         text,
  opening_balance bigint not null default 0,      -- money owed to the supplier when starting
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index supplier_name_uq on public.supplier (lower(name));

-- ---------- Purchase orders ----------
create table public.purchase_order (
  id            uuid primary key default gen_random_uuid(),
  po_no         text not null unique,
  supplier_id   uuid not null references public.supplier(id),
  po_date       date not null default ((now() at time zone 'Asia/Kolkata')::date),
  expected_date date,
  status        text not null default 'open' check (status in ('open','partial','received','closed')),
  note          text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now()
);
create table public.po_line (
  id           bigint generated always as identity primary key,
  po_id        uuid not null references public.purchase_order(id) on delete cascade,
  variant_id   uuid not null references public.product_variant(id),
  qty          integer not null check (qty > 0),
  cost         bigint not null default 0 check (cost >= 0),    -- expected cost per piece before GST
  received_qty integer not null default 0,
  unique (po_id, variant_id)
);

-- ---------- Purchases and returns ----------
create table public.purchase (
  id                 uuid primary key default gen_random_uuid(),
  doc_no             text not null unique,
  kind               text not null check (kind in ('purchase','return')),
  supplier_id        uuid not null references public.supplier(id),
  branch_id          uuid not null references public.branch(id),
  supplier_bill_no   text,
  supplier_bill_date date,
  entry_date         date not null,
  po_id              uuid references public.purchase_order(id),
  inter_state        boolean not null,
  qty                integer not null,
  taxable_total      bigint not null,
  cgst_total         bigint not null,
  sgst_total         bigint not null,
  igst_total         bigint not null,
  other_charges      bigint not null default 0,
  round_off          bigint not null,
  net_total          bigint not null,                -- what you owe (purchase) or what the supplier owes back (return)
  status             text not null default 'final' check (status in ('final','void')),
  void_reason        text,
  note               text,
  created_by         uuid default auth.uid(),
  created_at         timestamptz not null default now()
);
create unique index purchase_supplier_bill_uq on public.purchase (supplier_id, kind, lower(supplier_bill_no))
  where supplier_bill_no is not null and status = 'final';
create index purchase_date_idx on public.purchase (entry_date desc);

create table public.purchase_line (
  id           bigint generated always as identity primary key,
  purchase_id  uuid not null references public.purchase(id) on delete cascade,
  line_no      integer not null,
  variant_id   uuid not null references public.product_variant(id),
  sku          text not null,
  description  text not null,
  hsn_code     text,
  qty          integer not null check (qty > 0),
  cost         bigint not null check (cost >= 0),      -- per piece before GST
  gst_rate     numeric(5,2) not null check (gst_rate >= 0),
  taxable      bigint not null,
  cgst         bigint not null,
  sgst         bigint not null,
  igst         bigint not null,
  other_alloc  bigint not null default 0,
  landed       bigint not null,                        -- per piece incl. share of freight, before GST
  unique (purchase_id, line_no)
);
create index purchase_line_variant_idx on public.purchase_line (variant_id);

create table public.supplier_payment (
  id          uuid primary key default gen_random_uuid(),
  doc_no      text not null unique,
  supplier_id uuid not null references public.supplier(id),
  pay_date    date not null,
  mode        text not null check (mode in ('cash','bank','upi','cheque')),
  amount      bigint not null check (amount > 0),
  ref         text,
  note        text,
  status      text not null default 'final' check (status in ('final','void')),
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);

create table public.stock_count (
  id          uuid primary key default gen_random_uuid(),
  doc_no      text not null unique,
  counted_at  timestamptz not null default now(),
  branch_id   uuid not null references public.branch(id),
  note        text,
  items       integer not null,
  diff_pieces integer not null,
  created_by  uuid default auth.uid()
);
create table public.stock_count_line (
  id          bigint generated always as identity primary key,
  count_id    uuid not null references public.stock_count(id) on delete cascade,
  variant_id  uuid not null references public.product_variant(id),
  system_qty  integer not null,
  counted_qty integer not null check (counted_qty >= 0),
  diff        integer not null
);

-- ---------- Views ----------
create view public.supplier_balance with (security_invoker = true) as
select s.id as supplier_id, s.name,
       s.opening_balance
       + coalesce((select sum(case when p.kind = 'purchase' then p.net_total else -p.net_total end)
                     from public.purchase p where p.supplier_id = s.id and p.status = 'final'), 0)
       - coalesce((select sum(sp.amount) from public.supplier_payment sp where sp.supplier_id = s.id and sp.status = 'final'), 0)
         as balance
  from public.supplier s;

-- Last purchase per item: supplier, cost, date (for reorder and ageing)
create view public.last_purchase with (security_invoker = true) as
select distinct on (pl.variant_id) pl.variant_id, p.supplier_id, pl.cost, p.entry_date
  from public.purchase_line pl join public.purchase p on p.id = pl.purchase_id
 where p.kind = 'purchase' and p.status = 'final'
 order by pl.variant_id, p.entry_date desc, p.created_at desc;

-- Stock with cost (owner), ageing from the last time stock came in
create view public.stock_value with (security_invoker = true) as
select c.*, vc.cost_paise,
       (c.stock_qty * coalesce(vc.cost_paise, 0))::bigint as value_at_cost,
       (select max(sl.at) from public.stock_ledger sl where sl.variant_id = c.variant_id and sl.qty > 0
          and sl.kind in ('OPENING','PURCHASE','ADJUST','TRANSFER_IN')) as last_in_at,
       lp.supplier_id as last_supplier_id, lp.cost as last_cost
  from public.catalogue c
  left join public.variant_cost vc on vc.variant_id = c.variant_id
  left join public.last_purchase lp on lp.variant_id = c.variant_id;

-- ---------- Triggers, RLS ----------
create trigger t_supplier_touch before update on public.supplier for each row execute function public.touch_updated_at();
create trigger a_supplier after insert or update or delete on public.supplier for each row execute function public.write_audit();
create trigger a_purchase_void after update on public.purchase for each row when (old.status is distinct from new.status) execute function public.write_audit();
create trigger a_supplier_payment after insert or update on public.supplier_payment for each row execute function public.write_audit();
create trigger a_po after insert or update or delete on public.purchase_order for each row execute function public.write_audit();

do $$ declare t text; begin
  foreach t in array array['supplier','purchase_order','po_line','purchase','purchase_line','supplier_payment','stock_count','stock_count_line'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_owner())', t || '_owner_read', t);
  end loop;
end $$;
create policy supplier_owner_write on public.supplier for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- =========================================================
-- save_po(p): create or update a purchase order
-- =========================================================
create or replace function public.save_po(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid := nullif(p->>'id','')::uuid; v_no text; l jsonb;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if not exists (select 1 from supplier where id = (p->>'supplier_id')::uuid and is_active) then raise exception 'Choose a supplier'; end if;
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add at least one item'; end if;
  if v_id is null then
    v_no := public.next_series_no('PO');
    insert into purchase_order (po_no, supplier_id, expected_date, note)
    values (v_no, (p->>'supplier_id')::uuid, nullif(p->>'expected_date','')::date, nullif(p->>'note',''))
    returning id into v_id;
  else
    update purchase_order set supplier_id = (p->>'supplier_id')::uuid, expected_date = nullif(p->>'expected_date','')::date,
           note = nullif(p->>'note','') where id = v_id and status in ('open','partial') returning po_no into v_no;
    if v_no is null then raise exception 'This order is already received or closed'; end if;
    delete from po_line where po_id = v_id and received_qty = 0
      and variant_id not in (select (x->>'variant_id')::uuid from jsonb_array_elements(p->'lines') x);
  end if;
  for l in select * from jsonb_array_elements(p->'lines') loop
    if (l->>'qty')::int is null or (l->>'qty')::int <= 0 then raise exception 'Quantity must be more than 0'; end if;
    insert into po_line (po_id, variant_id, qty, cost) values (v_id, (l->>'variant_id')::uuid, (l->>'qty')::int, coalesce((l->>'cost')::bigint, 0))
    on conflict (po_id, variant_id) do update set qty = excluded.qty, cost = excluded.cost;
  end loop;
  return jsonb_build_object('id', v_id, 'po_no', v_no);
end $$;

create or replace function public.close_po(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  update purchase_order set status = 'closed' where id = p_id;
end $$;

-- =========================================================
-- create_purchase(p): purchase entry (kind=purchase) or return to supplier (kind=return)
-- Same maths as web/src/lib/purchase.ts
-- =========================================================
create or replace function public.create_purchase(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_kind     text := coalesce(p->>'kind','purchase');
  v_sup      public.supplier;
  v_br       uuid;
  v_id       uuid := gen_random_uuid();
  v_no       text;
  v_inter    boolean;
  v_shop_st  text;
  v_date     date := coalesce(nullif(p->>'entry_date','')::date, (now() at time zone 'Asia/Kolkata')::date);
  v_other    bigint := greatest(coalesce((p->>'other_charges')::bigint, 0), 0);
  v_base     bigint := 0;
  v_left     bigint;
  v_n        integer;
  v_i        integer := 0;
  l          jsonb;
  c          record;
  v_qty      integer;
  v_cost     bigint;
  v_rate     numeric;
  v_tax      bigint;
  v_gst      bigint;
  v_alloc    bigint;
  v_landed   bigint;
  v_cg       bigint;
  v_stock    integer;
  v_old      bigint;
  t_qty integer := 0; t_tax bigint := 0; t_cg bigint := 0; t_sg bigint := 0; t_ig bigint := 0;
  v_total    bigint;
  v_net      bigint;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if v_kind not in ('purchase','return') then raise exception 'Wrong kind'; end if;
  select * into v_sup from supplier where id = (p->>'supplier_id')::uuid;
  if v_sup.id is null then raise exception 'Choose a supplier'; end if;
  if public.is_date_locked(v_date) then raise exception 'Books are locked for %', v_date; end if;
  v_n := jsonb_array_length(coalesce(p->'lines','[]'));
  if v_n = 0 then raise exception 'Add at least one item'; end if;
  if v_kind = 'purchase' and nullif(trim(p->>'supplier_bill_no'),'') is not null and exists (
       select 1 from purchase where supplier_id = v_sup.id and kind = 'purchase' and status = 'final'
          and lower(supplier_bill_no) = lower(trim(p->>'supplier_bill_no'))) then
    raise exception 'Supplier bill % is already entered', trim(p->>'supplier_bill_no');
  end if;

  select state_code into v_shop_st from company where id = 1;
  v_inter := coalesce(v_sup.state_code, '33') <> coalesce(v_shop_st, '33');
  select id into v_br from branch where is_active order by created_at limit 1;

  for l in select * from jsonb_array_elements(p->'lines') loop
    v_qty := (l->>'qty')::int; v_cost := (l->>'cost')::bigint;
    if v_qty is null or v_qty <= 0 then raise exception 'Quantity must be more than 0'; end if;
    if v_cost is null or v_cost < 0 then raise exception 'Cost cannot be negative'; end if;
    if coalesce((l->>'gst_rate')::numeric, -1) < 0 then raise exception 'GST rate is missing'; end if;
    if not exists (select 1 from product_variant where id = (l->>'variant_id')::uuid) then raise exception 'Item not found'; end if;
    v_base := v_base + v_cost * v_qty;
  end loop;

  v_no := public.next_series_no(case when v_kind = 'purchase' then 'PURCHASE' else 'DEBIT_NOTE' end);
  insert into purchase (id, doc_no, kind, supplier_id, branch_id, supplier_bill_no, supplier_bill_date, entry_date, po_id,
                        inter_state, qty, taxable_total, cgst_total, sgst_total, igst_total, other_charges, round_off, net_total, note)
  values (v_id, v_no, v_kind, v_sup.id, v_br, nullif(trim(p->>'supplier_bill_no'),''), nullif(p->>'supplier_bill_date','')::date,
          v_date, nullif(p->>'po_id','')::uuid, v_inter, 0, 0, 0, 0, 0, v_other, 0, 0, nullif(p->>'note',''));

  v_left := v_other;
  for l in select * from jsonb_array_elements(p->'lines') loop
    v_i := v_i + 1;
    v_qty := (l->>'qty')::int; v_cost := (l->>'cost')::bigint; v_rate := (l->>'gst_rate')::numeric;
    select * into c from catalogue where variant_id = (l->>'variant_id')::uuid;
    v_tax := v_cost * v_qty;
    v_gst := round(v_tax * v_rate / 100);
    v_alloc := 0;
    if v_other > 0 and v_base > 0 then
      v_alloc := case when v_i = v_n then v_left else floor(v_other::numeric * v_tax / v_base)::bigint end;
      v_alloc := least(v_alloc, v_left); v_left := v_left - v_alloc;
    end if;
    v_landed := round((v_tax + v_alloc)::numeric / v_qty);
    v_cg := case when v_inter then 0 else floor(v_gst / 2.0) end;
    insert into purchase_line (purchase_id, line_no, variant_id, sku, description, hsn_code, qty, cost, gst_rate,
                               taxable, cgst, sgst, igst, other_alloc, landed)
    values (v_id, v_i, c.variant_id, c.sku,
            trim(concat_ws(' ', c.brand, c.product_name, nullif(concat_ws(' / ', nullif(c.size,''), c.colour), ''))),
            c.hsn_code, v_qty, v_cost, v_rate, v_tax, v_cg, case when v_inter then 0 else v_gst - v_cg end,
            case when v_inter then v_gst else 0 end, v_alloc, v_landed);

    select coalesce(sum(qty), 0) into v_stock from stock_ledger where variant_id = c.variant_id;
    if v_kind = 'purchase' then
      select cost_paise into v_old from variant_cost where variant_id = c.variant_id;
      insert into variant_cost (variant_id, cost_paise)
      values (c.variant_id, case when v_old is null or v_stock <= 0 then v_landed
                                 else round((v_stock::numeric * v_old + v_qty::numeric * v_landed) / (v_stock + v_qty)) end)
      on conflict (variant_id) do update set cost_paise = excluded.cost_paise;
      insert into stock_ledger (variant_id, branch_id, qty, kind, ref_type, ref_id, note)
      values (c.variant_id, v_br, v_qty, 'PURCHASE', 'purchase', v_id::text, v_no);
      if nullif(p->>'po_id','') is not null then
        update po_line set received_qty = received_qty + v_qty where po_id = (p->>'po_id')::uuid and variant_id = c.variant_id;
      end if;
    else
      if v_stock < v_qty then raise exception 'Only % of % in stock to return', v_stock, c.sku; end if;
      insert into stock_ledger (variant_id, branch_id, qty, kind, ref_type, ref_id, note)
      values (c.variant_id, v_br, -v_qty, 'PURCHASE_RETURN', 'purchase', v_id::text, v_no);
    end if;
    t_qty := t_qty + v_qty; t_tax := t_tax + v_tax; t_cg := t_cg + v_cg;
    t_sg := t_sg + case when v_inter then 0 else v_gst - v_cg end; t_ig := t_ig + case when v_inter then v_gst else 0 end;
  end loop;

  v_total := t_tax + t_cg + t_sg + t_ig + v_other;
  v_net := round(v_total / 100.0) * 100;
  update purchase set qty = t_qty, taxable_total = t_tax, cgst_total = t_cg, sgst_total = t_sg, igst_total = t_ig,
         round_off = v_net - v_total, net_total = v_net where id = v_id;

  if nullif(p->>'po_id','') is not null then
    update purchase_order po set status = case
        when not exists (select 1 from po_line pl where pl.po_id = po.id and pl.received_qty < pl.qty) then 'received'
        else 'partial' end
     where po.id = (p->>'po_id')::uuid and po.status <> 'closed';
  end if;

  return jsonb_build_object('id', v_id, 'doc_no', v_no, 'net_total', v_net);
end $$;

create or replace function public.void_purchase(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v public.purchase;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if coalesce(trim(p_reason),'') = '' then raise exception 'Give a reason'; end if;
  select * into v from purchase where id = p_id for update;
  if v.id is null or v.status = 'void' then raise exception 'Not found or already cancelled'; end if;
  if public.is_date_locked(v.entry_date) then raise exception 'Books are locked for %', v.entry_date; end if;
  insert into stock_ledger (variant_id, branch_id, qty, kind, ref_type, ref_id, note)
  select variant_id, v.branch_id, case when v.kind = 'purchase' then -qty else qty end, 'ADJUST', 'purchase_void', v.id::text,
         v.doc_no || ' cancelled' from purchase_line where purchase_id = v.id;
  if v.po_id is not null and v.kind = 'purchase' then
    update po_line pl set received_qty = greatest(0, pl.received_qty - x.qty)
      from purchase_line x where x.purchase_id = v.id and pl.po_id = v.po_id and pl.variant_id = x.variant_id;
    update purchase_order set status = case when exists (select 1 from po_line where po_id = v.po_id and received_qty > 0) then 'partial' else 'open' end
     where id = v.po_id and status <> 'closed';
  end if;
  update purchase set status = 'void', void_reason = trim(p_reason) where id = v.id;
end $$;

create or replace function public.pay_supplier(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_no text; v_id uuid; v_date date := coalesce(nullif(p->>'pay_date','')::date, (now() at time zone 'Asia/Kolkata')::date);
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if (p->>'amount')::bigint is null or (p->>'amount')::bigint <= 0 then raise exception 'Amount must be more than 0'; end if;
  if public.is_date_locked(v_date) then raise exception 'Books are locked for %', v_date; end if;
  v_no := public.next_series_no('SUPPLIER_PAYMENT');
  insert into supplier_payment (doc_no, supplier_id, pay_date, mode, amount, ref, note)
  values (v_no, (p->>'supplier_id')::uuid, v_date, coalesce(p->>'mode','cash'), (p->>'amount')::bigint, nullif(p->>'ref',''), nullif(p->>'note',''))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'doc_no', v_no);
end $$;

create or replace function public.void_supplier_payment(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_date date;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  select pay_date into v_date from supplier_payment where id = p_id;
  if public.is_date_locked(v_date) then raise exception 'Books are locked for %', v_date; end if;
  update supplier_payment set status = 'void' where id = p_id;
end $$;

-- Physical stock count: only the items counted are changed
create or replace function public.post_stock_count(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid := gen_random_uuid(); v_no text; v_br uuid; l jsonb; v_sys integer; v_cnt integer; v_items integer := 0; v_diffs integer := 0;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Nothing counted'; end if;
  select id into v_br from branch where is_active order by created_at limit 1;
  v_no := public.next_series_no('STOCK_COUNT');
  insert into stock_count (id, doc_no, branch_id, note, items, diff_pieces) values (v_id, v_no, v_br, nullif(p->>'note',''), 0, 0);
  for l in select * from jsonb_array_elements(p->'lines') loop
    v_cnt := (l->>'counted')::int;
    if v_cnt is null or v_cnt < 0 then raise exception 'Counted quantity must be 0 or more'; end if;
    select coalesce(sum(qty), 0) into v_sys from stock_ledger where variant_id = (l->>'variant_id')::uuid;
    insert into stock_count_line (count_id, variant_id, system_qty, counted_qty, diff)
    values (v_id, (l->>'variant_id')::uuid, v_sys, v_cnt, v_cnt - v_sys);
    if v_cnt <> v_sys then
      insert into stock_ledger (variant_id, branch_id, qty, kind, ref_type, ref_id, note)
      values ((l->>'variant_id')::uuid, v_br, v_cnt - v_sys, 'ADJUST', 'stock_count', v_id::text, v_no);
      v_diffs := v_diffs + abs(v_cnt - v_sys);
    end if;
    v_items := v_items + 1;
  end loop;
  update stock_count set items = v_items, diff_pieces = v_diffs where id = v_id;
  return jsonb_build_object('id', v_id, 'doc_no', v_no, 'items', v_items, 'diff_pieces', v_diffs);
end $$;

create or replace function public.adjust_stock(p_variant uuid, p_qty integer, p_reason text) returns text
language plpgsql security definer set search_path = public as $$
declare v_no text; v_br uuid;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if p_qty is null or p_qty = 0 then raise exception 'Quantity cannot be 0'; end if;
  if coalesce(trim(p_reason),'') = '' then raise exception 'Give a reason'; end if;
  select id into v_br from branch where is_active order by created_at limit 1;
  v_no := public.next_series_no('ADJUSTMENT');
  insert into stock_ledger (variant_id, branch_id, qty, kind, ref_type, ref_id, note)
  values (p_variant, v_br, p_qty, 'ADJUST', 'adjustment', v_no, trim(p_reason));
  return v_no;
end $$;

do $$ declare f text; begin
  foreach f in array array['next_series_no(text)','save_po(jsonb)','close_po(uuid)','create_purchase(jsonb)','void_purchase(uuid, text)',
                           'pay_supplier(jsonb)','void_supplier_payment(uuid)','post_stock_count(jsonb)','adjust_stock(uuid, integer, text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke execute on function public.next_series_no(text) from authenticated;
