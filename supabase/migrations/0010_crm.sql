-- SLN ERP · Phase 7 · Customers, loyalty points, offers, reminders and feedback
-- Points: earned on every final bill with a customer mobile (1 point per ₹100 by default, × tier multiplier),
-- redeemed at billing as a payment type 'points' (₹1 per point by default). Voiding a bill reverses its points.
-- Campaigns are sent one by one through WhatsApp links (free). Feedback comes from a link in the WhatsApp bill.

-- ---------- Customer details ----------
alter table public.customer
  add column if not exists birthday     date,
  add column if not exists anniversary  date,
  add column if not exists area         text,
  add column if not exists notes        text,
  add column if not exists tags         text[] not null default '{}',
  add column if not exists whatsapp_ok  boolean not null default true;
drop trigger if exists a_customer on public.customer;
create trigger a_customer after insert or update or delete on public.customer for each row execute function public.write_audit();

-- ---------- Loyalty settings (cashiers can read) ----------
insert into public.setting (key, value, owner_only) values ('loyalty', jsonb_build_object(
  'enabled', true, 'points_per_100', 1, 'point_value_paise', 100, 'min_redeem', 100,
  'tiers', jsonb_build_array(
    jsonb_build_object('name', 'Silver',   'min_spend', 0,       'mult', 1),
    jsonb_build_object('name', 'Gold',     'min_spend', 2500000, 'mult', 1.25),
    jsonb_build_object('name', 'Platinum', 'min_spend', 5000000, 'mult', 1.5))), false)
on conflict (key) do nothing;

create or replace function public.loyalty_cfg() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select value from setting where key = 'loyalty'), '{"enabled":false}'::jsonb)
$$;

-- ---------- Points ledger (append only) ----------
create table public.points_ledger (
  id           bigint generated always as identity primary key,
  customer_id  uuid not null references public.customer(id),
  bill_id      uuid references public.sale_bill(id),
  kind         text not null check (kind in ('EARN','REDEEM','REVERSE','ADJUST')),
  points       integer not null,
  note         text,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now()
);
create index points_ledger_cust_idx on public.points_ledger (customer_id);
create index points_ledger_bill_idx on public.points_ledger (bill_id);
alter table public.points_ledger enable row level security;
create policy points_read on public.points_ledger for select to authenticated using (public.is_active_user());
create or replace function public.points_no_change() returns trigger language plpgsql set search_path = public as $$
begin raise exception 'Points entries cannot be changed'; end $$;
create trigger t_points_append_only before update or delete on public.points_ledger for each row execute function public.points_no_change();

create or replace function public.points_balance(p_customer uuid) returns integer
language sql stable security definer set search_path = public as $$
  select coalesce(sum(points), 0)::integer from points_ledger where customer_id = p_customer
$$;

-- spend in the last 365 days, before a given bill
create or replace function public.customer_tier(p_customer uuid, p_exclude_bill uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare cfg jsonb := public.loyalty_cfg(); spend bigint; t jsonb; best jsonb := null;
begin
  select coalesce(sum(net_total), 0) into spend from sale_bill
   where customer_id = p_customer and status = 'final' and net_total > 0
     and bill_date > (now() at time zone 'Asia/Kolkata')::date - 365 and id is distinct from p_exclude_bill;
  for t in select * from jsonb_array_elements(coalesce(cfg->'tiers', '[]')) loop
    if spend >= (t->>'min_spend')::bigint and (best is null or (t->>'min_spend')::bigint >= (best->>'min_spend')::bigint) then best := t; end if;
  end loop;
  return coalesce(best, '{"name":"","mult":1,"min_spend":0}'::jsonb) || jsonb_build_object('spend12', spend);
end $$;

-- Earn when a bill gets its final number; reverse when a bill is voided
create or replace function public.bill_points() returns trigger
language plpgsql security definer set search_path = public as $$
declare cfg jsonb := public.loyalty_cfg(); base bigint; pts integer; tier jsonb; v_rev integer;
begin
  if new.customer_id is null then return new; end if;
  if old.bill_no like 'PENDING-%' and new.bill_no not like 'PENDING-%' and new.status = 'final'
     and coalesce((cfg->>'enabled')::boolean, false) and new.net_total > 0 then
    base := new.net_total - coalesce((select sum(amount) from sale_payment where bill_id = new.id and mode = 'points'), 0);
    tier := public.customer_tier(new.customer_id, new.id);
    pts := floor(greatest(base, 0)::numeric / 10000 * coalesce((cfg->>'points_per_100')::numeric, 0) * coalesce((tier->>'mult')::numeric, 1));
    if pts > 0 then
      insert into points_ledger (customer_id, bill_id, kind, points, note) values (new.customer_id, new.id, 'EARN', pts, new.bill_no);
    end if;
  end if;
  if old.status = 'final' and new.status = 'void' then
    select -coalesce(sum(points), 0) into v_rev from points_ledger where bill_id = new.id;
    if v_rev <> 0 then
      insert into points_ledger (customer_id, bill_id, kind, points, note) values (new.customer_id, new.id, 'REVERSE', v_rev, 'Void ' || new.bill_no);
    end if;
  end if;
  return new;
end $$;
create trigger t_bill_points after update on public.sale_bill for each row execute function public.bill_points();

-- Points used as payment
alter table public.sale_payment drop constraint sale_payment_mode_check;
alter table public.sale_payment add constraint sale_payment_mode_check
  check (mode in ('cash','upi','card','credit','staff_credit','credit_note','credit_note_issued','points'));
insert into public.ledger (name, group_id, system_key)
select 'Loyalty points redeemed', g.id, 'loyalty_points' from public.ledger_group g where g.name = 'Indirect Expenses'
on conflict do nothing;

-- Owner can add or take away points by hand
create or replace function public.adjust_points(p_customer uuid, p_points integer, p_note text) returns integer
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if coalesce(p_points, 0) = 0 then raise exception 'Enter points to add or take away'; end if;
  if nullif(trim(p_note), '') is null then raise exception 'Write a reason'; end if;
  insert into points_ledger (customer_id, kind, points, note) values (p_customer, 'ADJUST', p_points, trim(p_note));
  return public.points_balance(p_customer);
end $$;

-- ---------- Lookups for billing (any active user) ----------
create or replace function public.customer_lookup(p_mobile text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c customer; tier jsonb;
begin
  if not public.is_active_user() then raise exception 'Not allowed'; end if;
  select * into c from customer where mobile = regexp_replace(coalesce(p_mobile,''), '\D', '', 'g');
  if c.id is null then return null; end if;
  tier := public.customer_tier(c.id);
  return jsonb_build_object('id', c.id, 'name', c.name, 'birthday', c.birthday, 'anniversary', c.anniversary, 'area', c.area,
    'points', public.points_balance(c.id), 'tier', tier->>'name',
    'visits', (select count(*) from sale_bill where customer_id = c.id and status = 'final' and net_total > 0),
    'last_visit', (select max(bill_date) from sale_bill where customer_id = c.id and status = 'final'));
end $$;

-- Save customer details; cashiers can set name, birthday, anniversary and area; owner can set everything
create or replace function public.save_customer(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_mobile text := regexp_replace(coalesce(p->>'mobile',''), '\D', '', 'g'); v_id uuid;
begin
  if not public.is_active_user() then raise exception 'Not allowed'; end if;
  if v_mobile !~ '^[6-9][0-9]{9}$' then raise exception 'Mobile number must be 10 digits'; end if;
  insert into customer (mobile, name) values (v_mobile, nullif(trim(p->>'name'),''))
  on conflict (mobile) do update set name = coalesce(nullif(trim(excluded.name),''), customer.name)
  returning id into v_id;
  update customer set
    birthday    = case when p ? 'birthday'    then nullif(p->>'birthday','')::date    else birthday end,
    anniversary = case when p ? 'anniversary' then nullif(p->>'anniversary','')::date else anniversary end,
    area        = case when p ? 'area'        then nullif(trim(p->>'area'),'')        else area end
   where id = v_id;
  if public.is_owner() then
    update customer set
      notes       = case when p ? 'notes' then nullif(trim(p->>'notes'),'') else notes end,
      tags        = case when p ? 'tags' then coalesce((select array_agg(distinct trim(x)) from jsonb_array_elements_text(p->'tags') x where trim(x) <> ''), '{}') else tags end,
      whatsapp_ok = case when p ? 'whatsapp_ok' then (p->>'whatsapp_ok')::boolean else whatsapp_ok end
     where id = v_id;
  end if;
  return v_id;
end $$;

-- ---------- Feedback ----------
create table public.feedback (
  bill_id        uuid primary key references public.sale_bill(id),
  rating         smallint not null check (rating between 1 and 5),
  comment        text,
  source         text not null default 'link' check (source in ('link','staff')),
  created_at     timestamptz not null default now(),
  followed_up_at timestamptz,
  follow_note    text
);
alter table public.feedback enable row level security;
create policy feedback_owner on public.feedback for select to authenticated using (public.is_owner());

-- ---------- Customer summary (owner) ----------
create view public.customer_stats with (security_invoker = true) as
select c.id, c.mobile, c.name, c.birthday, c.anniversary, c.area, c.notes, c.tags, c.whatsapp_ok, c.created_at,
       coalesce(b.visits, 0) as visits, coalesce(b.spent, 0) as spent, coalesce(b.spend12, 0) as spend12,
       b.first_visit, b.last_visit,
       coalesce((select sum(points) from public.points_ledger pl where pl.customer_id = c.id), 0)::integer as points,
       coalesce((select avg(f.rating) from public.feedback f join public.sale_bill fb on fb.id = f.bill_id where fb.customer_id = c.id), null)::numeric(3,1) as rating
  from public.customer c
  left join (select customer_id, count(*) filter (where net_total > 0) as visits, sum(net_total) as spent,
                    sum(net_total) filter (where bill_date > (now() at time zone 'Asia/Kolkata')::date - 365) as spend12,
                    min(bill_date) as first_visit, max(bill_date) as last_visit
               from public.sale_bill where status = 'final' and customer_id is not null group by customer_id) b on b.customer_id = c.id
 where public.is_owner();

-- ---------- Saved customer groups and WhatsApp campaigns (owner) ----------
create table public.segment (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,
  filter     jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create table public.campaign (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  message    text not null,
  filter     jsonb not null default '{}'::jsonb,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create table public.campaign_send (
  campaign_id uuid not null references public.campaign(id) on delete cascade,
  customer_id uuid not null references public.customer(id),
  sent_at     timestamptz not null default now(),
  primary key (campaign_id, customer_id)
);
alter table public.segment       enable row level security;
alter table public.campaign      enable row level security;
alter table public.campaign_send enable row level security;
create policy segment_owner  on public.segment       for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy campaign_owner on public.campaign      for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy csend_owner    on public.campaign_send for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- ---------- Feedback from the link in the WhatsApp bill ----------
-- The link carries the bill's random client_uuid, so only the person who got the bill can answer, once.
create or replace function public.feedback_bill(p_key uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('bill_no', b.bill_no, 'bill_date', b.bill_date, 'shop', (select name from company limit 1),
                            'done', exists (select 1 from feedback f where f.bill_id = b.id))
    from sale_bill b
   where b.client_uuid = p_key and b.status = 'final' and b.bill_date > (now() at time zone 'Asia/Kolkata')::date - 60
$$;

create or replace function public.submit_feedback(p_key uuid, p_rating integer, p_comment text) returns text
language plpgsql security definer set search_path = public as $$
declare b sale_bill;
begin
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Choose 1 to 5 stars'; end if;
  select * into b from sale_bill where client_uuid = p_key and status = 'final'
     and bill_date > (now() at time zone 'Asia/Kolkata')::date - 60;
  if b.id is null then raise exception 'This feedback link has expired'; end if;
  insert into feedback (bill_id, rating, comment, source)
  values (b.id, p_rating, left(nullif(trim(p_comment), ''), 500), 'link')
  on conflict (bill_id) do nothing;
  return case when found then 'ok' else 'already' end;
end $$;

create or replace function public.mark_feedback_followed(p_bill uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  update feedback set followed_up_at = now(), follow_note = nullif(trim(p_note), '') where bill_id = p_bill;
end $$;

-- ---------- Billing: accept points as payment, report points earned ----------
create or replace function public.create_sale(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  sale_gross    bigint := 0;
  list_value    bigint := 0;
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
  lcfg          jsonb;
  pts_need      integer;
  pts_bal       integer;
  the_bill      uuid;
begin
  select * into me from app_user where id = auth.uid() and is_active;
  if me.id is null then raise exception 'Not allowed'; end if;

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

  if me.role <> 'owner' and list_value > 0 then
    select coalesce((value #>> '{}')::numeric, 10) into max_pct from setting where key = 'cashier_max_discount_pct';
    if (list_value - (sale_gross - bill_disc)) * 100.0 / list_value > coalesce(max_pct, 10) + 0.001 then
      raise exception 'Discount is more than the % %% allowed. Ask the owner.', coalesce(max_pct, 10);
    end if;
  end if;

  select max(ord) into last_sale_idx from jsonb_array_elements(p->'lines') with ordinality e(x, ord) where (x->>'qty')::int > 0;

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

  if rounded > 0 then
    for pay in select * from jsonb_array_elements(coalesce(p->'payments','[]')) loop
      if (pay->>'amount')::bigint is null or (pay->>'amount')::bigint <= 0 then raise exception 'Payment amounts must be more than 0'; end if;
      if pay->>'mode' not in ('cash','upi','card','credit','staff_credit','credit_note','points') then raise exception 'Unknown payment type'; end if;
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
      if pay->>'mode' = 'points' then
        if cust_id is null then raise exception 'Points need the customer mobile number'; end if;
        lcfg := public.loyalty_cfg();
        if not coalesce((lcfg->>'enabled')::boolean, false) then raise exception 'Loyalty points are switched off'; end if;
        pts_need := ceil((pay->>'amount')::numeric / greatest(coalesce((lcfg->>'point_value_paise')::numeric, 100), 1));
        if pts_need < coalesce((lcfg->>'min_redeem')::integer, 0) then
          raise exception 'At least % points must be used at a time', lcfg->>'min_redeem';
        end if;
        perform 1 from customer where id = cust_id for update;
        pts_bal := public.points_balance(cust_id);
        if pts_bal < pts_need then raise exception 'Customer has only % points', pts_bal; end if;
        insert into points_ledger (customer_id, bill_id, kind, points, note) values (cust_id, bill_id, 'REDEEM', -pts_need, 'Used on bill');
      end if;
      insert into sale_payment (bill_id, mode, amount, ref, staff_id, credit_note_id)
      values (bill_id, pay->>'mode', (pay->>'amount')::bigint, nullif(pay->>'ref',''), nullif(pay->>'staff_id','')::uuid, cn.id);
      pay_sum := pay_sum + (pay->>'amount')::bigint;
    end loop;
    if pay_sum <> rounded then raise exception 'Payments (%) do not match the bill total (%)', pay_sum, rounded; end if;
  elsif jsonb_array_length(coalesce(p->'payments','[]')) > 0 then
    raise exception 'Nothing to pay on this bill';
  end if;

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

  if rounded < 0 then
    v_cn_no := public.next_doc_number(ctr.id, 'CREDIT_NOTE');
    insert into credit_note (cn_no, counter_id, customer_id, from_bill_id, amount, balance)
    values (v_cn_no, ctr.id, cust_id, bill_id, -rounded, -rounded) returning * into cn;
    insert into sale_payment (bill_id, mode, amount, ref, credit_note_id) values (bill_id, 'credit_note_issued', rounded, v_cn_no, cn.id);
  end if;

  the_bill := bill_id;
  return jsonb_build_object('id', bill_id, 'bill_no', final_no, 'renumbered_from', renum, 'net_total', rounded,
                            'credit_note_no', v_cn_no, 'existing', false,
                            'points_earned', (select coalesce(sum(pl.points), 0) from points_ledger pl where pl.bill_id = the_bill and pl.kind = 'EARN'),
                            'points_balance', case when cust_id is null then null else public.points_balance(cust_id) end);
end $function$
;

-- ---------- Books: points used as payment go to "Loyalty points redeemed" ----------
do $$ declare d text := pg_get_viewdef('public.ledger_entry'::regclass, true);
begin
  if position('loyalty_points' in d) = 0 then
    d := replace(d, 'ELSE ''credit_notes''::text', 'WHEN ''points''::text THEN ''loyalty_points''::text ELSE ''credit_notes''::text');
    execute 'create or replace view public.ledger_entry with (security_invoker = true) as ' || d;
  end if;
end $$;

do $$ declare f text; begin
  foreach f in array array['loyalty_cfg()','points_balance(uuid)','customer_tier(uuid, uuid)','adjust_points(uuid, integer, text)',
                           'customer_lookup(text)','save_customer(jsonb)','mark_feedback_followed(uuid, text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['feedback_bill(uuid)','submit_feedback(uuid, integer, text)'] loop
    execute format('revoke execute on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;
revoke execute on function public.bill_points() from public, anon, authenticated;
revoke execute on function public.points_no_change() from public, anon, authenticated;
