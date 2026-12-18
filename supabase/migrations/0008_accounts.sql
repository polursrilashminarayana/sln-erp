-- SLN ERP · Phase 5 · Accounts (owner only)
-- Books are DERIVED from bills, purchases, supplier payments and manual vouchers (view ledger_entry),
-- so they can never go out of step with the shop's records. Amounts: + debit, − credit, in paise.

-- ---------- Ledger groups (Tally names, so the Tally export lands in the right places) ----------
create table public.ledger_group (
  id      uuid primary key default gen_random_uuid(),
  name    text not null unique,
  nature  text not null check (nature in ('asset','liability','income','expense','equity')),
  sort    integer not null default 0
);
insert into public.ledger_group (name, nature, sort) values
  ('Capital Account','equity',1),('Current Liabilities','liability',2),('Duties & Taxes','liability',3),('Sundry Creditors','liability',4),
  ('Fixed Assets','asset',5),('Cash-in-Hand','asset',6),('Bank Accounts','asset',7),('Sundry Debtors','asset',8),
  ('Loans & Advances (Asset)','asset',9),('Sales Accounts','income',10),('Indirect Incomes','income',11),
  ('Purchase Accounts','expense',12),('Direct Expenses','expense',13),('Indirect Expenses','expense',14);

create table public.ledger (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  group_id        uuid not null references public.ledger_group(id),
  opening_balance bigint not null default 0,          -- + debit / − credit, at the start of the books
  system_key      text unique,                        -- used by the automatic entries
  supplier_id     uuid unique references public.supplier(id) on delete cascade,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now()
);
create unique index ledger_name_uq on public.ledger (lower(name));

insert into public.ledger (name, group_id, system_key)
select x.name, g.id, x.k from (values
  ('Cash','Cash-in-Hand','cash'),
  ('Bank Account','Bank Accounts','bank'),
  ('Capital','Capital Account','capital'),
  ('Customers (credit sales)','Sundry Debtors','customer_dues'),
  ('Staff advances','Loans & Advances (Asset)','staff_advances'),
  ('Customer credit notes','Current Liabilities','credit_notes'),
  ('Output CGST','Duties & Taxes','output_cgst'),('Output SGST','Duties & Taxes','output_sgst'),('Output IGST','Duties & Taxes','output_igst'),
  ('Input CGST','Duties & Taxes','input_cgst'),('Input SGST','Duties & Taxes','input_sgst'),('Input IGST','Duties & Taxes','input_igst'),
  ('Sales @0%','Sales Accounts','sales_0'),('Sales @5%','Sales Accounts','sales_5'),('Sales @12%','Sales Accounts','sales_12'),
  ('Sales @18%','Sales Accounts','sales_18'),('Sales @28%','Sales Accounts','sales_28'),
  ('Purchase @0%','Purchase Accounts','purchase_0'),('Purchase @5%','Purchase Accounts','purchase_5'),('Purchase @12%','Purchase Accounts','purchase_12'),
  ('Purchase @18%','Purchase Accounts','purchase_18'),('Purchase @28%','Purchase Accounts','purchase_28'),
  ('Freight Inward','Direct Expenses','freight_in'),
  ('Round Off','Indirect Expenses','round_off'),
  ('Rent','Indirect Expenses',null),('Electricity (EB)','Indirect Expenses',null),('Salary & Wages','Indirect Expenses','salary'),
  ('Tea & Refreshments','Indirect Expenses',null),('Transport & Auto','Indirect Expenses',null),('Telephone & Internet','Indirect Expenses',null),
  ('Printing & Stationery','Indirect Expenses',null),('Packing Materials','Indirect Expenses',null),('Repairs & Maintenance','Indirect Expenses',null),
  ('Advertisement','Indirect Expenses',null),('Bank Charges','Indirect Expenses',null),('Pooja & Festival','Indirect Expenses',null),
  ('Miscellaneous Expenses','Indirect Expenses',null),
  ('Discount Received','Indirect Incomes',null),('Other Income','Indirect Incomes',null)
) x(name, grp, k) join public.ledger_group g on g.name = x.grp;

-- A ledger for every supplier (kept in step by trigger); supplier opening balance = credit
create or replace function public.supplier_ledger_sync() returns trigger
language plpgsql security definer set search_path = public as $$
declare g uuid; nm text;
begin
  select id into g from ledger_group where name = 'Sundry Creditors';
  nm := new.name;
  if exists (select 1 from ledger where lower(name) = lower(nm) and supplier_id is distinct from new.id) then nm := new.name || ' (supplier)'; end if;
  insert into ledger (name, group_id, opening_balance, supplier_id, is_active)
  values (nm, g, -new.opening_balance, new.id, new.is_active)
  on conflict (supplier_id) do update set name = excluded.name, opening_balance = excluded.opening_balance, is_active = excluded.is_active;
  return new;
end $$;
revoke execute on function public.supplier_ledger_sync() from public, anon, authenticated;
create trigger t_supplier_ledger after insert or update of name, opening_balance, is_active on public.supplier
  for each row execute function public.supplier_ledger_sync();
insert into public.ledger (name, group_id, opening_balance, supplier_id)
select s.name, (select id from public.ledger_group where name = 'Sundry Creditors'), -s.opening_balance, s.id from public.supplier s
on conflict do nothing;

-- ---------- Manual vouchers ----------
alter table public.doc_series drop constraint doc_series_doc_type_check;
alter table public.doc_series add constraint doc_series_doc_type_check check (doc_type in
  ('PO','PURCHASE','DEBIT_NOTE','SUPPLIER_PAYMENT','STOCK_COUNT','ADJUSTMENT','PAYMENT_V','RECEIPT_V','CONTRA','JOURNAL'));

create or replace function public.next_series_no(p_type text) returns text
language plpgsql security definer set search_path = public as $$
declare s public.doc_series; f public.financial_year;
begin
  select * into f from financial_year where is_current;
  if f.id is null then raise exception 'No current financial year'; end if;
  insert into doc_series (doc_type, fy_id, prefix)
  values (p_type, f.id, case p_type when 'PO' then 'PO' when 'PURCHASE' then 'PU' when 'DEBIT_NOTE' then 'DN'
            when 'SUPPLIER_PAYMENT' then 'SP' when 'STOCK_COUNT' then 'SC' when 'ADJUSTMENT' then 'ADJ'
            when 'PAYMENT_V' then 'PV' when 'RECEIPT_V' then 'RV' when 'CONTRA' then 'CV' else 'JV' end || '/' || f.label || '/')
  on conflict do nothing;
  update doc_series set next_no = next_no + 1 where doc_type = p_type and fy_id = f.id returning * into s;
  return s.prefix || lpad((s.next_no - 1)::text, 4, '0');
end $$;
revoke execute on function public.next_series_no(text) from public, anon, authenticated;

create table public.voucher (
  id          uuid primary key default gen_random_uuid(),
  voucher_no  text not null unique,
  vtype       text not null check (vtype in ('PAYMENT','RECEIPT','CONTRA','JOURNAL')),
  vdate       date not null,
  narration   text,
  customer_id uuid references public.customer(id),     -- money received from a credit customer
  staff_id    uuid references public.staff(id),        -- staff advance given / recovered
  status      text not null default 'final' check (status in ('final','void')),
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
create index voucher_date_idx on public.voucher (vdate);
create table public.voucher_line (
  id          bigint generated always as identity primary key,
  voucher_id  uuid not null references public.voucher(id) on delete cascade,
  ledger_id   uuid not null references public.ledger(id),
  amount      bigint not null check (amount <> 0)    -- + debit / − credit
);

-- ---------- Bank statement (for reconciliation) ----------
create table public.bank_statement_line (
  id          bigint generated always as identity primary key,
  line_date   date not null,
  description text,
  amount      bigint not null,                        -- + money in / − money out
  ref         text,
  matched_key text,                                   -- source_type:source_id:ledger_amount of the matched book entry
  imported_at timestamptz not null default now(),
  unique (line_date, amount, description, ref)
);

do $$ declare t text; begin
  foreach t in array array['ledger_group','ledger','voucher','voucher_line','bank_statement_line'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_owner())', t || '_owner_read', t);
  end loop;
end $$;
create policy ledger_owner_write on public.ledger for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy bank_line_owner_write on public.bank_statement_line for all to authenticated using (public.is_owner()) with check (public.is_owner());
create trigger a_ledger after insert or update or delete on public.ledger for each row execute function public.write_audit();
create trigger a_voucher after insert or update on public.voucher for each row execute function public.write_audit();

-- =========================================================
-- ledger_entry: every book entry (owner only via the underlying tables' RLS)
-- =========================================================
create or replace function public.sys_ledger(p_key text) returns uuid
language sql stable security definer set search_path = public as $$ select id from ledger where system_key = p_key $$;
revoke execute on function public.sys_ledger(text) from public, anon;
grant execute on function public.sys_ledger(text) to authenticated;

create view public.ledger_entry with (security_invoker = true) as
-- sales: money in (by payment type)
select b.bill_date as entry_date, 'sale'::text as source_type, b.id as source_id, b.bill_no as doc_no,
       public.sys_ledger(case p.mode when 'cash' then 'cash' when 'upi' then 'bank' when 'card' then 'bank'
                          when 'credit' then 'customer_dues' when 'staff_credit' then 'staff_advances' else 'credit_notes' end) as ledger_id,
       p.amount as amount, 'Sale ' || b.bill_no || coalesce(' · ' || p.mode, '') as narration, b.customer_id, p.staff_id
  from public.sale_bill b join public.sale_payment p on p.bill_id = b.id
 where b.status = 'final' and public.is_owner()
union all
-- sales: income by GST rate
select b.bill_date, 'sale', b.id, b.bill_no, public.sys_ledger('sales_' || trunc(l.gst_rate)::int), (-sum(l.taxable))::bigint, 'Sale ' || b.bill_no, null, null
  from public.sale_bill b join public.sale_line l on l.bill_id = b.id
 where b.status = 'final' and public.is_owner() group by b.id, l.gst_rate
union all
select b.bill_date, 'sale', b.id, b.bill_no, public.sys_ledger('output_cgst'), -b.cgst_total, 'Sale ' || b.bill_no, null, null
  from public.sale_bill b where b.status = 'final' and b.cgst_total <> 0 and public.is_owner()
union all
select b.bill_date, 'sale', b.id, b.bill_no, public.sys_ledger('output_sgst'), -b.sgst_total, 'Sale ' || b.bill_no, null, null
  from public.sale_bill b where b.status = 'final' and b.sgst_total <> 0 and public.is_owner()
union all
select b.bill_date, 'sale', b.id, b.bill_no, public.sys_ledger('round_off'), -b.round_off, 'Sale ' || b.bill_no, null, null
  from public.sale_bill b where b.status = 'final' and b.round_off <> 0 and public.is_owner()
union all
-- purchases (returns reversed)
select p.entry_date, 'purchase', p.id, p.doc_no, public.sys_ledger('purchase_' || trunc(l.gst_rate)::int),
       ((case when p.kind = 'purchase' then 1 else -1 end) * sum(l.taxable))::bigint,
       initcap(p.kind) || ' ' || p.doc_no || coalesce(' · bill ' || p.supplier_bill_no, ''), null, null
  from public.purchase p join public.purchase_line l on l.purchase_id = p.id
 where p.status = 'final' group by p.id, l.gst_rate
union all
select p.entry_date, 'purchase', p.id, p.doc_no, public.sys_ledger(x.k), (case when p.kind = 'purchase' then 1 else -1 end) * x.amt,
       initcap(p.kind) || ' ' || p.doc_no, null, null
  from public.purchase p
  cross join lateral (values ('input_cgst', p.cgst_total), ('input_sgst', p.sgst_total), ('input_igst', p.igst_total),
                             ('freight_in', p.other_charges), ('round_off', p.round_off)) x(k, amt)
 where p.status = 'final' and x.amt <> 0
union all
select p.entry_date, 'purchase', p.id, p.doc_no, l.id, (case when p.kind = 'purchase' then -1 else 1 end) * p.net_total,
       initcap(p.kind) || ' ' || p.doc_no || coalesce(' · bill ' || p.supplier_bill_no, ''), null, null
  from public.purchase p join public.ledger l on l.supplier_id = p.supplier_id
 where p.status = 'final'
union all
-- supplier payments
select sp.pay_date, 'supplier_payment', sp.id, sp.doc_no, l.id, sp.amount, 'Paid ' || sp.doc_no || coalesce(' · ' || sp.ref, ''), null, null
  from public.supplier_payment sp join public.ledger l on l.supplier_id = sp.supplier_id where sp.status = 'final'
union all
select sp.pay_date, 'supplier_payment', sp.id, sp.doc_no, public.sys_ledger(case when sp.mode = 'cash' then 'cash' else 'bank' end), -sp.amount,
       'Paid ' || sp.doc_no || coalesce(' · ' || sp.ref, ''), null, null
  from public.supplier_payment sp where sp.status = 'final'
union all
-- manual vouchers
select v.vdate, 'voucher', v.id, v.voucher_no, vl.ledger_id, vl.amount, coalesce(v.narration, v.vtype), v.customer_id, v.staff_id
  from public.voucher v join public.voucher_line vl on vl.voucher_id = v.id where v.status = 'final';

-- =========================================================
-- Reports
-- =========================================================
-- Per ledger: balance before p_from (incl. opening), debits and credits from p_from to p_to
create or replace function public.ledger_totals(p_from date, p_to date)
returns table (ledger_id uuid, name text, group_name text, nature text, opening bigint, debit bigint, credit bigint, closing bigint)
language sql stable security invoker set search_path = public as $$
  with e as (
    select ledger_id,
           sum(case when entry_date < p_from then amount else 0 end) as before,
           sum(case when entry_date between p_from and p_to and amount > 0 then amount else 0 end) as dr,
           sum(case when entry_date between p_from and p_to and amount < 0 then -amount else 0 end) as cr
      from ledger_entry where entry_date <= p_to group by ledger_id)
  select l.id, l.name, g.name, g.nature,
         (l.opening_balance + coalesce(e.before, 0))::bigint,
         coalesce(e.dr, 0)::bigint, coalesce(e.cr, 0)::bigint,
         (l.opening_balance + coalesce(e.before, 0) + coalesce(e.dr, 0) - coalesce(e.cr, 0))::bigint
    from ledger l join ledger_group g on g.id = l.group_id left join e on e.ledger_id = l.id
   where public.is_owner()
   order by g.sort, l.name
$$;

-- Money customers owe on credit sales, less what they have paid back
create view public.customer_due with (security_invoker = true) as
select c.id as customer_id, c.mobile, c.name,
       coalesce((select sum(p.amount) from public.sale_payment p join public.sale_bill b on b.id = p.bill_id
                  where b.customer_id = c.id and b.status = 'final' and p.mode = 'credit'), 0)
     - coalesce((select sum(-vl.amount) from public.voucher v join public.voucher_line vl on vl.voucher_id = v.id
                  where v.customer_id = c.id and v.status = 'final' and vl.ledger_id = public.sys_ledger('customer_dues')), 0) as due
  from public.customer c where public.is_owner();

-- Money each staff member owes (staff credit on bills + advances paid − recovered)
create view public.staff_due with (security_invoker = true) as
select s.id as staff_id, s.name,
       coalesce((select sum(p.amount) from public.sale_payment p join public.sale_bill b on b.id = p.bill_id
                  where p.staff_id = s.id and b.status = 'final' and p.mode = 'staff_credit'), 0)
     + coalesce((select sum(vl.amount) from public.voucher v join public.voucher_line vl on vl.voucher_id = v.id
                  where v.staff_id = s.id and v.status = 'final' and vl.ledger_id = public.sys_ledger('staff_advances')), 0) as due
  from public.staff s where public.is_owner();

-- Stock value for profit & loss: opening entries and today's stock, at average cost
create or replace function public.stock_value_summary() returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'opening_value', coalesce((select sum(sl.qty * coalesce(vc.cost_paise, 0)) from stock_ledger sl
                                 left join variant_cost vc on vc.variant_id = sl.variant_id where sl.kind = 'OPENING'), 0),
    'closing_value', coalesce((select sum(greatest(value_at_cost, 0)) from stock_value), 0))
  where public.is_owner()
$$;

-- =========================================================
-- save_voucher(p): payment / receipt / contra / journal. Lines must balance.
-- =========================================================
create or replace function public.save_voucher(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid := gen_random_uuid(); v_no text; v_type text := upper(coalesce(p->>'vtype','JOURNAL'));
        v_date date := coalesce(nullif(p->>'vdate','')::date, (now() at time zone 'Asia/Kolkata')::date);
        l jsonb; v_sum bigint := 0; v_n integer := 0;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if v_type not in ('PAYMENT','RECEIPT','CONTRA','JOURNAL') then raise exception 'Wrong voucher type'; end if;
  if public.is_date_locked(v_date) then raise exception 'Books are locked for %', v_date; end if;
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    if (l->>'amount')::bigint is null or (l->>'amount')::bigint = 0 then raise exception 'Each line needs an amount'; end if;
    if not exists (select 1 from ledger where id = (l->>'ledger_id')::uuid) then raise exception 'Ledger not found'; end if;
    v_sum := v_sum + (l->>'amount')::bigint; v_n := v_n + 1;
  end loop;
  if v_n < 2 then raise exception 'A voucher needs at least two lines'; end if;
  if v_sum <> 0 then raise exception 'Debits and credits do not match (difference %)', v_sum; end if;
  v_no := public.next_series_no(case v_type when 'PAYMENT' then 'PAYMENT_V' when 'RECEIPT' then 'RECEIPT_V' when 'CONTRA' then 'CONTRA' else 'JOURNAL' end);
  insert into voucher (id, voucher_no, vtype, vdate, narration, customer_id, staff_id)
  values (v_id, v_no, v_type, v_date, nullif(trim(p->>'narration'),''), nullif(p->>'customer_id','')::uuid, nullif(p->>'staff_id','')::uuid);
  insert into voucher_line (voucher_id, ledger_id, amount)
  select v_id, (x->>'ledger_id')::uuid, (x->>'amount')::bigint from jsonb_array_elements(p->'lines') x;
  return jsonb_build_object('id', v_id, 'voucher_no', v_no);
end $$;

create or replace function public.void_voucher(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_date date;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  select vdate into v_date from voucher where id = p_id;
  if public.is_date_locked(v_date) then raise exception 'Books are locked for %', v_date; end if;
  update voucher set status = 'void' where id = p_id;
end $$;

do $$ declare f text; begin
  foreach f in array array['ledger_totals(date, date)','stock_value_summary()','save_voucher(jsonb)','void_voucher(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
