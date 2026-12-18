-- SLN ERP · Phase 9 · Online shop
-- The website reads products, prices, photos and stock from the ERP through a few public functions,
-- takes orders (UPI or cash on delivery, confirmed on WhatsApp), and the owner runs them from an orders board.
-- An order becomes a normal GST bill with "Make bill", which also takes the stock out.

-- ---------- Website settings (owner edits; the public reads through site_public) ----------
insert into public.setting (key, value, owner_only) values ('site', jsonb_build_object(
  'open', true,
  'strip', 'Free delivery across Tamil Nadu on orders above ₹999 · Exchange within 7 days · Pay by UPI or cash on delivery',
  'tagline', 'Silks, sarees and readymades for the whole family — in Polur since generations',
  'about', 'Sri Lashmi Narayana Silks & Readymades, Polur. Sarees, chudidhars, kurtis, leggings, nighties, men''s and kids'' wear at honest prices. Visit the shop or order on WhatsApp.',
  'banners', '[]'::jsonb,
  'whatsapp', '7598201999',
  'delivery', jsonb_build_object(
     'areas', jsonb_build_array(jsonb_build_object('code', 'TN', 'name', 'Tamil Nadu', 'fee', 6000, 'free_above', 99900, 'days', '2–4 days')),
     'pickup', true),
  'payments', jsonb_build_object('upi', true, 'cod', true, 'cod_fee', 0, 'cod_max', 500000),
  'auto_confirm', false,
  'countdown', jsonb_build_object('on', false, 'title', 'Pongal sale ends in', 'ends_at', null),
  'policies', jsonb_build_object(
     'shipping', 'We ship across Tamil Nadu by courier. Orders are packed within 1 working day after confirmation. Delivery usually takes 2–4 days. You get the courier name and tracking number on WhatsApp.',
     'returns', 'Exchange only, no cash refund. Unused items with tags can be exchanged within 7 days of delivery for another size, colour or item. Message us on WhatsApp with your order number to start an exchange.',
     'privacy', 'We use your name, mobile number and address only to deliver your order and to send you order updates. We never sell or share your details.',
     'terms', 'Prices include GST. Colours may look slightly different on screen. Orders are confirmed only after we check stock and payment. A GST bill is sent with every order.')
), false) on conflict (key) do nothing;

-- ---------- Product fields for the website ----------
alter table public.product
  add column if not exists web_visible     boolean not null default true,
  add column if not exists web_description text,
  add column if not exists web_featured    boolean not null default false;

-- Photos: one list per product, optionally per colour. Files live in the public "shop" storage bucket.
create table public.product_photo (
  id          uuid primary key default gen_random_uuid(),
  product_id  uuid not null references public.product(id) on delete cascade,
  colour_id   uuid references public.colour(id),
  path        text not null,              -- path inside the "shop" bucket
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now()
);
create index product_photo_product_idx on public.product_photo (product_id);
alter table public.product_photo enable row level security;
create policy photo_read  on public.product_photo for select to anon, authenticated using (true);
create policy photo_owner on public.product_photo for all to authenticated using (public.is_owner()) with check (public.is_owner());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shop', 'shop', true, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 3145728, allowed_mime_types = array['image/jpeg','image/png','image/webp'];
create policy shop_files_owner_insert on storage.objects for insert to authenticated with check (bucket_id = 'shop' and public.is_owner());
create policy shop_files_owner_update on storage.objects for update to authenticated using (bucket_id = 'shop' and public.is_owner());
create policy shop_files_owner_delete on storage.objects for delete to authenticated using (bucket_id = 'shop' and public.is_owner());

insert into public.ledger (name, group_id, system_key)
select 'Delivery charges collected', g.id, 'delivery_income' from public.ledger_group g where g.name = 'Indirect Incomes'
on conflict do nothing;

-- ---------- Public reads ----------
create or replace function public.site_public() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select value from setting where key = 'site'), '{}'::jsonb)
      || jsonb_build_object('shop', (select jsonb_build_object('name', name, 'tagline', tagline, 'address', address, 'district', district,
                                         'pincode', pincode, 'phone', phone, 'whatsapp', whatsapp, 'email', email, 'gstin', gstin) from company where id = 1),
                            'upi_id', (select value #>> '{}' from setting where key = 'upi_id'),
                            'upi_name', (select value #>> '{}' from setting where key = 'upi_name'))
$$;

-- ---------- Online orders ----------
create table public.online_order (
  id              uuid primary key default gen_random_uuid(),
  order_no        text not null unique,
  track_key       uuid not null unique default gen_random_uuid(),   -- for the customer's tracking link
  name            text not null,
  mobile          text not null check (mobile ~ '^[6-9][0-9]{9}$'),
  address         text,
  city            text,
  pincode         text check (pincode is null or pincode ~ '^[1-9][0-9]{5}$'),
  area_code       text,
  delivery        text not null check (delivery in ('courier','pickup')),
  payment         text not null check (payment in ('upi','cod')),
  payment_status  text not null default 'pending' check (payment_status in ('pending','paid','cod')),
  payment_ref     text,
  items_total     bigint not null,
  delivery_fee    bigint not null default 0,
  cod_fee         bigint not null default 0,
  total           bigint not null,
  status          text not null default 'new' check (status in ('new','confirmed','packed','shipped','delivered','cancelled')),
  courier         text,
  tracking_no     text,
  note            text,
  owner_note      text,
  customer_id     uuid references public.customer(id),
  sale_bill_id    uuid references public.sale_bill(id),
  timeline        jsonb not null default '[]'::jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index online_order_status_idx on public.online_order (status, created_at desc);
create index online_order_mobile_idx on public.online_order (mobile, created_at desc);
create table public.online_order_line (
  id          bigint generated always as identity primary key,
  order_id    uuid not null references public.online_order(id) on delete cascade,
  variant_id  uuid not null references public.product_variant(id),
  description text not null,
  qty         integer not null check (qty between 1 and 20),
  mrp         bigint not null,
  price       bigint not null
);
create index online_order_line_order_idx on public.online_order_line (order_id);
create table public.order_counter (fy_id uuid primary key references public.financial_year(id), next_no integer not null default 1);
alter table public.online_order      enable row level security;
alter table public.online_order_line enable row level security;
alter table public.order_counter     enable row level security;
create policy oo_owner  on public.online_order      for select to authenticated using (public.is_owner());
create policy ool_owner on public.online_order_line for select to authenticated using (public.is_owner());
create trigger t_online_order_touch before update on public.online_order for each row execute function public.touch_updated_at();
create trigger a_online_order after insert or update on public.online_order for each row execute function public.write_audit();

-- One entry per product, with its colours; each colour has its sizes (in stock or not) and photos.
create or replace function public.shop_catalogue() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(p order by p->>'featured' desc, p->>'name'), '[]'::jsonb) from (
    select jsonb_build_object(
      'id', pr.id, 'name', pr.name, 'brand', b.name, 'category', c.name, 'category_id', c.id,
      'group', coalesce(pc.name, c.name), 'description', pr.web_description, 'featured', pr.web_featured,
      'mrp', pr.mrp_paise, 'price', pr.price_paise,
      'photos', coalesce((select jsonb_agg(ph.path order by ph.sort_order, ph.created_at) from product_photo ph where ph.product_id = pr.id and ph.colour_id is null), '[]'),
      'colours', (select coalesce(jsonb_agg(cl order by cl->>'name'), '[]') from (
          select jsonb_build_object('colour_id', v.colour_id, 'name', coalesce(co.name, ''), 'hex', co.hex,
            'photos', coalesce((select jsonb_agg(ph.path order by ph.sort_order, ph.created_at) from product_photo ph where ph.product_id = pr.id and ph.colour_id is not distinct from v.colour_id and ph.colour_id is not null), '[]'),
            'sizes', jsonb_agg(jsonb_build_object('variant_id', v.id, 'size', v.size, 'sku', v.sku,
                       'mrp', coalesce(v.mrp_paise, pr.mrp_paise), 'price', coalesce(v.price_paise, pr.price_paise),
                       'in_stock', coalesce((select sum(sb.qty) from stock_balance sb where sb.variant_id = v.id), 0)
                                   - coalesce((select sum(ol.qty) from online_order_line ol join online_order o on o.id = ol.order_id
                                               where ol.variant_id = v.id and o.status in ('new','confirmed','packed') and o.sale_bill_id is null), 0) > 0)
                     order by coalesce(ss.ord, 999), v.size)) cl
            from product_variant v left join colour co on co.id = v.colour_id
            left join lateral (select array_position(z.sizes, v.size) ord from size_set z where z.id = pr.size_set_id) ss on true
           where v.product_id = pr.id and v.is_active group by v.colour_id, co.name, co.hex) x)
    ) p
    from product pr join category c on c.id = pr.category_id left join category pc on pc.id = c.parent_id left join brand b on b.id = pr.brand_id
   where pr.is_active and pr.web_visible and exists (select 1 from product_variant v where v.product_id = pr.id and v.is_active)
  ) q
$$;

-- place_order(p): called by the website without login.
-- {name, mobile, address, city, pincode, delivery: courier|pickup, payment: upi|cod, note, items:[{variant_id, qty}]}
create or replace function public.place_order(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare site jsonb := (select value from setting where key = 'site'); f financial_year; n integer;
        v_mobile text := regexp_replace(coalesce(p->>'mobile',''), '\D', '', 'g'); v_pin text := nullif(regexp_replace(coalesce(p->>'pincode',''), '\D', '', 'g'), '');
        v_delivery text := coalesce(p->>'delivery', 'courier'); v_pay text := coalesce(p->>'payment', 'upi');
        area jsonb; it jsonb; v record; items bigint := 0; fee bigint := 0; codfee bigint := 0; o_id uuid := gen_random_uuid(); o_no text;
        avail integer; all_in boolean := true; lines integer := 0; v_status text := 'new'; v_key uuid;
begin
  if not coalesce((site->>'open')::boolean, false) then raise exception 'The online shop is closed right now. Please message us on WhatsApp.'; end if;
  if length(trim(coalesce(p->>'name',''))) < 2 then raise exception 'Please enter your name'; end if;
  if v_mobile ~ '^91[6-9][0-9]{9}$' then v_mobile := substr(v_mobile, 3); end if;
  if v_mobile !~ '^[6-9][0-9]{9}$' then raise exception 'Please enter a 10-digit mobile number'; end if;
  if (select count(*) from online_order where mobile = v_mobile and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Too many orders from this number. Please message us on WhatsApp.';
  end if;
  if v_delivery not in ('courier','pickup') then raise exception 'Choose delivery or pickup'; end if;
  if v_delivery = 'pickup' and not coalesce((site#>>'{delivery,pickup}')::boolean, false) then raise exception 'Shop pickup is not available'; end if;
  if v_delivery = 'courier' then
    if length(trim(coalesce(p->>'address',''))) < 8 then raise exception 'Please enter your full address'; end if;
    if v_pin is null or v_pin !~ '^[1-9][0-9]{5}$' then raise exception 'Please enter a 6-digit pincode'; end if;
    select a into area from jsonb_array_elements(coalesce(site#>'{delivery,areas}', '[]')) a
     where (a->>'code' = 'TN' and v_pin ~ '^6[0-4]') or (a->>'code' = 'PY' and v_pin ~ '^60[59]') or a->>'code' = 'IN'
     order by case a->>'code' when 'IN' then 2 else 1 end limit 1;
    if area is null then raise exception 'Sorry, we do not deliver to pincode % yet. Message us on WhatsApp.', v_pin; end if;
  end if;
  if v_pay = 'upi' and not coalesce((site#>>'{payments,upi}')::boolean, false) then raise exception 'UPI payment is not available'; end if;
  if v_pay = 'cod' and not coalesce((site#>>'{payments,cod}')::boolean, false) then raise exception 'Cash on delivery is not available'; end if;
  if v_pay not in ('upi','cod') then raise exception 'Choose a payment method'; end if;

  select * into f from financial_year where is_current;
  insert into order_counter (fy_id) values (f.id) on conflict do nothing;
  update order_counter set next_no = next_no + 1 where fy_id = f.id returning next_no - 1 into n;
  o_no := 'ON/' || f.label || '/' || lpad(n::text, 4, '0');

  insert into online_order (id, order_no, name, mobile, address, city, pincode, area_code, delivery, payment, items_total, total, note,
                            customer_id, timeline)
  values (o_id, o_no, trim(p->>'name'), v_mobile, nullif(trim(p->>'address'),''), nullif(trim(p->>'city'),''), v_pin, area->>'code',
          v_delivery, v_pay, 0, 0, left(nullif(trim(p->>'note'),''), 500),
          (select id from customer where mobile = v_mobile),
          jsonb_build_array(jsonb_build_object('at', now(), 'status', 'new', 'by', 'customer')))
  returning track_key into v_key;

  for it in select * from jsonb_array_elements(coalesce(p->'items','[]')) loop
    select pv.id, pr.name, pv.size, co.name colour, coalesce(pv.mrp_paise, pr.mrp_paise) mrp, coalesce(pv.price_paise, pr.price_paise) price
      into v from product_variant pv join product pr on pr.id = pv.product_id left join colour co on co.id = pv.colour_id
     where pv.id = (it->>'variant_id')::uuid and pv.is_active and pr.is_active and pr.web_visible;
    if v.id is null then raise exception 'An item in your cart is no longer available. Please remove it and try again.'; end if;
    if coalesce((it->>'qty')::int, 0) not between 1 and 20 then raise exception 'Wrong quantity'; end if;
    avail := coalesce((select sum(qty) from stock_balance where variant_id = v.id), 0)
           - coalesce((select sum(ol.qty) from online_order_line ol join online_order o on o.id = ol.order_id
                        where ol.variant_id = v.id and o.status in ('new','confirmed','packed') and o.sale_bill_id is null and o.id <> o_id), 0);
    if avail < (it->>'qty')::int then all_in := false; end if;
    insert into online_order_line (order_id, variant_id, description, qty, mrp, price)
    values (o_id, v.id, trim(concat_ws(' ', v.name, nullif(concat_ws(' / ', nullif(v.size,''), v.colour), ''))), (it->>'qty')::int, v.mrp, v.price);
    items := items + v.price * (it->>'qty')::int; lines := lines + 1;
  end loop;
  if lines = 0 then raise exception 'Your cart is empty'; end if;

  if v_delivery = 'courier' then
    fee := case when (area->>'free_above')::bigint is not null and items >= (area->>'free_above')::bigint then 0 else coalesce((area->>'fee')::bigint, 0) end;
  end if;
  if v_pay = 'cod' then
    if items > coalesce((site#>>'{payments,cod_max}')::bigint, 999999999) then
      raise exception 'Cash on delivery is available up to ₹%. Please pay by UPI.', (site#>>'{payments,cod_max}')::bigint / 100;
    end if;
    codfee := coalesce((site#>>'{payments,cod_fee}')::bigint, 0);
  end if;
  if coalesce((site->>'auto_confirm')::boolean, false) and all_in then v_status := 'confirmed'; end if;

  update online_order set items_total = items, delivery_fee = fee, cod_fee = codfee, total = items + fee + codfee,
         status = v_status, payment_status = case when v_pay = 'cod' then 'cod' else 'pending' end,
         timeline = case when v_status = 'confirmed' then timeline || jsonb_build_object('at', now(), 'status', 'confirmed', 'by', 'auto') else timeline end
   where id = o_id;
  return jsonb_build_object('order_no', o_no, 'track_key', v_key, 'total', items + fee + codfee, 'items_total', items,
                            'delivery_fee', fee, 'cod_fee', codfee, 'status', v_status, 'all_in_stock', all_in);
end $$;

-- Customer's tracking page
create or replace function public.track_order(p_key uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('order_no', o.order_no, 'status', o.status, 'payment', o.payment, 'payment_status', o.payment_status,
    'total', o.total, 'items_total', o.items_total, 'delivery_fee', o.delivery_fee, 'cod_fee', o.cod_fee, 'delivery', o.delivery,
    'courier', o.courier, 'tracking_no', o.tracking_no, 'created_at', o.created_at, 'name', o.name,
    'timeline', (select jsonb_agg(e - 'by' - 'note') from jsonb_array_elements(o.timeline) e),
    'items', (select jsonb_agg(jsonb_build_object('description', l.description, 'qty', l.qty, 'price', l.price) order by l.id) from online_order_line l where l.order_id = o.id),
    'bill_no', (select bill_no from sale_bill where id = o.sale_bill_id))
  from online_order o where o.track_key = p_key
$$;

-- Owner: move an order along
create or replace function public.update_order(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare o online_order; v_status text := nullif(p->>'status','');
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  select * into o from online_order where id = (p->>'id')::uuid for update;
  if o.id is null then raise exception 'Order not found'; end if;
  if v_status is not null and v_status not in ('new','confirmed','packed','shipped','delivered','cancelled') then raise exception 'Wrong status'; end if;
  if v_status = 'cancelled' and o.sale_bill_id is not null and exists (select 1 from sale_bill where id = o.sale_bill_id and status = 'final') then
    raise exception 'This order has a bill (%). Cancel the bill in Sales first.', (select bill_no from sale_bill where id = o.sale_bill_id);
  end if;
  update online_order set
    status = coalesce(v_status, status),
    payment_status = coalesce(nullif(p->>'payment_status',''), payment_status),
    payment_ref = case when p ? 'payment_ref' then nullif(trim(p->>'payment_ref'),'') else payment_ref end,
    courier = case when p ? 'courier' then nullif(trim(p->>'courier'),'') else courier end,
    tracking_no = case when p ? 'tracking_no' then nullif(trim(p->>'tracking_no'),'') else tracking_no end,
    owner_note = case when p ? 'owner_note' then nullif(trim(p->>'owner_note'),'') else owner_note end,
    timeline = case when v_status is not null and v_status <> o.status
                    then timeline || jsonb_build_object('at', now(), 'status', v_status, 'by', 'owner') else timeline end
   where id = o.id;
end $$;

-- Owner: turn an order into a GST bill (takes stock out). UPI paid → UPI; cash on delivery → customer credit until the courier pays.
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
  if o.payment = 'upi' and o.payment_status <> 'paid' then raise exception 'Mark the UPI payment as received first'; end if;
  select jsonb_agg(jsonb_build_object('variant_id', variant_id, 'qty', qty, 'unit_price', price) order by id) into lines
    from online_order_line where order_id = o.id;
  res := public.create_sale(jsonb_build_object(
    'client_uuid', gen_random_uuid(), 'counter_id', p_counter, 'staff_id', p_staff,
    'customer', jsonb_build_object('mobile', o.mobile, 'name', o.name),
    'lines', lines, 'note', 'Online order ' || o.order_no,
    'payments', jsonb_build_array(jsonb_build_object('mode', case when o.payment = 'upi' then 'upi' else 'credit' end,
                                                     'amount', round(o.items_total / 100.0) * 100, 'ref', o.order_no))));
  update online_order set sale_bill_id = (res->>'id')::uuid,
         customer_id = (select customer_id from sale_bill where id = (res->>'id')::uuid),
         status = case when status in ('new','confirmed') then 'packed' else status end,
         timeline = timeline || jsonb_build_object('at', now(), 'status', 'billed', 'by', 'owner', 'note', res->>'bill_no')
   where id = o.id;
  -- delivery / COD charges are booked as income: UPI → bank, COD → customer owes it with the bill
  if o.delivery_fee + o.cod_fee > 0 then
    perform public.save_voucher(jsonb_build_object('vtype', case when o.payment = 'upi' then 'RECEIPT' else 'JOURNAL' end,
      'customer_id', (select customer_id from sale_bill where id = (res->>'id')::uuid),
      'narration', 'Delivery charges · ' || o.order_no || ' · ' || (res->>'bill_no'),
      'lines', jsonb_build_array(
        jsonb_build_object('ledger_id', public.sys_ledger(case when o.payment = 'upi' then 'bank' else 'customer_dues' end), 'amount', o.delivery_fee + o.cod_fee),
        jsonb_build_object('ledger_id', public.sys_ledger('delivery_income'), 'amount', -(o.delivery_fee + o.cod_fee)))));
  end if;
  return res;
end $$;

do $$ declare f text; begin
  foreach f in array array['site_public()','shop_catalogue()','place_order(jsonb)','track_order(uuid)'] loop
    execute format('revoke execute on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
  foreach f in array array['update_order(jsonb)','bill_online_order(uuid, uuid, uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
