import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { rs, toPaise } from '../lib/gst';
import { inDate } from '../lib/format';
import { daysTo, orderText, sendToBilling, type SaleOrder } from '../lib/orders';
import { OrderSlip } from '../components/OrderSlip';
import { whatsappUrl, type PaperSize, type ShopInfo } from '../components/Receipt';

const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
type Act = { o: SaleOrder; what: 'advance' | 'cancel' | 'refund' };

export default function Bookings() {
  const { t, isOwner } = useSession();
  const [status, setStatus] = useState<SaleOrder['status']>('open');
  const [rows, setRows] = useState<SaleOrder[] | null>(null);
  const [q, setQ] = useState('');
  const [slip, setSlip] = useState<SaleOrder | null>(null);
  const [act, setAct] = useState<Act | null>(null);
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState('cash');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [shop, setShop] = useState<ShopInfo | null>(null);
  const [paper, setPaper] = useState<PaperSize>('a4');

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('order_list', { p_status: status });
    if (error) { setMsg(error.message); setRows([]); return; }
    const list = data as SaleOrder[];
    setRows(list);
    const id = sessionStorage.getItem('sln.openOrder');
    if (id && status === 'open') { sessionStorage.removeItem('sln.openOrder'); setSlip(list.find((x) => x.id === id) ?? null); }
  }, [status]);
  useEffect(() => { setRows(null); void load(); }, [load]);
  useEffect(() => {
    supabase.from('company').select('*').eq('id', 1).single().then(({ data }) => data && setShop({ ...(data as ShopInfo), logo: `${import.meta.env.BASE_URL}logo.png?v=2` }));
    supabase.from('setting').select('value').eq('key', 'printer').maybeSingle().then(({ data }) => setPaper(((data?.value as { mode?: string })?.mode ?? 'a4') as PaperSize));
  }, []);

  function start(o: SaleOrder, what: Act['what']) { setAct({ o, what }); setAmount(''); setReason(''); setMode('cash'); setMsg(''); }
  async function go() {
    if (!act) return;
    const amt = toPaise(amount);
    if (act.what === 'advance' && (Number.isNaN(amt) || amt <= 0)) return setMsg(t('advanceWrong'));
    setBusy(true);
    const { error } = act.what === 'advance'
      ? await supabase.rpc('add_order_advance', { p_order: act.o.id, p_amount: amt, p_mode: mode })
      : await supabase.rpc('close_order', { p_order: act.o.id, p_reason: reason, p_refund_mode: act.o.advance_left > 0 ? mode : null });
    setBusy(false);
    setMsg(error ? error.message : t('saved'));
    if (!error) { setAct(null); void load(); }
  }

  if (slip && shop) return (
    <section>
      <div className="no-print row wrap big-actions">
        <button className="btn ghost" onClick={() => setSlip(null)}>← {t('back')}</button>
        <button className="btn primary" onClick={() => window.print()}>🖨 {t('print')}</button>
        <a className="btn" target="_blank" rel="noreferrer" href={whatsappUrl(slip.customer?.mobile, orderText(slip, shop.name))}>WhatsApp</a>
        <a className="btn" href="#/pos">+ {t('newBill')}</a>
      </div>
      <div className="print-area receipt-preview"><OrderSlip o={slip} shop={shop} paper={paper} /></div>
    </section>
  );

  const s = q.trim().toLowerCase();
  const shown = (rows ?? []).filter((o) => !s || [o.order_no, o.customer?.name, o.customer?.mobile, ...o.lines.map((l) => `${l.sku} ${l.description}`)].join(' ').toLowerCase().includes(s));
  const open = (rows ?? []).filter((o) => o.kind === 'booking');
  return (
    <section>
      <div className="row between wrap"><h1>{t('bookings')}</h1><input className="small-input" value={q} placeholder={t('searchHere')} aria-label={t('searchHere')} onChange={(e) => setQ(e.target.value)} /></div>
      <p className="small muted">{t('bookingsHelp')}</p>
      <div className="tabs">{(['open', 'billed', 'cancelled'] as const).map((x) => <button key={x} className={status === x ? 'tab on' : 'tab'} onClick={() => setStatus(x)}>{t(`ord_${x}`)}</button>)}</div>
      {status === 'open' && open.length > 0 && <div className="kpis">
        <div><b>{open.length}</b><span>{t('bookings')}</span></div><div><b>{rs(open.reduce((a, o) => a + o.total, 0))}</b><span>{t('total')}</span></div>
        <div><b>{rs(open.reduce((a, o) => a + o.advance_left, 0))}</b><span>{t('advanceHeld')}</span></div></div>}
      {msg && !act && <p className="msg">{msg}</p>}
      {!rows && <p className="muted">{t('loading')}</p>}
      {rows && shown.length === 0 && <div className="card muted">{t('noBookings')}</div>}
      <div className="order-grid">
        {shown.map((o) => {
          const d = daysTo(o.need_by, today());
          const late = o.status === 'open' && d != null && d < 0, soon = o.status === 'open' && d != null && d >= 0 && d <= 3;
          return (
            <div key={o.id} className={`card order ${late ? 'late' : soon ? 'soon' : ''}`}>
              <div className="row between"><b className="mono">{o.order_no}</b><span className="po-status">{t(o.kind)}</span></div>
              <div><b>{o.customer?.name || '—'}</b> <span className="muted small">{o.customer?.mobile}</span></div>
              {o.need_by && <div className={late ? 'bad-text' : ''}>{t(o.kind === 'booking' ? 'needBy' : 'validUntil')}: <b>{inDate(o.need_by)}</b>
                {o.status === 'open' && d != null && <span className="small"> · {d < 0 ? `${-d} ${t('daysLate')}` : d === 0 ? t('today') : `${d} ${t('daysLeft')}`}</span>}</div>}
              <ul className="small">{o.lines.map((l) => <li key={l.id}>{l.description} × {l.qty} · {rs(l.unit_price)}</li>)}</ul>
              {o.note && <p className="small muted">{o.note}</p>}
              <div className="tl"><span>{t('total')}</span><b>{rs(o.total)}</b></div>
              {o.kind === 'booking' && o.status === 'open' && <><div className="tl"><span>{t('advance')}</span><span>{rs(o.advance_left)}</span></div>
                <div className="tl"><span>{t('balanceLater')}</span><b>{rs(o.total - o.advance_left)}</b></div></>}
              {o.status === 'billed' && <p className="small ok-text">✔ {t('bill')} {o.bill_no}</p>}
              {o.status === 'cancelled' && <p className="small bad-text">{o.cancel_reason}</p>}
              {o.status !== 'open' && o.advance_left > 0 && <p className="small warn-text">{t('advanceUnused')}: {rs(o.advance_left)} {isOwner && <button className="link" onClick={() => start(o, 'refund')}>{t('giveBack')}</button>}</p>}
              {o.status === 'open' && <div className="row wrap">
                <button className="btn primary" onClick={() => sendToBilling(o)}>{t('makeBill')}</button>
                {o.kind === 'booking' && o.advance_left < o.total && <button className="btn" onClick={() => start(o, 'advance')}>+ {t('advance')}</button>}
                <button className="btn" onClick={() => setSlip(o)}>🖨 / WhatsApp</button>
                {(isOwner || o.advance_left <= 0) && <button className="btn ghost" onClick={() => start(o, 'cancel')}>{t('cancel')}…</button>}
              </div>}
            </div>);
        })}
      </div>
      {act && <div className="modal" onClick={() => setAct(null)}><div className="modal-box" role="dialog" onClick={(e) => e.stopPropagation()}>
        <h3>{act.o.order_no} · {t(act.what === 'advance' ? 'advance' : act.what === 'refund' ? 'giveBack' : 'cancelBooking')}</h3>
        {act.what === 'advance' && <label>₹<input autoFocus inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>}
        {act.what === 'cancel' && <label>{t('reason')}<input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} /></label>}
        {act.what !== 'advance' && act.o.advance_left > 0 && <p className="warn-text">{t('giveBack')}: <b>{rs(act.o.advance_left)}</b></p>}
        {(act.what === 'advance' || act.o.advance_left > 0) && <label>{t('payment')}<select value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="cash">{t('pay_cash')}</option><option value="upi">{t('pay_upi')}</option>{act.what === 'advance' && <option value="card">{t('pay_card')}</option>}</select></label>}
        {msg && <p className="bad-text small">{msg}</p>}
        <div className="row"><button className="btn primary" disabled={busy || (act.what === 'cancel' && !reason.trim())} onClick={go}>{t('save')}</button><button className="btn ghost" onClick={() => setAct(null)}>{t('back')}</button></div>
      </div></div>}
    </section>
  );
}
