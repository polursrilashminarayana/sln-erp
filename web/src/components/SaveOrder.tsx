import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { rs, toPaise } from '../lib/gst';
import type { CartLine } from '../lib/billing';

const plus = (d: number) => new Date(Date.now() + 5.5 * 3600e3 + d * 86400e3).toISOString().slice(0, 10);

/** Save the cart as a booking (with advance) or as an estimate. */
export default function SaveOrder({ kind, cart, discount, net, mobile, name, staffId, counterId, offerId, onClose, onSaved }: {
  kind: 'booking' | 'estimate'; cart: (CartLine & { offer_disc?: number })[]; discount: number; net: number; mobile: string; name: string; staffId: string; counterId: string; offerId?: string;
  onClose: () => void; onSaved: (id: string) => void;
}) {
  const { t } = useSession();
  const [uuid] = useState(() => crypto.randomUUID());   // one per form: pressing Save twice cannot make two
  const [needBy, setNeedBy] = useState(kind === 'estimate' ? plus(7) : '');
  const [adv, setAdv] = useState('');
  const [mode, setMode] = useState('cash');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const booking = kind === 'booking';
  const amt = adv.trim() ? toPaise(adv) : 0;
  async function save() {
    if (booking && !needBy) return setMsg(t('needByAsk'));
    if (Number.isNaN(amt) || amt < 0 || amt > net) return setMsg(t('advanceWrong'));
    setBusy(true); setMsg('');
    const { data, error } = await supabase.rpc('save_order', { p: {
      client_uuid: uuid, kind, counter_id: counterId, staff_id: staffId, need_by: needBy || null, note, discount,
      customer: mobile ? { mobile, name } : null, lines: cart.map((l) => ({ variant_id: l.variant_id, qty: l.qty, unit_price: l.unit_price, ...(offerId ? { offer_disc: l.offer_disc ?? 0 } : {}) })),
      ...(offerId ? { offer: { id: offerId } } : {}),
      advance: amt > 0 ? { amount: amt, mode } : null } });
    setBusy(false);
    if (error) setMsg(error.message); else onSaved((data as { id: string }).id);
  }
  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-box" role="dialog" aria-label={t(kind)} onClick={(e) => e.stopPropagation()}>
        <h3>{booking ? '📌' : '📝'} {t(booking ? 'saveBooking' : 'saveEstimate')} · {rs(net)}</h3>
        <label>{t(booking ? 'needBy' : 'validUntil')}<input type="date" min={plus(0)} value={needBy} onChange={(e) => setNeedBy(e.target.value)} /></label>
        {booking && <div className="row">
          <label className="grow">{t('advance')} ₹<input inputMode="decimal" value={adv} placeholder="0" onChange={(e) => setAdv(e.target.value)} /></label>
          <label className="grow">{t('payment')}<select value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="cash">{t('pay_cash')}</option><option value="upi">{t('pay_upi')}</option><option value="card">{t('pay_card')}</option></select></label>
        </div>}
        {booking && !Number.isNaN(amt) && <p className="small">{t('balanceLater')}: <b>{rs(net - amt)}</b></p>}
        <label>{t('note')}<input value={note} onChange={(e) => setNote(e.target.value)} /></label>
        {msg && <p className="bad-text small">{msg}</p>}
        <div className="row"><button className="btn primary" disabled={busy} onClick={save}>{t('save')}</button><button className="btn ghost" onClick={onClose}>{t('cancel')}</button></div>
      </div>
    </div>
  );
}
