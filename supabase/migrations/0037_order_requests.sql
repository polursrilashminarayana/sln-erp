-- Customers ask to cancel or exchange from their order page; the owner sees the request in Online orders.
-- Only adds a column and two functions; existing orders are not changed.
alter table public.online_order add column if not exists request jsonb;

create or replace function public.order_request(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o online_order; v_kind text := p->>'kind'; v_reason text := left(trim(coalesce(p->>'reason','')), 300); v_at timestamptz; r jsonb;
begin
  select * into o from online_order where track_key = (p->>'key')::uuid for update;
  if o.id is null then raise exception 'Order not found'; end if;
  if v_kind is null or v_kind not in ('cancel','exchange') then raise exception 'Wrong request'; end if;
  if v_reason = '' then raise exception 'Please tell us the reason'; end if;
  if o.request is not null and not coalesce((o.request->>'done')::boolean, false) then raise exception 'We already have your request. We will contact you soon.'; end if;
  if v_kind = 'cancel' and o.status not in ('new','confirmed','packed') then raise exception 'This order is already sent. You can ask for an exchange after it arrives.'; end if;
  if v_kind = 'exchange' then
    if o.status <> 'delivered' then raise exception 'You can ask for an exchange after the order is delivered.'; end if;
    select max((e->>'at')::timestamptz) into v_at from jsonb_array_elements(o.timeline) e where e->>'status' = 'delivered';
    if coalesce(v_at, o.updated_at) < now() - interval '7 days' then raise exception 'The 7 days for exchange are over. Please message us on WhatsApp.'; end if;
  end if;
  r := jsonb_build_object('kind', v_kind, 'reason', v_reason, 'at', now(), 'done', false);
  update online_order set request = r where id = o.id;
  return r;
end $$;

create or replace function public.close_order_request(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  update online_order set request = request || jsonb_build_object('done', true, 'done_at', now()) where id = p_order and request is not null;
end $$;

create or replace function public.track_order(p_key uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('order_no', o.order_no, 'status', o.status, 'payment', o.payment, 'payment_status', o.payment_status,
    'total', o.total, 'items_total', o.items_total, 'delivery_fee', o.delivery_fee, 'cod_fee', o.cod_fee, 'delivery', o.delivery,
    'discount', o.discount, 'coupon_code', o.coupon_code, 'request', o.request,
    'courier', o.courier, 'tracking_no', o.tracking_no, 'created_at', o.created_at, 'name', o.name,
    'timeline', (select jsonb_agg(e - 'by' - 'note') from jsonb_array_elements(o.timeline) e),
    'items', (select jsonb_agg(jsonb_build_object('description', l.description, 'qty', l.qty, 'price', l.price) order by l.id) from online_order_line l where l.order_id = o.id),
    'bill_no', (select bill_no from sale_bill where id = o.sale_bill_id))
  from online_order o where o.track_key = p_key
$$;

revoke execute on function public.order_request(jsonb) from public;
grant execute on function public.order_request(jsonb) to anon, authenticated;
revoke execute on function public.close_order_request(uuid) from public, anon;
grant execute on function public.close_order_request(uuid) to authenticated;
