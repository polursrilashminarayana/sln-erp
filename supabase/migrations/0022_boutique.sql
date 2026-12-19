-- 0022 · New boutique website: coupons & offers, customer login (mobile + PIN), reviews,
-- occasions / lookbook / video / size charts, "only N left", back-in-stock requests.
-- Needs 0019 (online_order.country, payment 'bank').

-- ---------- Coupons and offers ----------
create table public.shop_coupon (
  id          uuid primary key default gen_random_uuid(),
  code        text unique check (code is null or code ~ '^[A-Z0-9]{3,20}$'),   -- null = automatic offer (no code)
  title       text not null,                                                   -- shown to customers, e.g. "10% off on ₹1,999+"
  kind        text not null check (kind in ('percent','flat','free_delivery')),
  value       bigint not null default 0 check (value >= 0),                     -- percent (1–90) or paise
  min_order   bigint not null default 0 check (min_order >= 0),                 -- items value needed (paise)
  min_qty     integer not null default 0 check (min_qty >= 0),                  -- combo: buy at least N pieces
  max_off     bigint check (max_off is null or max_off > 0),                    -- cap for percent coupons (paise)
  show_on_site boolean not null default true,
  starts_at   timestamptz,
  ends_at     timestamptz,
  max_uses    integer check (max_uses is null or max_uses > 0),
  per_mobile  integer check (per_mobile is null or per_mobile > 0),
  used        integer not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  check (kind <> 'percent' or value between 1 and 90)
);
alter table public.shop_coupon enable row level security;
create policy coupon_owner on public.shop_coupon for all to authenticated using (public.is_owner()) with check (public.is_owner());
create trigger a_shop_coupon after insert or update or delete on public.shop_coupon for each row execute function public.write_audit();

alter table public.online_order add column if not exists coupon_code text,
                                add column if not exists discount bigint not null default 0,
                                add column if not exists account text;   -- mobile of the logged-in website account that placed it

-- discount for one coupon on a cart; error text when it does not apply
create or replace function public.coupon_eval(c shop_coupon, p_items bigint, p_qty integer, p_mobile text, out discount bigint, out free_delivery boolean, out err text)
language plpgsql stable security definer set search_path = public as $$
begin
  discount := 0; free_delivery := false; err := null;
  if not c.is_active or (c.starts_at is not null and now() < c.starts_at) or (c.ends_at is not null and now() > c.ends_at) then err := 'This coupon is not active'; return; end if;
  if c.max_uses is not null and c.used >= c.max_uses then err := 'This coupon has been fully used'; return; end if;
  if p_items < c.min_order then err := format('Add items worth ₹%s more to use this coupon', ceil((c.min_order - p_items) / 100.0)); return; end if;
  if p_qty < c.min_qty then err := format('Buy %s or more pieces to use this offer', c.min_qty); return; end if;
  if c.per_mobile is not null and p_mobile is not null and (select count(*) from online_order o where o.mobile = p_mobile
       and upper(o.coupon_code) = upper(coalesce(c.code, c.id::text)) and o.status <> 'cancelled') >= c.per_mobile then
    err := 'You have already used this coupon'; return; end if;
  if c.kind = 'percent' then discount := round(p_items * c.value / 100.0); if c.max_off is not null then discount := least(discount, c.max_off); end if;
  elsif c.kind = 'flat' then discount := least(c.value, p_items);
  else free_delivery := true; end if;
end $$;

-- coupons and automatic offers customers can see
create or replace function public.shop_offers() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('code', code, 'title', title, 'kind', kind, 'value', value, 'min_order', min_order,
           'min_qty', min_qty, 'max_off', max_off, 'ends_at', ends_at, 'auto', code is null) order by code nulls first, min_order), '[]')
    from shop_coupon where is_active and show_on_site and (starts_at is null or now() >= starts_at) and (ends_at is null or now() <= ends_at)
     and (max_uses is null or used < max_uses)
$$;

-- best coupon for a cart (code given → that one, else the best automatic offer); fee = delivery fee before the coupon
create or replace function public.coupon_best(p_code text, p_items bigint, p_qty integer, p_mobile text, p_fee bigint)
returns table (coupon shop_coupon, discount bigint, free_delivery boolean, err text)
language plpgsql stable security definer set search_path = public as $$
declare c shop_coupon; r record; best_save bigint := -1;
begin
  if nullif(trim(coalesce(p_code,'')), '') is not null then
    select * into c from shop_coupon where code = upper(trim(p_code));
    if c.id is null then coupon := null; discount := 0; free_delivery := false; err := 'Coupon code not found'; return next; return; end if;
    select * into r from coupon_eval(c, p_items, p_qty, p_mobile);
    coupon := c; discount := r.discount; free_delivery := r.free_delivery; err := r.err; return next; return;
  end if;
  for c in select * from shop_coupon where code is null loop
    select * into r from coupon_eval(c, p_items, p_qty, p_mobile);
    if r.err is null and (r.discount + (case when r.free_delivery then p_fee else 0 end)) > best_save then
      best_save := r.discount + (case when r.free_delivery then p_fee else 0 end);
      coupon := c; discount := r.discount; free_delivery := r.free_delivery; err := null;
    end if;
  end loop;
  if best_save < 0 then coupon := null; discount := 0; free_delivery := false; err := null; end if;
  return next;
end $$;

-- website: check a coupon before ordering. p = {code, items:[{variant_id, qty}], mobile, fee}
create or replace function public.quote_coupon(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_items bigint := 0; v_qty integer := 0; it jsonb; pr bigint; b record;
begin
  for it in select * from jsonb_array_elements(coalesce(p->'items','[]')) loop
    select coalesce(pv.price_paise, p2.price_paise) into pr from product_variant pv join product p2 on p2.id = pv.product_id where pv.id = (it->>'variant_id')::uuid;
    v_items := v_items + coalesce(pr, 0) * least(greatest(coalesce((it->>'qty')::int, 0), 0), 20);
    v_qty := v_qty + least(greatest(coalesce((it->>'qty')::int, 0), 0), 20);
  end loop;
  select * into b from coupon_best(p->>'code', v_items, v_qty, nullif(regexp_replace(coalesce(p->>'mobile',''), '\D', '', 'g'), ''), coalesce((p->>'fee')::bigint, 0));
  return jsonb_build_object('ok', b.err is null and (b.coupon).id is not null, 'error', b.err, 'code', (b.coupon).code, 'title', (b.coupon).title,
                            'discount', b.discount, 'free_delivery', b.free_delivery, 'items', v_items);
end $$;

-- ---------- Website accounts (mobile + PIN, no OTP) ----------
create table public.shop_account (
  mobile       text primary key check (mobile ~ '^[6-9][0-9]{9}$'),
  name         text not null,
  pin_hash     text not null,
  address      jsonb,
  fails        integer not null default 0,
  locked_until timestamptz,
  created_at   timestamptz not null default now()
);
create table public.shop_session (
  token      uuid primary key default gen_random_uuid(),
  mobile     text not null references public.shop_account(mobile) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '180 days'
);
alter table public.shop_account enable row level security;
alter table public.shop_session enable row level security;
create policy shop_account_owner on public.shop_account for select to authenticated using (public.is_owner());
create policy shop_account_owner_del on public.shop_account for delete to authenticated using (public.is_owner());   -- forgot PIN: owner removes, customer signs up again

create or replace function public.shop_account_of(p_token uuid) returns text
language sql stable security definer set search_path = public as $$
  select mobile from shop_session where token = p_token and expires_at > now()
$$;

create or replace function public.shop_signup(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_mobile text := regexp_replace(coalesce(p->>'mobile',''), '\D', '', 'g'); v_pin text := coalesce(p->>'pin',''); v_tok uuid;
begin
  if v_mobile ~ '^91[6-9][0-9]{9}$' then v_mobile := substr(v_mobile, 3); end if;
  if v_mobile !~ '^[6-9][0-9]{9}$' then raise exception 'Please enter a 10-digit mobile number'; end if;
  if length(trim(coalesce(p->>'name',''))) < 2 then raise exception 'Please enter your name'; end if;
  if v_pin !~ '^[0-9]{4,6}$' then raise exception 'PIN must be 4 to 6 digits'; end if;
  if v_pin ~ '^(.)\1+$' or v_pin in ('1234','12345','123456','4321','0123') then raise exception 'Choose a harder PIN'; end if;
  if exists (select 1 from shop_account where mobile = v_mobile) then raise exception 'This mobile number already has an account. Please log in.'; end if;
  if (select count(*) from shop_account where created_at > now() - interval '1 hour') > 30 then raise exception 'Please try again later'; end if;
  insert into shop_account (mobile, name, pin_hash) values (v_mobile, left(trim(p->>'name'), 60), extensions.crypt(v_pin, extensions.gen_salt('bf')));
  insert into shop_session (mobile) values (v_mobile) returning token into v_tok;
  return jsonb_build_object('token', v_tok, 'mobile', v_mobile, 'name', left(trim(p->>'name'), 60));
end $$;

create or replace function public.shop_login(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_mobile text := regexp_replace(coalesce(p->>'mobile',''), '\D', '', 'g'); a shop_account; v_tok uuid;
begin
  if v_mobile ~ '^91[6-9][0-9]{9}$' then v_mobile := substr(v_mobile, 3); end if;
  select * into a from shop_account where mobile = v_mobile for update;
  if a.mobile is null then raise exception 'No account for this number. Please create one.'; end if;
  if a.locked_until is not null and a.locked_until > now() then raise exception 'Too many wrong PINs. Try again after 15 minutes.'; end if;
  if extensions.crypt(coalesce(p->>'pin',''), a.pin_hash) <> a.pin_hash then
    update shop_account set fails = fails + 1, locked_until = case when fails + 1 >= 5 then now() + interval '15 minutes' end where mobile = a.mobile;
    return jsonb_build_object('error', 'Wrong PIN');
  end if;
  update shop_account set fails = 0, locked_until = null where mobile = a.mobile;
  delete from shop_session where mobile = a.mobile and expires_at < now();
  insert into shop_session (mobile) values (a.mobile) returning token into v_tok;
  return jsonb_build_object('token', v_tok, 'mobile', a.mobile, 'name', a.name);
end $$;

create or replace function public.shop_logout(p_token uuid) returns void
language sql security definer set search_path = public as $$ delete from shop_session where token = p_token $$;

-- the account page: name, saved address, its orders (only orders placed while logged in)
create or replace function public.shop_me(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('mobile', a.mobile, 'name', a.name, 'address', a.address,
    'orders', coalesce((select jsonb_agg(jsonb_build_object('order_no', o.order_no, 'track_key', o.track_key, 'status', o.status, 'total', o.total,
                 'created_at', o.created_at, 'items', (select jsonb_agg(jsonb_build_object('description', l.description, 'qty', l.qty, 'product_id', pv.product_id))
                                                       from online_order_line l join product_variant pv on pv.id = l.variant_id where l.order_id = o.id))
               order by o.created_at desc) from online_order o where o.account = a.mobile), '[]'))
  from shop_account a where a.mobile = public.shop_account_of(p_token)
$$;

-- ---------- Reviews (only buyers; owner can hide) ----------
create table public.product_review (
  id         uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.product(id) on delete cascade,
  mobile     text not null,
  name       text not null,
  rating     smallint not null check (rating between 1 and 5),
  body       text check (body is null or length(body) <= 1000),
  status     text not null default 'shown' check (status in ('shown','hidden')),
  created_at timestamptz not null default now(),
  unique (product_id, mobile)
);
create index product_review_product_idx on public.product_review (product_id, status);
alter table public.product_review enable row level security;
create policy review_owner_read on public.product_review for select to authenticated using (public.is_owner());
create policy review_owner_update on public.product_review for update to authenticated using (public.is_owner()) with check (public.is_owner());

create or replace function public.add_review(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_mobile text := public.shop_account_of(nullif(p->>'token','')::uuid); v_pid uuid := (p->>'product_id')::uuid; v_r int := (p->>'rating')::int;
begin
  if v_mobile is null then raise exception 'Please log in to write a review'; end if;
  if v_r is null or v_r not between 1 and 5 then raise exception 'Choose 1 to 5 stars'; end if;
  if not exists (select 1 from online_order o join online_order_line l on l.order_id = o.id join product_variant pv on pv.id = l.variant_id
                  where pv.product_id = v_pid and (o.account = v_mobile or o.mobile = v_mobile)
                    and (o.status = 'delivered' or exists (select 1 from sale_bill b where b.id = o.sale_bill_id and b.status = 'final')))
     and not exists (select 1 from sale_bill b join customer cu on cu.id = b.customer_id join sale_line sl on sl.bill_id = b.id join product_variant pv on pv.id = sl.variant_id
                  where cu.mobile = v_mobile and pv.product_id = v_pid and b.status = 'final') then
    raise exception 'Only customers who bought this item can review it';
  end if;
  insert into product_review (product_id, mobile, name, rating, body,
                              status) values (v_pid, v_mobile, (select name from shop_account where mobile = v_mobile), v_r, nullif(left(trim(coalesce(p->>'body','')), 1000), ''),
                              case when coalesce((select (value->>'reviews_auto')::boolean from setting where key = 'site'), true) then 'shown' else 'hidden' end)
  on conflict (product_id, mobile) do update set rating = excluded.rating, body = excluded.body, created_at = now();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.shop_reviews(p_product uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'avg', (select round(avg(rating)::numeric, 1) from product_review where product_id = p_product and status = 'shown'),
    'count', (select count(*) from product_review where product_id = p_product and status = 'shown'),
    'stars', (select jsonb_object_agg(rating, n) from (select rating, count(*) n from product_review where product_id = p_product and status = 'shown' group by rating) x),
    'list', coalesce((select jsonb_agg(jsonb_build_object('name', split_part(name, ' ', 1), 'rating', rating, 'body', body, 'at', created_at) order by created_at desc)
                      from (select * from product_review where product_id = p_product and status = 'shown' order by created_at desc limit 30) r), '[]'))
$$;

-- latest good reviews for the home page
create or replace function public.shop_top_reviews() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', split_part(r.name, ' ', 1), 'rating', r.rating, 'body', r.body, 'product', p.name, 'product_id', p.id)), '[]')
    from (select * from product_review where status = 'shown' and rating >= 4 and body is not null order by created_at desc limit 12) r
    join product p on p.id = r.product_id
$$;

-- ---------- Occasions, video, "new", ratings, "only N left" ----------
alter table public.product add column if not exists web_tags  text[] not null default '{}',   -- occasions / collections
                           add column if not exists web_video text check (web_video is null or web_video ~ '^https://');

create or replace function public.shop_extra() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', pr.id, 'tags', pr.web_tags, 'video', pr.web_video,
      'is_new', pr.created_at > now() - interval '30 days',
      'rating', (select round(avg(rating)::numeric, 1) from product_review r where r.product_id = pr.id and r.status = 'shown'),
      'reviews', (select count(*) from product_review r where r.product_id = pr.id and r.status = 'shown'),
      'sold', (select coalesce(-sum(sl.qty), 0) from stock_ledger sl join product_variant pv on pv.id = sl.variant_id
                where pv.product_id = pr.id and sl.kind in ('SALE','ONLINE_SALE') and sl.at > now() - interval '60 days'),
      'left', (select jsonb_object_agg(v.id, q.n) from product_variant v
                 cross join lateral (select coalesce((select sum(sb.qty) from stock_balance sb where sb.variant_id = v.id), 0)
                        - coalesce((select sum(ol.qty) from online_order_line ol join online_order o on o.id = ol.order_id
                                     where ol.variant_id = v.id and o.status in ('new','confirmed','packed') and o.sale_bill_id is null), 0) n) q
                where v.product_id = pr.id and v.is_active and q.n between 1 and 3))), '[]')
    from product pr where pr.is_active and pr.web_visible
$$;

insert into public.setting (key, value, owner_only) values ('site_extra', jsonb_build_object(
  'occasions', jsonb_build_array(
     jsonb_build_object('name', 'Wedding', 'path', null), jsonb_build_object('name', 'Festival', 'path', null),
     jsonb_build_object('name', 'Party wear', 'path', null), jsonb_build_object('name', 'Daily wear', 'path', null),
     jsonb_build_object('name', 'Office wear', 'path', null), jsonb_build_object('name', 'Kids', 'path', null)),
  'lookbook', '[]'::jsonb,
  'size_charts', '{}'::jsonb,
  'hours', 'Open every day · 7:00 AM – 10:00 PM',
  'trust', jsonb_build_array('Genuine silks & quality fabrics', 'Easy exchange in 7 days', 'Secure UPI & cash on delivery', 'Fast courier across India')
), false) on conflict (key) do nothing;

create or replace function public.site_extra_public() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select value from setting where key = 'site_extra'), '{}'::jsonb)
$$;

-- ---------- Back-in-stock requests ----------
create table public.stock_notify (
  id          uuid primary key default gen_random_uuid(),
  variant_id  uuid not null references public.product_variant(id) on delete cascade,
  mobile      text not null check (mobile ~ '^[6-9][0-9]{9}$'),
  name        text,
  created_at  timestamptz not null default now(),
  notified_at timestamptz,
  unique (variant_id, mobile)
);
alter table public.stock_notify enable row level security;
create policy notify_owner on public.stock_notify for all to authenticated using (public.is_owner()) with check (public.is_owner());

create or replace function public.notify_me(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_mobile text := regexp_replace(coalesce(p->>'mobile',''), '\D', '', 'g');
begin
  if v_mobile ~ '^91[6-9][0-9]{9}$' then v_mobile := substr(v_mobile, 3); end if;
  if v_mobile !~ '^[6-9][0-9]{9}$' then raise exception 'Please enter a 10-digit mobile number'; end if;
  if (select count(*) from stock_notify where mobile = v_mobile and created_at > now() - interval '1 day') >= 10 then raise exception 'Please try again tomorrow'; end if;
  if not exists (select 1 from product_variant where id = (p->>'variant_id')::uuid and is_active) then raise exception 'Item not found'; end if;
  insert into stock_notify (variant_id, mobile, name) values ((p->>'variant_id')::uuid, v_mobile, nullif(left(trim(coalesce(p->>'name','')), 60), ''))
  on conflict (variant_id, mobile) do update set created_at = now(), notified_at = null;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- Ordering with coupon + account ----------
-- p = place_order fields + {coupon, token}
create or replace function public.place_order_v2(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare res jsonb; o online_order; v_qty integer; b record; v_acct text := public.shop_account_of(nullif(p->>'token','')::uuid); v_fee bigint; v_total bigint;
begin
  res := public.place_order(p - 'coupon' - 'token');
  select * into o from online_order where order_no = res->>'order_no' for update;
  select coalesce(sum(qty), 0) into v_qty from online_order_line where order_id = o.id;
  select * into b from coupon_best(p->>'coupon', o.items_total, v_qty, o.mobile, o.delivery_fee);
  if b.err is not null then raise exception '%', b.err; end if;
  v_fee := case when coalesce(b.free_delivery, false) then 0 else o.delivery_fee end;
  v_total := o.items_total - coalesce(b.discount, 0) + v_fee + o.cod_fee;
  update online_order set discount = coalesce(b.discount, 0), delivery_fee = v_fee, total = v_total,
         coupon_code = case when (b.coupon).id is null then null else coalesce((b.coupon).code, (b.coupon).id::text) end,
         account = v_acct
   where id = o.id;
  if (b.coupon).id is not null then update shop_coupon set used = used + 1 where id = (b.coupon).id; end if;
  if v_acct is not null and o.address is not null then
    update shop_account set address = jsonb_build_object('address', o.address, 'city', o.city, 'pincode', o.pincode) where mobile = v_acct;
  end if;
  return res || jsonb_build_object('total', v_total, 'delivery_fee', v_fee, 'discount', coalesce(b.discount, 0), 'coupon', (b.coupon).title);
end $$;

-- the bill carries the coupon discount
create or replace function public.bill_online_order(p_order uuid, p_counter uuid, p_staff uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o online_order; res jsonb; lines jsonb;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  select * into o from online_order where id = p_order for update;
  if o.id is null then raise exception 'Order not found'; end if;
  if o.status = 'cancelled' then raise exception 'This order is cancelled'; end if;
  if o.sale_bill_id is not null and exists (select 1 from sale_bill where id = o.sale_bill_id and status = 'final') then
    raise exception 'Bill already made'; end if;
  if o.payment in ('upi','bank') and o.payment_status <> 'paid' then raise exception 'Mark the payment as received first'; end if;
  select jsonb_agg(jsonb_build_object('variant_id', variant_id, 'qty', qty, 'unit_price', price) order by id) into lines
    from online_order_line where order_id = o.id;
  res := public.create_sale(jsonb_build_object(
    'client_uuid', gen_random_uuid(), 'counter_id', p_counter, 'staff_id', p_staff,
    'customer', case when o.country is null then jsonb_build_object('mobile', o.mobile, 'name', o.name) else jsonb_build_object('name', o.name) end,
    'lines', lines, 'note', 'Online order ' || o.order_no || coalesce(' · coupon ' || o.coupon_code, ''),
    'bill_discount_paise', o.discount,
    'payments', jsonb_build_array(jsonb_build_object('mode', case when o.payment in ('upi','bank') then 'upi' else 'credit' end,
                                                     'amount', round((o.items_total - o.discount) / 100.0) * 100, 'ref', o.order_no))));
  update online_order set sale_bill_id = (res->>'id')::uuid,
         customer_id = (select customer_id from sale_bill where id = (res->>'id')::uuid),
         status = case when status in ('new','confirmed') then 'packed' else status end,
         timeline = timeline || jsonb_build_object('at', now(), 'status', 'billed', 'by', 'owner', 'note', res->>'bill_no')
   where id = o.id;
  if o.delivery_fee + o.cod_fee > 0 then
    perform public.save_voucher(jsonb_build_object('vtype', case when o.payment in ('upi','bank') then 'RECEIPT' else 'JOURNAL' end,
      'customer_id', (select customer_id from sale_bill where id = (res->>'id')::uuid),
      'narration', 'Delivery charges · ' || o.order_no || ' · ' || (res->>'bill_no'),
      'lines', jsonb_build_array(
        jsonb_build_object('ledger_id', public.sys_ledger(case when o.payment in ('upi','bank') then 'bank' else 'customer_dues' end), 'amount', o.delivery_fee + o.cod_fee),
        jsonb_build_object('ledger_id', public.sys_ledger('delivery_income'), 'amount', -(o.delivery_fee + o.cod_fee)))));
  end if;
  return res;
end $$;

create or replace function public.track_order(p_key uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('order_no', o.order_no, 'status', o.status, 'payment', o.payment, 'payment_status', o.payment_status,
    'total', o.total, 'items_total', o.items_total, 'delivery_fee', o.delivery_fee, 'cod_fee', o.cod_fee, 'delivery', o.delivery,
    'discount', o.discount, 'coupon_code', o.coupon_code,
    'courier', o.courier, 'tracking_no', o.tracking_no, 'created_at', o.created_at, 'name', o.name,
    'timeline', (select jsonb_agg(e - 'by' - 'note') from jsonb_array_elements(o.timeline) e),
    'items', (select jsonb_agg(jsonb_build_object('description', l.description, 'qty', l.qty, 'price', l.price) order by l.id) from online_order_line l where l.order_id = o.id),
    'bill_no', (select bill_no from sale_bill where id = o.sale_bill_id))
  from online_order o where o.track_key = p_key
$$;

-- ---------- Who may call what ----------
do $$ declare f text; begin
  foreach f in array array['shop_offers()','quote_coupon(jsonb)','shop_signup(jsonb)','shop_login(jsonb)','shop_logout(uuid)','shop_me(uuid)',
                           'add_review(jsonb)','shop_reviews(uuid)','shop_top_reviews()','shop_extra()','site_extra_public()','notify_me(jsonb)','place_order_v2(jsonb)','track_order(uuid)'] loop
    execute format('revoke execute on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
  foreach f in array array['coupon_eval(shop_coupon, bigint, integer, text)','coupon_best(text, bigint, integer, text, bigint)','shop_account_of(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  execute 'revoke execute on function public.bill_online_order(uuid, uuid, uuid) from public, anon';
  execute 'grant execute on function public.bill_online_order(uuid, uuid, uuid) to authenticated';
end $$;
