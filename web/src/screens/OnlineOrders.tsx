import { shopImageUrl } from '../lib/image';
import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { rs } from '../lib/gst';
import { inDateTime } from '../lib/format';
import { whatsappUrl } from '../components/Receipt';
import { CourierBox, CourierSetup, type CourierCfg, type Ship } from '../components/Courier';

type Status = 'new' | 'confirmed' | 'packed' | 'shipped' | 'delivered' | 'cancelled';
interface Line { id: number; description: string; qty: number; price: number; mrp: number; variant_id: string; design?: number | null }
interface Order {
  id: string; order_no: string; track_key: string; name: string; mobile: string; address: string | null; city: string | null; pincode: string | null;
  delivery: 'courier' | 'pickup'; payment: 'upi' | 'cod' | 'bank'; country?: string | null; payment_status: 'pending' | 'paid' | 'cod'; payment_ref: string | null;
  items_total: number; discount?: number; coupon_code?: string | null; delivery_fee: number; cod_fee: number; total: number; status: Status; courier: string | null; tracking_no: string | null;
  note: string | null; owner_note: string | null; sale_bill_id: string | null; timeline: { at: string; status: string; by?: string; note?: string }[];
  created_at: string; online_order_line: Line[]; bill: { bill_no: string; status: string } | null; ship: Ship; request?: { kind: 'cancel' | 'exchange'; reason: string; at: string; done?: boolean } | null;
}
const COLS: Status[] = ['new', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled'];
const asks = (o: Order) => !!o.request && !o.request.done;
const NEXT: Partial<Record<Status, Status>> = { new: 'confirmed', confirmed: 'packed', packed: 'shipped', shipped: 'delivered' };
const trackUrl = (k: string) => `${location.origin}${import.meta.env.BASE_URL}shop.html#/track/${k}`;

export default function OnlineOrders() {
  const { t } = useSession();
  const [orders, setOrders] = useState<Order[]>([]);
  const [col, setCol] = useState<Status | 'asks'>('new');
  const [open, setOpen] = useState<string | null>(null);
  const [staff, setStaff] = useState<{ id: string; name: string }[]>([]);
  const [counters, setCounters] = useState<{ id: string; code: string; name: string }[]>([]);
  const [msg, setMsg] = useState('');
  const [cc, setCc] = useState<CourierCfg | null>(null);
  const [setup, setSetup] = useState(false);

  async function load() {
    const { data, error } = await supabase.from('online_order')
      .select('*,online_order_line(*),bill:sale_bill(bill_no,status)').order('created_at', { ascending: false }).limit(300);
    if (error) setMsg(error.message); else setOrders((data as unknown as Order[]) ?? []);
  }
  useEffect(() => {
    void load();
    void supabase.from('staff').select('id,name').eq('is_active', true).order('sort_order').then(({ data }) => setStaff(data ?? []));
    void supabase.from('counter').select('id,code,name').eq('is_active', true).order('code').then(({ data }) => setCounters(data ?? []));
    void supabase.rpc('courier_cfg').then(({ data }) => setCc((data as CourierCfg) ?? null));
    const id = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 30000);
    return () => clearInterval(id);
  }, []);

  const count = (s: Status) => orders.filter((o) => o.status === s).length;
  const list = orders.filter((o) => (col === 'asks' ? asks(o) : o.status === col));
  const o = orders.find((x) => x.id === open);

  return (
    <section>
      <div className="row gap wrap"><h1 className="grow">{t('onlineOrders')}</h1><button className="btn ghost" onClick={() => setSetup(!setup)}>🚚 {t('courierSetup')}</button><button className="btn ghost" onClick={() => void load()}>↻</button></div>
      {setup && <CourierSetup onClose={(c) => { setSetup(false); if (c) setCc(c); }} />}
      <div className="tabs">{COLS.map((s) => <button key={s} className={col === s ? 'tab on' : 'tab'} onClick={() => { setCol(s); setOpen(null); }}>{t(`os_${s}` as never)} ({count(s)})</button>)}{(orders.some(asks) || col === 'asks') && <button className={col === 'asks' ? 'tab on' : 'tab'} onClick={() => { setCol('asks'); setOpen(null); }}>🔔 {t('reqTab')} ({orders.filter(asks).length})</button>}</div>
      <span className="msg">{msg}</span>
      <div className={o ? 'orders-split' : ''}>
        <div className="card flush">
          <table className="list">
            <tbody>
              {list.map((x) => (
                <tr key={x.id} className={`click ${open === x.id ? 'sel' : ''}`} onClick={() => setOpen(x.id)}>
                  <td><b className="mono">{x.order_no}</b>{asks(x) && ' 🔔'}<div className="small muted">{inDateTime(x.created_at)}</div></td>
                  <td>{x.name}<div className="small muted">{x.delivery === 'pickup' ? t('shopPickup') : `${x.city ?? ''} ${x.pincode ?? ''}`}</div></td>
                  <td className="num"><b>{rs(x.total)}</b><div className="small">{x.payment !== 'cod' ? (x.payment_status === 'paid' ? <span className="ok-text">{x.payment === 'bank' ? t('bankTransfer') : 'UPI'} ✓</span> : <span className="warn">{x.payment === 'bank' ? t('bankTransfer') : 'UPI'} ?</span>) : 'COD'}{x.country ? ` · ${x.country}` : ''}</div></td>
                  <td className="small nowrap">🛍 × {x.online_order_line.reduce((s, l) => s + l.qty, 0)}{x.bill && <div className="mono">{x.bill.bill_no}</div>}</td>
                </tr>
              ))}
              {list.length === 0 && <tr><td className="muted pad">{t('noOrders')}</td></tr>}
            </tbody>
          </table>
        </div>
        {o && <Detail o={o} staff={staff} counters={counters} courierReady={!!cc?.email && !!cc?.has_password} onDone={(m) => { setMsg(m); void load(); }} />}
      </div>
      <p className="small muted">{t('ordersHelp')}</p>
    </section>
  );
}

function Detail({ o, staff, counters, courierReady, onDone }: { o: Order; staff: { id: string; name: string }[]; counters: { id: string; code: string; name: string }[]; courierReady: boolean; onDone: (m: string) => void }) {
  const { t } = useSession();
  const [utr, setUtr] = useState(o.payment_ref ?? '');
  const [courier, setCourier] = useState(o.courier ?? '');
  const [trk, setTrk] = useState(o.tracking_no ?? '');
  const [note, setNote] = useState(o.owner_note ?? '');
  const [staffId, setStaffId] = useState(() => localStorage.getItem('sln.onlineStaff') ?? '');
  const [counterId, setCounterId] = useState(() => localStorage.getItem('sln.onlineCounter') ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setUtr(o.payment_ref ?? ''); setCourier(o.courier ?? ''); setTrk(o.tracking_no ?? ''); setNote(o.owner_note ?? ''); }, [o.id, o.courier, o.tracking_no]); // eslint-disable-line react-hooks/exhaustive-deps

  async function upd(p: Record<string, unknown>, done = t('saved')) {
    setBusy(true);
    const { error } = await supabase.rpc('update_order', { p: { id: o.id, ...p } });
    setBusy(false); onDone(error ? error.message : done);
  }
  async function makeBill() {
    const c = counterId || counters[0]?.id;
    if (!staffId) return onDone(t('chooseStaff'));
    localStorage.setItem('sln.onlineStaff', staffId); if (c) localStorage.setItem('sln.onlineCounter', c);
    setBusy(true);
    const { data, error } = await supabase.rpc('bill_online_order', { p_order: o.id, p_counter: c, p_staff: staffId });
    setBusy(false); onDone(error ? error.message : `${t('billMade')} ${(data as { bill_no: string }).bill_no}`);
  }
  const msgFor = (s: string) => {
    const head = `Hello ${o.name.split(' ')[0]}, your order ${o.order_no} from Sri Lashmi Narayana Silks & Readymades`;
    const tail = `\nTrack: ${trackUrl(o.track_key)}`;
    if (s === 'confirmed') return `${head} is confirmed ✅. Total ${rs(o.total)}${o.payment !== 'cod' && o.payment_status !== 'paid' ? (o.payment === 'bank' ? ' — please pay by bank transfer and send the receipt.' : ' — please pay by UPI and send the screenshot.') : '.'}${tail}`;
    if (s === 'packed') return `${head} is packed and will be sent soon 📦.${tail}`;
    if (s === 'shipped') return `${head} is shipped 🚚${courier ? ` by ${courier}` : ''}${trk ? `, tracking no. ${trk}` : ''}.${tail}`;
    if (s === 'delivered') return `${head} is delivered. Thank you for shopping with us 🙏. For exchange within 7 days, reply here.`;
    if (s === 'cancelled') return `${head} is cancelled. Sorry for the trouble — reply here if you need anything.`;
    return `${head}.${tail}`;
  };
  const next = NEXT[o.status];
  const billOk = o.bill && o.bill.status === 'final';

  return (
    <div className="card order-detail">
      <h3>{o.order_no} <span className="pill">{t(`os_${o.status}` as never)}</span></h3>
      <p><b>{o.name}</b> · <a href={`tel:+91${o.mobile}`}>{o.mobile}</a> · <a target="_blank" rel="noreferrer" href={whatsappUrl(o.mobile, msgFor(o.status))}>WhatsApp</a></p>
      {o.delivery === 'courier' ? <p className="small">{o.address}, {o.city} – {o.pincode}</p> : <p className="small">🏬 {t('shopPickup')}</p>}
      {asks(o) && <div className="card"><p><b className="warn">🔔 {t(o.request!.kind === 'cancel' ? 'reqCancel' : 'reqExchange')}</b><br />{o.request!.reason}<br /><span className="small muted">{inDateTime(o.request!.at)}</span></p>
        <button className="btn ghost" disabled={busy} onClick={async () => { setBusy(true); const { error } = await supabase.rpc('close_order_request', { p_order: o.id }); setBusy(false); onDone(error ? error.message : t('saved')); }}>✓ {t('reqFinish')}</button></div>}
      {o.note && <p className="small">💬 {o.note}</p>}
      <table className="list small"><tbody>
        {o.online_order_line.map((l) => <tr key={l.id}><td>{l.design ? <DesignPhoto variantId={l.variant_id} design={l.design} /> : null}{l.description}</td><td className="num">× {l.qty}</td><td className="num">{rs(l.price * l.qty)}</td></tr>)}
        {(o.discount ?? 0) > 0 && <tr><td>{t('billDiscount')}{o.coupon_code && o.coupon_code.length <= 20 ? ` · ${o.coupon_code}` : ''}</td><td /><td className="num">− {rs(o.discount!)}</td></tr>}
        {o.delivery_fee > 0 && <tr><td>{t('deliveryCharge')}</td><td /><td className="num">{rs(o.delivery_fee)}</td></tr>}
        {o.cod_fee > 0 && <tr><td>{t('codCharge')}</td><td /><td className="num">{rs(o.cod_fee)}</td></tr>}
        <tr><td><b>{t('total')}</b></td><td /><td className="num"><b>{rs(o.total)}</b></td></tr>
      </tbody></table>

      <h4>{t('payment')}</h4>
      {o.payment === 'cod' ? <p className="small">💵 {t('codNote')}</p> : o.payment_status === 'paid'
        ? <p className="small ok-text">✓ {t('upiReceived')} {o.payment_ref && `· ${o.payment_ref}`}</p>
        : <div className="row gap"><input className="grow" placeholder={t('utrOptional')} value={utr} onChange={(e) => setUtr(e.target.value)} />
            <button className="btn mini" disabled={busy} onClick={() => upd({ payment_status: 'paid', payment_ref: utr }, t('upiReceived'))}>{t('markPaid')}</button></div>}

      <h4>{t('bill')}</h4>
      {billOk ? <p className="small">✓ {o.bill!.bill_no}</p> : o.status !== 'cancelled' && (
        <div className="row gap wrap">
          <select value={staffId} onChange={(e) => setStaffId(e.target.value)}><option value="">— {t('servedBy')} —</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          {counters.length > 1 && <select value={counterId || counters[0]?.id} onChange={(e) => setCounterId(e.target.value)}>{counters.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}</select>}
          <button className="btn mini" disabled={busy || (o.payment !== 'cod' && o.payment_status !== 'paid')} onClick={makeBill}>🧾 {t('makeBill')}</button>
        </div>
      )}
      {!billOk && o.payment !== 'cod' && o.payment_status !== 'paid' && <p className="small muted">{t('billAfterPay')}</p>}

      {o.delivery === 'courier' && (<>
        <h4>{t('courierDetails')}</h4>
        {o.status !== 'cancelled' && <CourierBox orderId={o.id} ship={o.ship ?? {}} status={o.status} ready={courierReady} onChange={onDone} />}
        <div className="row gap wrap">
          <input placeholder={t('courierName')} value={courier} onChange={(e) => setCourier(e.target.value)} />
          <input placeholder={t('trackingNo')} value={trk} onChange={(e) => setTrk(e.target.value)} />
        </div>
      </>)}
      <label className="small">{t('ownerNote')}<input value={note} onChange={(e) => setNote(e.target.value)} /></label>

      <div className="row gap wrap order-actions">
        {next && <button className="btn primary" disabled={busy} onClick={() => upd({ status: next, courier, tracking_no: trk, owner_note: note })}>→ {t(`os_${next}` as never)}</button>}
        {next && <a className="btn ghost" target="_blank" rel="noreferrer" href={whatsappUrl(o.mobile, msgFor(next))}>💬 {t('tellCustomer')}</a>}
        <button className="btn ghost" disabled={busy} onClick={() => upd({ courier, tracking_no: trk, owner_note: note })}>{t('save')}</button>
        {o.status !== 'cancelled' && o.status !== 'delivered' && <button className="btn ghost danger" disabled={busy} onClick={() => upd({ status: 'cancelled', owner_note: note })}>{t('cancelOrder')}</button>}
      </div>
      <ul className="small muted timeline">{o.timeline.map((e, i) => <li key={i}>{inDateTime(e.at)} — {t(`os_${e.status}` as never) || e.status}{e.note ? ` · ${e.note}` : ''}{e.by ? ` (${e.by})` : ''}</li>)}</ul>
    </div>
  );
}

/** Photo of the design the customer chose, so the right one is packed. */
function DesignPhoto({ variantId, design }: { variantId: string; design: number }) {
  const [path, setPath] = useState<string | null>(null);
  useEffect(() => { void supabase.from('product_photo').select('path').eq('design', design).contains('variant_ids', [variantId]).order('sort_order').limit(1).maybeSingle().then(({ data }) => setPath((data as { path: string } | null)?.path ?? null)); }, [variantId, design]);
  return path ? <a href={shopImageUrl(path)} target="_blank" rel="noreferrer"><img className="thumb" src={shopImageUrl(path)} alt={`Design ${design}`} style={{ marginRight: 8, verticalAlign: 'middle' }} /></a> : null;
}
