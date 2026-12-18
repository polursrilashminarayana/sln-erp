-- 0019: sell to other countries (switched off until the owner turns it on) + all-India delivery.
-- Abroad orders: courier (Shiprocket X), paid by bank transfer, delivery charge per country.
alter table public.online_order add column if not exists country text;
alter table public.online_order drop constraint if exists online_order_mobile_check,
  add constraint online_order_mobile_check check (mobile ~ '^[6-9][0-9]{9}$' or (country is not null and mobile ~ '^[0-9]{7,15}$'));
alter table public.online_order drop constraint if exists online_order_pincode_check,
  add constraint online_order_pincode_check check (pincode is null or pincode ~ '^[1-9][0-9]{5}$' or (country is not null and pincode ~ '^[A-Z0-9 -]{2,12}$'));
alter table public.online_order drop constraint if exists online_order_payment_check,
  add constraint online_order_payment_check check (payment in ('upi','cod','bank'));

-- settings: abroad block (off), bank-transfer note, and Rest of India delivery
update public.setting set value = jsonb_set(value, '{delivery,abroad}', jsonb_build_object(
    'on', false, 'courier', 'Shiprocket X',
    'countries', (select jsonb_agg(jsonb_build_object('name', n, 'fee', null, 'days', '7–12 days')) from unnest(array[
      'United Arab Emirates','Saudi Arabia','Qatar','Kuwait','Oman','Bahrain','Singapore','Malaysia','Sri Lanka',
      'United States','United Kingdom','Canada','Australia']) n)))
 where key = 'site' and value #> '{delivery,abroad}' is null;
update public.setting set value = jsonb_set(value, '{payments,bank_note}', '""'::jsonb)
 where key = 'site' and value #> '{payments,bank_note}' is null;
update public.setting set value = jsonb_set(value, '{delivery,areas}', (value #> '{delivery,areas}') ||
    jsonb_build_array(jsonb_build_object('code', 'IN', 'name', 'Rest of India', 'fee', 12000, 'free_above', null, 'days', '5–8 days')))
 where key = 'site' and not exists (select 1 from jsonb_array_elements(value #> '{delivery,areas}') a where a->>'code' = 'IN');

-- place_order(p): + country (abroad), payment 'bank'
create or replace function public.place_order(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare site jsonb := (select value from setting where key = 'site'); f financial_year; n integer;
        v_mobile text := regexp_replace(coalesce(p->>'mobile',''), '\D', '', 'g'); v_pin text := nullif(regexp_replace(coalesce(p->>'pincode',''), '\D', '', 'g'), '');
        v_delivery text := coalesce(p->>'delivery', 'courier'); v_pay text := coalesce(p->>'payment', 'upi');
        v_country text := nullif(trim(coalesce(p->>'country','')), ''); v_post text := nullif(upper(trim(coalesce(p->>'pincode',''))), '');
        area jsonb; it jsonb; v record; items bigint := 0; fee bigint := 0; codfee bigint := 0; o_id uuid := gen_random_uuid(); o_no text;
        avail integer; all_in boolean := true; lines integer := 0; v_status text := 'new'; v_key uuid;
begin
  if not coalesce((site->>'open')::boolean, false) then raise exception 'The online shop is closed right now. Please message us on WhatsApp.'; end if;
  if length(trim(coalesce(p->>'name',''))) < 2 then raise exception 'Please enter your name'; end if;
  if lower(coalesce(v_country,'')) in ('india','in','bharat') then v_country := null; end if;
  if v_country is null then
    if v_mobile ~ '^91[6-9][0-9]{9}$' then v_mobile := substr(v_mobile, 3); end if;
    if v_mobile !~ '^[6-9][0-9]{9}$' then raise exception 'Please enter a 10-digit mobile number'; end if;
  else
    if v_mobile !~ '^[0-9]{7,15}$' then raise exception 'Please enter your mobile number with country code'; end if;
  end if;
  if (select count(*) from online_order where mobile = v_mobile and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Too many orders from this number. Please message us on WhatsApp.';
  end if;
  if v_delivery not in ('courier','pickup') then raise exception 'Choose delivery or pickup'; end if;
  if v_delivery = 'pickup' and not coalesce((site#>>'{delivery,pickup}')::boolean, false) then raise exception 'Shop pickup is not available'; end if;
  if v_country is not null then
    if not coalesce((site#>>'{delivery,abroad,on}')::boolean, false) then raise exception 'Sorry, we deliver only in India right now. Message us on WhatsApp.'; end if;
    select a into area from jsonb_array_elements(coalesce(site#>'{delivery,abroad,countries}', '[]')) a where lower(a->>'name') = lower(v_country) limit 1;
    if area is null then raise exception 'Sorry, we do not deliver to % yet. Message us on WhatsApp.', v_country; end if;
    area := area || jsonb_build_object('code', 'WORLD');
    v_country := area->>'name';
    if v_delivery <> 'courier' then raise exception 'Orders from abroad go by courier'; end if;
    if length(trim(coalesce(p->>'address',''))) < 8 then raise exception 'Please enter your full address'; end if;
    if v_post is null or v_post !~ '^[A-Z0-9 -]{2,12}$' then raise exception 'Please enter your postal code'; end if;
    if v_pay <> 'bank' then raise exception 'Orders from abroad are paid by bank transfer'; end if;
    v_pin := v_post;
  elsif v_delivery = 'courier' then
    if length(trim(coalesce(p->>'address',''))) < 8 then raise exception 'Please enter your full address'; end if;
    if v_pin is null or v_pin !~ '^[1-9][0-9]{5}$' then raise exception 'Please enter a 6-digit pincode'; end if;
    select a into area from jsonb_array_elements(coalesce(site#>'{delivery,areas}', '[]')) a
     where (a->>'code' = 'TN' and v_pin ~ '^6[0-4]') or (a->>'code' = 'PY' and v_pin ~ '^60[59]') or a->>'code' = 'IN'
     order by case a->>'code' when 'IN' then 2 else 1 end limit 1;
    if area is null then raise exception 'Sorry, we do not deliver to pincode % yet. Message us on WhatsApp.', v_pin; end if;
  end if;
  if v_pay = 'upi' and not coalesce((site#>>'{payments,upi}')::boolean, false) then raise exception 'UPI payment is not available'; end if;
  if v_pay = 'cod' and not coalesce((site#>>'{payments,cod}')::boolean, false) then raise exception 'Cash on delivery is not available'; end if;
  if v_pay = 'bank' and v_country is null then raise exception 'Bank transfer is for orders from abroad'; end if;
  if v_pay not in ('upi','cod','bank') then raise exception 'Choose a payment method'; end if;

  select * into f from financial_year where is_current;
  insert into order_counter (fy_id) values (f.id) on conflict do nothing;
  update order_counter set next_no = next_no + 1 where fy_id = f.id returning next_no - 1 into n;
  o_no := 'ON/' || f.label || '/' || lpad(n::text, 4, '0');

  insert into online_order (id, order_no, name, mobile, address, city, pincode, area_code, country, delivery, payment, items_total, total, note,
                            customer_id, timeline)
  values (o_id, o_no, trim(p->>'name'), v_mobile, nullif(trim(p->>'address'),''), nullif(trim(p->>'city'),''), v_pin, area->>'code', v_country,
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
    'lines', lines, 'note', 'Online order ' || o.order_no,
    'payments', jsonb_build_array(jsonb_build_object('mode', case when o.payment in ('upi','bank') then 'upi' else 'credit' end,
                                                     'amount', round(o.items_total / 100.0) * 100, 'ref', o.order_no))));
  update online_order set sale_bill_id = (res->>'id')::uuid,
         customer_id = (select customer_id from sale_bill where id = (res->>'id')::uuid),
         status = case when status in ('new','confirmed') then 'packed' else status end,
         timeline = timeline || jsonb_build_object('at', now(), 'status', 'billed', 'by', 'owner', 'note', res->>'bill_no')
   where id = o.id;
  -- delivery / COD charges are booked as income: UPI → bank, COD → customer owes it with the bill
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

