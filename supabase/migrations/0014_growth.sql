-- =========================================================
-- Phase 12 · Growth: branches & stock transfers, marketplaces (Meesho / Amazon / Flipkart),
-- inter-state GST (IGST) for marketplace sales, Shiprocket courier settings.
-- =========================================================

-- ---------------------------------------------------------
-- 1. Which branch am I working at?
--    owner: the branch chosen on the Branches page; cashier: the branch of their counter; else the main branch
-- ---------------------------------------------------------
create or replace function public.work_branch() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select u.branch_id from app_user u join branch b on b.id = u.branch_id and b.is_active where u.id = auth.uid() and u.role = 'owner'),
    (select c.branch_id from app_user u join counter c on c.id = u.counter_id where u.id = auth.uid()),
    (select u.branch_id from app_user u join branch b on b.id = u.branch_id and b.is_active where u.id = auth.uid()),
    (select id from branch where is_active order by created_at limit 1)) $$;
revoke execute on function public.work_branch() from public, anon;
grant execute on function public.work_branch() to authenticated;

create or replace function public.main_branch() returns uuid
language sql stable security definer set search_path = public as $$ select id from branch order by created_at limit 1 $$;
revoke execute on function public.main_branch() from public, anon;
grant execute on function public.main_branch() to authenticated;

-- stock entries made by these functions now go to the working branch (or the branch asked for)
do $$ declare f text; d text; n int; begin
  foreach f in array array['save_product','adjust_stock','create_purchase','post_stock_count'] loop
    select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = f;
    if n <> 1 then raise exception 'Expected one function %', f; end if;
    select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = f;
    if f = 'adjust_stock' then
      d := replace(d, 'select id into v_br from branch where is_active order by created_at limit 1;', 'v_br := public.work_branch();');
    elsif f = 'save_product' then
      d := replace(d, 'select id into br from branch where is_active order by created_at limit 1;',
                      'br := coalesce((select id from branch where id = nullif(p->>''branch_id'','''')::uuid and is_active), public.work_branch());');
    else
      d := replace(d, 'select id into v_br from branch where is_active order by created_at limit 1;',
                      'v_br := coalesce((select id from branch where id = nullif(p->>''branch_id'','''')::uuid and is_active), public.work_branch());');
    end if;
    if position('work_branch' in d) = 0 then raise exception 'Could not patch %', f; end if;
    execute d;
  end loop;
end $$;

create or replace function public.set_my_branch(p_branch uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if not exists (select 1 from branch where id = p_branch and is_active) then raise exception 'Branch not found'; end if;
  update app_user set branch_id = p_branch where id = auth.uid();
end $$;

-- a new billing counter with its own number series; counters at other branches carry the branch code (SLN/ARN-A/26-27/0001)
create or replace function public.add_counter(p_branch uuid, p_name text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare b branch; f financial_year; v_code text; v_id uuid; v_tag text;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  select * into b from branch where id = p_branch;
  if b.id is null then raise exception 'Branch not found'; end if;
  select x into v_code from unnest(string_to_array('A,B,C,D,E,F,G,H,J,K,L,M,N,P,Q,R,S,T,U,V,W,X,Y,Z', ',')) x
   where not exists (select 1 from counter c where c.branch_id = b.id and c.code = x) limit 1;
  if v_code is null then raise exception 'Too many counters'; end if;
  insert into counter (branch_id, code, name) values (b.id, v_code, coalesce(nullif(trim(p_name),''), 'Counter ' || v_code)) returning id into v_id;
  v_tag := case when b.id = public.main_branch() then v_code else b.code || '-' || v_code end;
  for f in select * from financial_year where is_current or start_date > current_date loop
    insert into number_series (counter_id, fy_id, doc_type, prefix)
    select v_id, f.id, d.t, d.p || '/' || v_tag || '/' || f.label || '/'
      from (values ('SALE','SLN'),('EXCHANGE','EX'),('CREDIT_NOTE','CN'),('RECEIPT','RC'),('PAYMENT','PY'),('PURCHASE','PU'),('ORDER','OR')) d(t, p);
  end loop;
  return v_id;
end $$;

create or replace function public.save_branch(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := nullif(p->>'id','')::uuid; v_code text := upper(trim(coalesce(p->>'code','')));
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if coalesce(trim(p->>'name'),'') = '' then raise exception 'Enter the branch name'; end if;
  if v_id is null then
    if v_code !~ '^[A-Z]{2,4}$' then raise exception 'Branch code must be 2 to 4 letters, like ARN'; end if;
    if exists (select 1 from branch where code = v_code) then raise exception 'Code % is already used', v_code; end if;
    insert into branch (code, name, address, phone, gstin) values (v_code, trim(p->>'name'), nullif(trim(p->>'address'),''),
      nullif(trim(p->>'phone'),''), nullif(upper(trim(p->>'gstin')),'')) returning id into v_id;
    perform public.add_counter(v_id, 'Counter A');
  else
    if v_id = public.main_branch() and not coalesce((p->>'is_active')::boolean, true) then raise exception 'The main shop cannot be closed'; end if;
    update branch set name = trim(p->>'name'), address = nullif(trim(p->>'address'),''), phone = nullif(trim(p->>'phone'),''),
           gstin = nullif(upper(trim(p->>'gstin')),''), is_active = coalesce((p->>'is_active')::boolean, is_active), updated_at = now()
     where id = v_id;
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------
-- 2. Stock transfers between branches
--    Send: stock leaves the sending branch at once (in transit). Receive: it arrives at the other branch.
--    Pieces that never arrive stay out of stock and show as "short".
-- ---------------------------------------------------------
alter table public.doc_series drop constraint doc_series_doc_type_check;
alter table public.doc_series add constraint doc_series_doc_type_check check (doc_type in
  ('PO','PURCHASE','DEBIT_NOTE','SUPPLIER_PAYMENT','STOCK_COUNT','ADJUSTMENT','PAYMENT_V','RECEIPT_V','CONTRA','JOURNAL','TRANSFER'));
do $$ declare d text; begin
  select pg_get_functiondef('public.next_series_no(text)'::regprocedure) into d;
  d := replace(d, 'when ''CONTRA'' then ''CV''', 'when ''CONTRA'' then ''CV'' when ''TRANSFER'' then ''TR''');
  if position('''TR''' in d) = 0 then raise exception 'Could not patch next_series_no'; end if;
  execute d;
end $$;

create table public.stock_transfer (
  id              uuid primary key default gen_random_uuid(),
  doc_no          text not null unique,
  from_branch     uuid not null references public.branch(id),
  to_branch       uuid not null references public.branch(id),
  status          text not null default 'sent' check (status in ('sent','received','cancelled')),
  note            text,
  pieces          integer not null default 0,
  received_pieces integer,
  sent_at         timestamptz not null default now(),
  sent_by         uuid default auth.uid(),
  received_at     timestamptz,
  received_by     uuid,
  check (from_branch <> to_branch)
);
create table public.stock_transfer_line (
  id           bigint generated always as identity primary key,
  transfer_id  uuid not null references public.stock_transfer(id) on delete cascade,
  variant_id   uuid not null references public.product_variant(id),
  qty          integer not null check (qty > 0),
  received_qty integer check (received_qty >= 0 and received_qty <= qty)
);
create index stock_transfer_line_idx on public.stock_transfer_line (transfer_id);
alter table public.stock_transfer enable row level security;
alter table public.stock_transfer_line enable row level security;
create policy transfer_read on public.stock_transfer for select to authenticated using (public.is_active_user());
create policy transfer_line_read on public.stock_transfer_line for select to authenticated using (public.is_active_user());

create or replace function public.send_transfer(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid := gen_random_uuid(); v_no text; v_from uuid; v_to uuid := nullif(p->>'to_branch','')::uuid;
        l record; v_have integer; v_pcs integer := 0;
begin
  if not public.is_active_user() then raise exception 'Not allowed'; end if;
  v_from := case when public.is_owner() then coalesce(nullif(p->>'from_branch','')::uuid, public.work_branch()) else public.work_branch() end;
  if v_to is null or not exists (select 1 from branch where id = v_to and is_active) then raise exception 'Choose the branch to send to'; end if;
  if v_to = v_from then raise exception 'Choose a different branch to send to'; end if;
  if jsonb_array_length(coalesce(p->'lines','[]')) = 0 then raise exception 'Add the items to send'; end if;
  v_no := public.next_series_no('TRANSFER');
  insert into stock_transfer (id, doc_no, from_branch, to_branch, note) values (v_id, v_no, v_from, v_to, nullif(trim(p->>'note'),''));
  for l in select (x->>'variant_id')::uuid variant_id, sum((x->>'qty')::int) qty from jsonb_array_elements(p->'lines') x group by 1 loop
    if l.qty is null or l.qty <= 0 then raise exception 'Quantity must be more than 0'; end if;
    select coalesce(sum(qty), 0) into v_have from stock_ledger where variant_id = l.variant_id and branch_id = v_from;
    if v_have < l.qty then
      raise exception 'Only % of % in stock here', v_have, (select sku from product_variant where id = l.variant_id);
    end if;
    insert into stock_transfer_line (transfer_id, variant_id, qty) values (v_id, l.variant_id, l.qty);
    insert into stock_ledger (variant_id, branch_id, qty, kind, ref_type, ref_id, note, user_id)
    values (l.variant_id, v_from, -l.qty, 'TRANSFER_OUT', 'stock_transfer', v_id::text, 'Sent ' || v_no, auth.uid());
    v_pcs := v_pcs + l.qty;
  end loop;
  update stock_transfer set pieces = v_pcs where id = v_id;
  return jsonb_build_object('id', v_id, 'doc_no', v_no, 'pieces', v_pcs);
end $$;

create or replace function public.receive_transfer(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t stock_transfer; l stock_transfer_line; v_got integer; v_rec integer := 0;
begin
  if not public.is_active_user() then raise exception 'Not allowed'; end if;
  select * into t from stock_transfer where id = (p->>'id')::uuid for update;
  if t.id is null then raise exception 'Transfer not found'; end if;
  if t.status <> 'sent' then raise exception 'This transfer is already %', t.status; end if;
  if not public.is_owner() and public.work_branch() <> t.to_branch then raise exception 'Only the receiving branch can take it in'; end if;
  for l in select * from stock_transfer_line where transfer_id = t.id loop
    select (x->>'qty')::int into v_got from jsonb_array_elements(coalesce(p->'lines','[]')) x where (x->>'variant_id')::uuid = l.variant_id limit 1;
    v_got := coalesce(v_got, l.qty);
    if v_got < 0 or v_got > l.qty then raise exception 'Received quantity must be between 0 and %', l.qty; end if;
    update stock_transfer_line set received_qty = v_got where id = l.id;
    if v_got > 0 then
      insert into stock_ledger (variant_id, branch_id, qty, kind, ref_type, ref_id, note, user_id)
      values (l.variant_id, t.to_branch, v_got, 'TRANSFER_IN', 'stock_transfer', t.id::text, 'Received ' || t.doc_no, auth.uid());
    end if;
    v_rec := v_rec + v_got;
  end loop;
  update stock_transfer set status = 'received', received_pieces = v_rec, received_at = now(), received_by = auth.uid() where id = t.id;
  return jsonb_build_object('received', v_rec, 'short', t.pieces - v_rec);
end $$;

create or replace function public.cancel_transfer(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t stock_transfer;
begin
  if not public.is_active_user() then raise exception 'Not allowed'; end if;
  select * into t from stock_transfer where id = p_id for update;
  if t.id is null then raise exception 'Transfer not found'; end if;
  if t.status <> 'sent' then raise exception 'Only a transfer still on the way can be cancelled'; end if;
  if not public.is_owner() and public.work_branch() <> t.from_branch then raise exception 'Only the sending branch can cancel it'; end if;
  insert into stock_ledger (variant_id, branch_id, qty, kind, ref_type, ref_id, note, user_id)
  select variant_id, t.from_branch, qty, 'TRANSFER_IN', 'stock_transfer', t.id::text, 'Cancelled ' || t.doc_no, auth.uid()
    from stock_transfer_line where transfer_id = t.id;
  update stock_transfer set status = 'cancelled', received_at = now(), received_by = auth.uid() where id = t.id;
end $$;

-- ---------------------------------------------------------
-- 3. Inter-state sales: IGST in place of CGST + SGST (marketplace orders from other states)
-- ---------------------------------------------------------
alter table public.sale_line add column igst bigint not null default 0;
alter table public.sale_bill add column igst_total bigint not null default 0,
                             add column pos_state text not null default '33' check (pos_state ~ '^[0-9]{2}$'),
                             add column channel text check (channel in ('meesho','amazon','flipkart'));

-- internal: move a bill's tax to IGST when the buyer is in another state
create or replace function public.make_interstate(p_bill uuid, p_state text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_state is null or p_state = '33' then return; end if;
  if p_state !~ '^[0-9]{2}$' then raise exception 'Wrong state code %', p_state; end if;
  update sale_line set igst = cgst + sgst, cgst = 0, sgst = 0 where bill_id = p_bill;
  update sale_bill set igst_total = cgst_total + sgst_total, cgst_total = 0, sgst_total = 0, pos_state = p_state where id = p_bill;
end $$;
revoke execute on function public.make_interstate(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------
-- 4. Marketplaces
-- ---------------------------------------------------------
insert into public.ledger (name, group_id, system_key)
select x.name, g.id, x.k from (values
  ('Meesho receivable','Sundry Debtors','mp_meesho'),
  ('Amazon receivable','Sundry Debtors','mp_amazon'),
  ('Flipkart receivable','Sundry Debtors','mp_flipkart'),
  ('Marketplace fees','Indirect Expenses','mp_fees'),
  ('GST on marketplace fees','Duties & Taxes','mp_fee_gst'),
  ('GST TCS by marketplaces','Duties & Taxes','gst_tcs'),
  ('Income tax TDS by marketplaces','Loans & Advances (Asset)','tds_receivable')) x(name, grp, k)
join public.ledger_group g on g.name = x.grp
where not exists (select 1 from public.ledger l where l.system_key = x.k or lower(l.name) = lower(x.name));

insert into public.setting (key, value, owner_only) values ('marketplace', '{
  "channels": {
    "meesho":   {"on": false, "markup_pct": 0, "eco_gstin": ""},
    "amazon":   {"on": false, "markup_pct": 0, "eco_gstin": ""},
    "flipkart": {"on": false, "markup_pct": 0, "eco_gstin": ""}
  },
  "stock_buffer": 1, "counter_id": null, "staff_id": null }', true)
on conflict (key) do nothing;

-- sale payment type "marketplace": the marketplace owes the money (ref = meesho / amazon / flipkart)
alter table public.sale_payment drop constraint sale_payment_mode_check;
alter table public.sale_payment add constraint sale_payment_mode_check check (mode in
  ('cash','upi','card','credit','staff_credit','credit_note','credit_note_issued','points','marketplace'));
do $$ declare d text; begin
  select pg_get_functiondef('public.create_sale(jsonb)'::regprocedure) into d;
  d := replace(d, '''credit_note'',''points'') then raise exception ''Unknown payment type''; end if;',
    '''credit_note'',''points'',''marketplace'') then raise exception ''Unknown payment type''; end if;
      if pay->>''mode'' = ''marketplace'' and (not public.is_owner() or public.sys_ledger(''mp_'' || coalesce(pay->>''ref'','''')) is null) then
        raise exception ''Marketplace payments are made from the Marketplaces page'';
      end if;');
  if position('Marketplace payments' in d) = 0 then raise exception 'Could not patch create_sale'; end if;
  execute d;
end $$;

-- books: marketplace payments → "<channel> receivable"; IGST on sales → Output IGST
do $$ declare d text := pg_get_viewdef('public.ledger_entry'::regclass, true);
begin
  if position('mp_' in d) = 0 then
    d := replace(d, 'WHEN ''points''::text THEN ''loyalty_points''::text', 'WHEN ''points''::text THEN ''loyalty_points''::text WHEN ''marketplace''::text THEN ''mp_''::text || p.ref');
    if position('mp_' in d) = 0 then raise exception 'Could not patch ledger_entry'; end if;
    d := rtrim(trim(d), ';') || '
UNION ALL
 SELECT b.bill_date AS entry_date, ''sale''::text AS source_type, b.id AS source_id, b.bill_no AS doc_no, sys_ledger(''output_igst''::text) AS ledger_id,
    - b.igst_total AS amount, ''Sale ''::text || b.bill_no AS narration, NULL::uuid AS customer_id, NULL::uuid AS staff_id
   FROM sale_bill b
  WHERE b.status = ''final''::text AND b.igst_total <> 0 AND is_owner()';
    execute 'create or replace view public.ledger_entry with (security_invoker = true) as ' || d;
  end if;
end $$;

create table public.marketplace_order (
  id           uuid primary key default gen_random_uuid(),
  channel      text not null check (channel in ('meesho','amazon','flipkart')),
  order_ref    text not null,                 -- marketplace order / sub-order id
  order_date   date,
  sku          text not null,
  variant_id   uuid references public.product_variant(id),
  qty          integer not null check (qty > 0),
  price        bigint not null check (price >= 0),     -- per piece, GST included (paise)
  state_name   text,
  pos_state    text not null default '33' check (pos_state ~ '^[0-9]{2}$'),
  pincode      text,
  mp_status    text,                           -- what the marketplace file says
  status       text not null default 'new' check (status in ('new','billed','returned','cancelled')),
  sale_bill_id uuid references public.sale_bill(id),
  return_bill_id uuid references public.sale_bill(id),
  imported_at  timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (channel, order_ref, sku)
);
create index marketplace_order_status_idx on public.marketplace_order (status, channel);
alter table public.marketplace_order enable row level security;
create policy mp_order_read on public.marketplace_order for select to authenticated using (public.is_owner());

create or replace function public.import_mp_orders(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_ch text := p->>'channel'; r jsonb; v_var uuid; v_sku text; v_ex marketplace_order; v_mps text;
        n_new int := 0; n_upd int := 0; n_same int := 0; unknown text[] := '{}';
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if v_ch not in ('meesho','amazon','flipkart') then raise exception 'Choose the marketplace'; end if;
  for r in select * from jsonb_array_elements(coalesce(p->'rows','[]')) loop
    v_sku := trim(r->>'sku');
    if coalesce(trim(r->>'order_ref'),'') = '' or coalesce(v_sku,'') = '' then continue; end if;
    if coalesce((r->>'qty')::int, 0) <= 0 then continue; end if;
    v_mps := nullif(trim(r->>'mp_status'),'');
    select id into v_var from product_variant where upper(sku) = upper(v_sku) or upper(barcode) = upper(v_sku) limit 1;
    if v_var is null and not (v_sku = any(unknown)) then unknown := unknown || v_sku; end if;
    select * into v_ex from marketplace_order where channel = v_ch and order_ref = trim(r->>'order_ref') and sku = v_sku for update;
    if v_ex.id is null then
      insert into marketplace_order (channel, order_ref, order_date, sku, variant_id, qty, price, state_name, pos_state, pincode, mp_status, status)
      values (v_ch, trim(r->>'order_ref'), nullif(r->>'order_date','')::date, v_sku, v_var, (r->>'qty')::int, coalesce((r->>'price')::bigint, 0),
              nullif(trim(r->>'state_name'),''), coalesce(nullif(r->>'pos_state',''), '33'), nullif(trim(r->>'pincode'),''), v_mps,
              case when v_mps ~* 'cancel' then 'cancelled' else 'new' end);
      n_new := n_new + 1;
    elsif v_ex.mp_status is distinct from v_mps or (v_ex.variant_id is null and v_var is not null) then
      update marketplace_order set mp_status = v_mps, variant_id = coalesce(variant_id, v_var), updated_at = now(),
             status = case when status = 'new' and v_mps ~* 'cancel' then 'cancelled' else status end
       where id = v_ex.id;
      n_upd := n_upd + 1;
    else
      n_same := n_same + 1;
    end if;
    v_ex := null; v_var := null;
  end loop;
  return jsonb_build_object('added', n_new, 'updated', n_upd, 'unchanged', n_same, 'unknown_skus', to_jsonb(unknown));
end $$;

create or replace function public.set_mp_order(p_id uuid, p_status text, p_pos_state text default null, p_sku text default null) returns void
language plpgsql security definer set search_path = public as $$
declare o marketplace_order; v_var uuid;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  select * into o from marketplace_order where id = p_id for update;
  if o.id is null then raise exception 'Order not found'; end if;
  if o.status not in ('new','cancelled') then raise exception 'This order is already billed'; end if;
  if p_sku is not null then
    select id into v_var from product_variant where upper(sku) = upper(trim(p_sku)) or upper(barcode) = upper(trim(p_sku)) limit 1;
    if v_var is null then raise exception 'SKU % not found', p_sku; end if;
  end if;
  update marketplace_order set status = coalesce(p_status, status), pos_state = coalesce(p_pos_state, pos_state),
         variant_id = coalesce(v_var, variant_id), updated_at = now() where id = p_id;
end $$;

-- one bill per marketplace order; the marketplace owes the money
create or replace function public.bill_mp_orders(p_ids uuid[], p_counter uuid, p_staff uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g record; res jsonb; done jsonb := '[]'; errs jsonb := '[]'; v_total bigint; v_lines jsonb;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  for g in select channel, order_ref, min(pos_state) pos_state, bool_and(variant_id is not null) known, array_agg(id) ids
             from marketplace_order where id = any(p_ids) and status = 'new' group by channel, order_ref loop
    begin
      if not g.known then raise exception 'SKU not found in your items'; end if;
      select jsonb_agg(jsonb_build_object('variant_id', variant_id, 'qty', qty, 'unit_price', price) order by sku), sum(price * qty)
        into v_lines, v_total from marketplace_order where id = any(g.ids);
      res := public.create_sale(jsonb_build_object('client_uuid', gen_random_uuid(), 'counter_id', p_counter, 'staff_id', p_staff,
        'lines', v_lines, 'note', initcap(g.channel) || ' order ' || g.order_ref,
        'payments', jsonb_build_array(jsonb_build_object('mode', 'marketplace', 'ref', g.channel,
                                                         'amount', round(v_total / 100.0) * 100))));
      perform public.make_interstate((res->>'id')::uuid, g.pos_state);
      update sale_bill set channel = g.channel where id = (res->>'id')::uuid;
      update marketplace_order set status = 'billed', sale_bill_id = (res->>'id')::uuid, updated_at = now() where id = any(g.ids);
      done := done || jsonb_build_object('order_ref', g.order_ref, 'bill_no', res->>'bill_no', 'total', res->'net_total');
    exception when others then
      errs := errs || jsonb_build_object('order_ref', g.order_ref, 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('billed', done, 'errors', errs);
end $$;

-- a returned order: goods back in stock, sale reversed, the marketplace owes that much less
create or replace function public.return_mp_order(p_id uuid, p_counter uuid, p_staff uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o marketplace_order; b sale_bill; res jsonb; v_lines jsonb; v_amt bigint;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  select * into o from marketplace_order where id = p_id for update;
  if o.id is null then raise exception 'Order not found'; end if;
  if o.status <> 'billed' then raise exception 'Only a billed order can be returned'; end if;
  select * into b from sale_bill where id = o.sale_bill_id;
  if b.status <> 'final' then
    update marketplace_order set status = 'returned', updated_at = now() where channel = o.channel and order_ref = o.order_ref;
    return jsonb_build_object('note', 'Bill was already cancelled');
  end if;
  select jsonb_agg(jsonb_build_object('variant_id', variant_id, 'qty', -qty, 'unit_price', price, 'return_of_bill', b.bill_no) order by sku)
    into v_lines from marketplace_order where channel = o.channel and order_ref = o.order_ref and status = 'billed';
  res := public.create_sale(jsonb_build_object('client_uuid', gen_random_uuid(), 'counter_id', p_counter, 'staff_id', p_staff,
    'lines', v_lines, 'note', initcap(o.channel) || ' return ' || o.order_ref || ' · bill ' || b.bill_no));
  perform public.make_interstate((res->>'id')::uuid, b.pos_state);
  update sale_bill set channel = o.channel where id = (res->>'id')::uuid;
  v_amt := -(res->>'net_total')::bigint;
  -- the credit note is not for a walk-in customer: close it against the marketplace
  if v_amt > 0 then
    update credit_note set balance = 0, status = 'used' where cn_no = res->>'credit_note_no';
    perform public.save_voucher(jsonb_build_object('vtype', 'JOURNAL',
      'narration', initcap(o.channel) || ' return ' || o.order_ref || ' · ' || (res->>'bill_no') || ' · ' || (res->>'credit_note_no'),
      'lines', jsonb_build_array(
        jsonb_build_object('ledger_id', public.sys_ledger('credit_notes'), 'amount', v_amt),
        jsonb_build_object('ledger_id', public.sys_ledger('mp_' || o.channel), 'amount', -v_amt))));
  end if;
  update marketplace_order set status = 'returned', return_bill_id = (res->>'id')::uuid, updated_at = now()
   where channel = o.channel and order_ref = o.order_ref and status = 'billed';
  return jsonb_build_object('bill_no', res->>'bill_no', 'amount', v_amt);
end $$;

-- money from the marketplace: what came to the bank, and what they kept (fees, GST on fees, TCS, TDS)
create or replace function public.record_mp_settlement(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_ch text := p->>'channel'; v_rec bigint := coalesce((p->>'received')::bigint, 0); v_fee bigint := coalesce((p->>'fees')::bigint, 0);
        v_fgst bigint := coalesce((p->>'fee_gst')::bigint, 0); v_tcs bigint := coalesce((p->>'tcs')::bigint, 0);
        v_tds bigint := coalesce((p->>'tds')::bigint, 0); v_lines jsonb := '[]';
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if v_ch not in ('meesho','amazon','flipkart') then raise exception 'Choose the marketplace'; end if;
  if least(v_rec, v_fee, v_fgst, v_tcs, v_tds) < 0 then raise exception 'Amounts cannot be negative'; end if;
  if v_rec + v_fee + v_fgst + v_tcs + v_tds = 0 then raise exception 'Enter the amounts'; end if;
  if v_rec > 0 then v_lines := v_lines || jsonb_build_object('ledger_id', public.sys_ledger('bank'), 'amount', v_rec); end if;
  if v_fee > 0 then v_lines := v_lines || jsonb_build_object('ledger_id', public.sys_ledger('mp_fees'), 'amount', v_fee); end if;
  if v_fgst > 0 then v_lines := v_lines || jsonb_build_object('ledger_id', public.sys_ledger('mp_fee_gst'), 'amount', v_fgst); end if;
  if v_tcs > 0 then v_lines := v_lines || jsonb_build_object('ledger_id', public.sys_ledger('gst_tcs'), 'amount', v_tcs); end if;
  if v_tds > 0 then v_lines := v_lines || jsonb_build_object('ledger_id', public.sys_ledger('tds_receivable'), 'amount', v_tds); end if;
  v_lines := v_lines || jsonb_build_object('ledger_id', public.sys_ledger('mp_' || v_ch), 'amount', -(v_rec + v_fee + v_fgst + v_tcs + v_tds));
  return public.save_voucher(jsonb_build_object('vtype', case when v_rec > 0 then 'RECEIPT' else 'JOURNAL' end,
    'vdate', p->>'vdate', 'narration', initcap(v_ch) || ' payment' || coalesce(' · ' || nullif(trim(p->>'note'),''), ''), 'lines', v_lines));
end $$;

create or replace function public.mp_summary() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  select jsonb_object_agg(c.ch, jsonb_build_object(
      'owed', (select coalesce(l.opening_balance, 0) + coalesce((select sum(e.amount) from ledger_entry e where e.ledger_id = l.id), 0)
                 from ledger l where l.system_key = 'mp_' || c.ch),
      'new', (select count(distinct order_ref) from marketplace_order m where m.channel = c.ch and m.status = 'new'),
      'billed_30', (select coalesce(sum(b.net_total), 0) from sale_bill b where b.channel = c.ch and b.status = 'final' and b.bill_date > current_date - 30)))
    into r from (values ('meesho'), ('amazon'), ('flipkart')) c(ch);
  return r;
end $$;

-- ---------------------------------------------------------
-- 5. Courier (Shiprocket) — the login stays on the server; the page only sees whether it is saved
-- ---------------------------------------------------------
insert into public.setting (key, value, owner_only) values ('courier', '{
  "provider": "shiprocket", "email": "", "password": "", "pickup_location": "", "pickup_pincode": "606803",
  "weight_g": 500, "length_cm": 30, "breadth_cm": 25, "height_cm": 4, "token": "", "token_at": null }', true)
on conflict (key) do nothing;
alter table public.online_order add column ship jsonb not null default '{}';

create or replace function public.courier_cfg() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  select value into v from setting where key = 'courier';
  return (v - 'password' - 'token' - 'token_at') || jsonb_build_object('has_password', coalesce(v->>'password','') <> '');
end $$;

create or replace function public.save_courier_cfg(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  select value into v from setting where key = 'courier' for update;
  v := v || jsonb_build_object(
    'email', trim(coalesce(p->>'email', v->>'email')),
    'pickup_location', trim(coalesce(p->>'pickup_location', v->>'pickup_location')),
    'pickup_pincode', trim(coalesce(p->>'pickup_pincode', v->>'pickup_pincode')),
    'weight_g', coalesce((p->>'weight_g')::int, (v->>'weight_g')::int),
    'length_cm', coalesce((p->>'length_cm')::int, (v->>'length_cm')::int),
    'breadth_cm', coalesce((p->>'breadth_cm')::int, (v->>'breadth_cm')::int),
    'height_cm', coalesce((p->>'height_cm')::int, (v->>'height_cm')::int));
  if coalesce(p->>'password','') <> '' or (p ? 'email' and p->>'email' is distinct from (select value->>'email' from setting where key = 'courier')) then
    v := v || jsonb_build_object('token', '', 'token_at', null);
  end if;
  if coalesce(p->>'password','') <> '' then v := v || jsonb_build_object('password', p->>'password'); end if;
  if coalesce((p->>'clear')::boolean, false) then v := v || jsonb_build_object('password', '', 'token', '', 'token_at', null); end if;
  update setting set value = v, updated_at = now() where key = 'courier';
end $$;

-- ---------------------------------------------------------
-- 6. Reports: branch sales, transfers, marketplace sales; GST totals include IGST
-- ---------------------------------------------------------
do $$ declare d text; begin
  select pg_get_functiondef('public.report(text, date, date)'::regprocedure) into d;
  d := replace(d, 'sum(cgst_total + sgst_total) gst', 'sum(cgst_total + sgst_total + igst_total) gst');
  d := replace(d, 'b.cgst_total + b.sgst_total gst', 'b.cgst_total + b.sgst_total + b.igst_total gst');
  d := replace(d, 'sum(taxable) taxable, sum(cgst) cgst, sum(sgst) sgst from _rl', 'sum(taxable) taxable, sum(cgst) cgst, sum(sgst) sgst, sum(igst) igst from _rl');
  d := replace(d, '  else
    raise exception ''Unknown report %'', p_name;', '  -- ================= Growth =================
  when ''branch_sales'' then
    select jsonb_agg(x order by x.sales desc) into r from (select br.name branch, count(*) filter (where b.net_total > 0) bills, sum(b.items_qty) items,
      sum(b.net_total) sales, round(avg(b.net_total) filter (where b.net_total > 0)) avg_bill from _rb b join branch br on br.id = b.branch_id group by 1) x;
  when ''transfers'' then
    select jsonb_agg(x order by x.sent_on, x.doc_no) into r from (select t.doc_no, (t.sent_at at time zone ''Asia/Kolkata'')::date sent_on,
      bf.name from_branch, bt.name to_branch, t.status, t.pieces sent, t.received_pieces received, t.pieces - coalesce(t.received_pieces, t.pieces) short
      from stock_transfer t join branch bf on bf.id = t.from_branch join branch bt on bt.id = t.to_branch
      where (t.sent_at at time zone ''Asia/Kolkata'')::date between p_from and p_to) x;
  when ''mp_sales'' then
    select jsonb_agg(x order by x.sales desc) into r from (select initcap(b.channel) channel, count(*) filter (where b.net_total > 0) bills,
      count(*) filter (where b.net_total < 0) as returns, sum(b.items_qty) items, sum(b.net_total) sales, sum(b.taxable_total) taxable,
      sum(b.igst_total) igst, sum(b.cgst_total + b.sgst_total) cgst_sgst from _rb b where b.channel is not null group by 1) x;
  else
    raise exception ''Unknown report %'', p_name;');
  if position('branch_sales' in d) = 0 then raise exception 'Could not patch report'; end if;
  execute d;
end $$;

-- ---------------------------------------------------------
-- 7. Permissions
-- ---------------------------------------------------------
do $$ declare f text; begin
  foreach f in array array['set_my_branch(uuid)','add_counter(uuid, text)','save_branch(jsonb)','send_transfer(jsonb)','receive_transfer(jsonb)',
                           'cancel_transfer(uuid)','import_mp_orders(jsonb)','set_mp_order(uuid, text, text, text)','bill_mp_orders(uuid[], uuid, uuid)',
                           'return_mp_order(uuid, uuid, uuid)','record_mp_settlement(jsonb)','mp_summary()','courier_cfg()','save_courier_cfg(jsonb)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
