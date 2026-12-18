// Courier booking through Shiprocket for website orders.
// The Shiprocket login is kept in the database (setting "courier", owner only) and never sent to the browser.
// Only an active owner of the ERP can call this function.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const SR = 'https://apiv2.shiprocket.in/v1/external';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

type Cfg = { email: string; password: string; pickup_location: string; pickup_pincode: string; weight_g: number;
  length_cm: number; breadth_cm: number; height_cm: number; token: string; token_at: string | null };
// deno-lint-ignore no-explicit-any
type Any = any;

class Fail extends Error {}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

    // who is calling?
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: who } = await db.auth.getUser(jwt);
    if (!who?.user) return json({ error: 'Please sign in again' }, 401);
    const { data: me } = await db.from('app_user').select('role,is_active').eq('id', who.user.id).single();
    if (!me || me.role !== 'owner' || !me.is_active) return json({ error: 'Owner only' }, 403);

    const body = await req.json().catch(() => ({}));
    const { data: s } = await db.from('setting').select('value').eq('key', 'courier').single();
    const cfg = (s?.value ?? {}) as Cfg;
    if (!cfg.email || !cfg.password) throw new Fail('Save the Shiprocket API user email and password first');

    async function token(fresh = false): Promise<string> {
      const age = cfg.token_at ? Date.now() - Date.parse(cfg.token_at) : Infinity;
      if (!fresh && cfg.token && age < 8 * 864e5) return cfg.token;
      const r = await fetch(`${SR}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cfg.email, password: cfg.password }) });
      const d: Any = await r.json().catch(() => ({}));
      if (!r.ok || !d.token) throw new Fail('Shiprocket did not accept the API user email or password');
      cfg.token = d.token; cfg.token_at = new Date().toISOString();
      await db.from('setting').update({ value: cfg }).eq('key', 'courier');
      return d.token;
    }
    async function sr(method: string, path: string, payload?: unknown): Promise<Any> {
      let tk = await token();
      for (let i = 0; i < 2; i++) {
        const r = await fetch(`${SR}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tk}` },
          body: payload === undefined ? undefined : JSON.stringify(payload) });
        if (r.status === 401 && i === 0) { tk = await token(true); continue; }
        const d: Any = await r.json().catch(() => ({}));
        if (!r.ok) {
          const errs = d?.errors ? Object.values(d.errors).flat().join(' ') : '';
          throw new Fail(`Shiprocket: ${d?.message ?? r.statusText}${errs ? ' — ' + errs : ''}`);
        }
        return d;
      }
    }

    const action = String(body.action ?? '');
    if (action === 'test') {
      const d = await sr('GET', '/settings/company/pickup');
      const list = (d?.data?.shipping_address ?? []).map((a: Any) => ({ name: a.pickup_location, pincode: a.pin_code, city: a.city }));
      return json({ ok: true, pickups: list });
    }

    // the rest work on one website order
    const { data: o } = await db.from('online_order').select('*, lines:online_order_line(qty, price, description, variant:product_variant(sku, product:product(hsn_code)))')
      .eq('id', body.order_id).single();
    if (!o) throw new Fail('Order not found');
    const ship: Any = o.ship ?? {};
    const weight = Math.max(50, Number(body.weight_g ?? ship.weight_g ?? cfg.weight_g ?? 500));
    const cod = o.payment === 'cod' && o.payment_status !== 'paid';

    async function saveShip(patch: Any, extra: Any = {}, note?: string) {
      const next = { ...ship, ...patch };
      const timeline = note ? [...(o.timeline ?? []), { at: new Date().toISOString(), status: extra.status ?? 'courier', by: 'owner', note }] : o.timeline;
      await db.from('online_order').update({ ship: next, timeline, updated_at: new Date().toISOString(), ...extra }).eq('id', o.id);
      return next;
    }

    if (action === 'rates') {
      const q = new URLSearchParams({ pickup_postcode: cfg.pickup_pincode || '606803', delivery_postcode: o.pincode,
        weight: (weight / 1000).toFixed(2), cod: cod ? '1' : '0', declared_value: String(Math.round(o.total / 100)) });
      const d = await sr('GET', `/courier/serviceability/?${q}`);
      const list = (d?.data?.available_courier_companies ?? []).map((c: Any) => ({
        id: c.courier_company_id, name: c.courier_name, rate: Math.round(Number(c.rate ?? c.freight_charge ?? 0) * 100),
        days: c.estimated_delivery_days ?? c.etd ?? '', rating: c.rating ?? null,
      })).sort((a: Any, b: Any) => a.rate - b.rate);
      return json({ couriers: list, recommended: d?.data?.recommended_courier_company_id ?? null, weight_g: weight });
    }

    if (action === 'book') {
      let cur = ship;
      if (!cur.shipment_id) {
        const { data: co } = await db.from('company').select('email').eq('id', 1).single();
        if (!co?.email) throw new Fail('Add the shop email in Shop details first (Shiprocket needs it)');
        const items = (o.lines ?? []).map((l: Any) => ({ name: l.description.slice(0, 100), sku: l.variant?.sku ?? 'ITEM', units: l.qty,
          selling_price: (l.price / 100).toFixed(2), hsn: l.variant?.product?.hsn_code ?? '' }));
        const now = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
        const d = await sr('POST', '/orders/create/adhoc', {
          order_id: o.order_no, order_date: now, pickup_location: cfg.pickup_location || 'Primary',
          billing_customer_name: o.name, billing_last_name: '', billing_address: o.address, billing_city: o.city || o.area_code || 'Tamil Nadu',
          billing_pincode: o.pincode, billing_state: 'Tamil Nadu', billing_country: 'India', billing_email: co.email,
          billing_phone: o.mobile, shipping_is_billing: true, order_items: items, payment_method: cod ? 'COD' : 'Prepaid',
          shipping_charges: ((o.delivery_fee + o.cod_fee) / 100).toFixed(2), sub_total: (o.items_total / 100).toFixed(2),
          length: cfg.length_cm || 30, breadth: cfg.breadth_cm || 25, height: cfg.height_cm || 4, weight: (weight / 1000).toFixed(2),
        });
        if (!d?.shipment_id) throw new Fail(`Shiprocket did not create the shipment: ${d?.message ?? ''}`);
        cur = await saveShip({ sr_order_id: d.order_id, shipment_id: d.shipment_id, weight_g: weight });
      }
      if (!cur.awb) {
        const payload: Any = { shipment_id: String(cur.shipment_id) };
        if (body.courier_id) payload.courier_id = String(body.courier_id);
        const d = await sr('POST', '/courier/assign/awb', payload);
        const a = d?.response?.data ?? {};
        if (!a.awb_code) throw new Fail(`No AWB: ${d?.message ?? d?.response?.data?.awb_assign_error ?? 'courier not available'}`);
        cur = await saveShip({ awb: a.awb_code, courier_id: a.courier_company_id, courier_name: a.courier_name, booked_at: new Date().toISOString() },
          { courier: a.courier_name, tracking_no: a.awb_code }, `Courier booked · ${a.courier_name} · ${a.awb_code}`);
      }
      if (!cur.pickup) {
        try {
          const d = await sr('POST', '/courier/generate/pickup', { shipment_id: [cur.shipment_id] });
          cur = await saveShip({ pickup: d?.response?.pickup_scheduled_date ?? 'requested' });
        } catch (e) { cur = await saveShip({ pickup_note: String((e as Error).message) }); }
      }
      if (!cur.label_url) {
        const d = await sr('POST', '/courier/generate/label', { shipment_id: [cur.shipment_id] });
        if (d?.label_url) cur = await saveShip({ label_url: d.label_url });
      }
      return json({ ship: cur });
    }

    if (action === 'label') {
      if (!ship.shipment_id) throw new Fail('Book the courier first');
      const d = await sr('POST', '/courier/generate/label', { shipment_id: [ship.shipment_id] });
      return json({ ship: await saveShip({ label_url: d?.label_url ?? ship.label_url }) });
    }

    if (action === 'track') {
      if (!ship.awb) throw new Fail('Book the courier first');
      const d = await sr('GET', `/courier/track/awb/${encodeURIComponent(ship.awb)}`);
      const td = d?.tracking_data ?? {};
      const st = td?.shipment_track?.[0]?.current_status ?? td?.shipment_status_text ?? '';
      const extra: Any = {};
      let note: string | undefined;
      if (/delivered/i.test(st) && !/undelivered|not delivered|rto/i.test(st) && o.status !== 'delivered') { extra.status = 'delivered'; note = st; }
      else if (/picked|transit|out for delivery|shipped|reached/i.test(st) && ['new', 'confirmed', 'packed'].includes(o.status)) { extra.status = 'shipped'; note = st; }
      return json({ ship: await saveShip({ last_status: st, track_url: td?.track_url ?? ship.track_url, tracked_at: new Date().toISOString() }, extra, note),
        activities: (td?.shipment_track_activities ?? []).slice(0, 8).map((a: Any) => ({ at: a.date, what: a.activity, where: a.location })) });
    }

    if (action === 'cancel') {
      if (!ship.sr_order_id) throw new Fail('Nothing booked');
      await sr('POST', '/orders/cancel', { ids: [ship.sr_order_id] });
      await db.from('online_order').update({ ship: { cancelled: ship.awb ?? true }, courier: null, tracking_no: null,
        timeline: [...(o.timeline ?? []), { at: new Date().toISOString(), status: 'courier', by: 'owner', note: 'Courier booking cancelled' }] }).eq('id', o.id);
      return json({ ship: {} });
    }

    throw new Fail('Unknown action');
  } catch (e) {
    const m = e instanceof Fail ? e.message : `Courier error: ${(e as Error).message}`;
    return json({ error: m }, 200);
  }
});
