import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { rs } from '../lib/gst';

export interface Ship {
  shipment_id?: number; sr_order_id?: number; awb?: string; courier_name?: string; label_url?: string; track_url?: string;
  last_status?: string; pickup?: string; pickup_note?: string; weight_g?: number; cancelled?: string | boolean;
}
export interface CourierCfg {
  email: string; has_password: boolean; pickup_location: string; pickup_pincode: string; weight_g: number; length_cm: number; breadth_cm: number; height_cm: number;
}
type Reply = { error?: string; ship?: Ship; couriers?: { id: number; name: string; rate: number; days: string | number }[]; recommended?: number | null;
  pickups?: { name: string; pincode: string; city: string }[]; activities?: { at: string; what: string; where: string }[] };

export async function courier(body: Record<string, unknown>): Promise<Reply> {
  const { data, error } = await supabase.functions.invoke('courier', { body });
  if (error) return { error: error.message };
  return (data as Reply) ?? { error: 'No reply' };
}

/** Shiprocket login and parcel defaults (owner). The password goes to the server and is never shown again. */
export function CourierSetup({ onClose }: { onClose: (cfg: CourierCfg | null) => void }) {
  const { t } = useSession();
  const [c, setC] = useState<CourierCfg | null>(null);
  const [pw, setPw] = useState('');
  const [pickups, setPickups] = useState<{ name: string; pincode: string; city: string }[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { void supabase.rpc('courier_cfg').then(({ data }) => setC(data as CourierCfg)); }, []);
  if (!c) return <div className="card muted">{t('loading')}</div>;

  async function save(): Promise<boolean> {
    const { error } = await supabase.rpc('save_courier_cfg', { p: { ...c, password: pw } });
    if (error) { setMsg(error.message); return false; }
    setPw(''); const { data } = await supabase.rpc('courier_cfg'); setC(data as CourierCfg); return true;
  }
  async function test() {
    setBusy(true);
    if (await save()) {
      const r = await courier({ action: 'test' });
      setMsg(r.error ?? `✓ ${t('connected')}`); setPickups(r.pickups ?? []);
    }
    setBusy(false);
  }
  const n = (k: 'weight_g' | 'length_cm' | 'breadth_cm' | 'height_cm') =>
    <input inputMode="numeric" value={c[k]} onChange={(e) => setC({ ...c, [k]: parseInt(e.target.value, 10) || 0 })} />;
  return (
    <div className="card">
      <div className="row between"><h3>🚚 {t('courierSetup')} · Shiprocket</h3><button className="btn ghost mini" onClick={() => onClose(c)}>✕</button></div>
      <p className="small muted">{t('courierSetupHelp')}</p>
      <div className="grid2">
        <label>{t('apiUserEmail')}<input type="email" autoComplete="off" value={c.email} onChange={(e) => setC({ ...c, email: e.target.value })} /></label>
        <label>{t('apiUserPassword')}<input type="password" autoComplete="new-password" value={pw} placeholder={c.has_password ? `•••••• (${t('savedKeep')})` : ''} onChange={(e) => setPw(e.target.value)} /></label>
        <label>{t('pickupName')}
          {pickups.length ? <select value={c.pickup_location} onChange={(e) => setC({ ...c, pickup_location: e.target.value })}><option value="">—</option>{pickups.map((p) => <option key={p.name} value={p.name}>{p.name} · {p.city} {p.pincode}</option>)}</select>
            : <input value={c.pickup_location} placeholder="Primary" onChange={(e) => setC({ ...c, pickup_location: e.target.value })} />}</label>
        <label>{t('pickupPincode')}<input inputMode="numeric" maxLength={6} value={c.pickup_pincode} onChange={(e) => setC({ ...c, pickup_pincode: e.target.value.replace(/\D/g, '') })} /></label>
        <label>{t('parcelWeight')} (g){n('weight_g')}</label>
        <label>{t('parcelSize')} (cm)<div className="row gap">{n('length_cm')}{n('breadth_cm')}{n('height_cm')}</div></label>
      </div>
      <div className="row gap wrap">
        <button className="btn primary" disabled={busy} onClick={async () => { if (await save()) setMsg(t('saved')); }}>{t('save')}</button>
        <button className="btn" disabled={busy || !c.email || (!pw && !c.has_password)} onClick={test}>{t('testConnection')}</button>
        <a className="btn ghost" href="https://app.shiprocket.in/" target="_blank" rel="noreferrer">Shiprocket ↗</a>
      </div>
      <span className="msg">{msg}</span>
    </div>
  );
}

/** Book, print the label and track one website order's parcel. */
export function CourierBox({ orderId, ship, status, ready, onChange }: { orderId: string; ship: Ship; status: string; ready: boolean; onChange: (m: string) => void }) {
  const { t } = useSession();
  const [weight, setWeight] = useState(String(ship.weight_g ?? ''));
  const [list, setList] = useState<Reply['couriers'] | null>(null);
  const [rec, setRec] = useState<number | null>(null);
  const [pick, setPick] = useState<number | null>(null);
  const [acts, setActs] = useState<Reply['activities']>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => { setList(null); setActs([]); setMsg(''); setWeight(String(ship.weight_g ?? '')); }, [orderId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!ready) return <p className="small muted">🚚 {t('courierNotSet')}</p>;
  const go = async (body: Record<string, unknown>) => {
    setBusy(true); setMsg('');
    const r = await courier({ order_id: orderId, ...(weight ? { weight_g: Number(weight) } : {}), ...body });
    setBusy(false);
    if (r.error) setMsg(r.error);
    return r;
  };
  async function rates() {
    const r = await go({ action: 'rates' });
    if (r.couriers) { setList(r.couriers); setRec(r.recommended ?? null); setPick(r.recommended ?? r.couriers[0]?.id ?? null); if (!r.couriers.length) setMsg(t('noCourier')); }
  }
  async function book() {
    const r = await go({ action: 'book', courier_id: pick });
    if (r.ship) { setList(null); onChange(`${t('courierBooked')} · ${r.ship.courier_name ?? ''} ${r.ship.awb ?? ''}`); }
  }
  async function track() {
    const r = await go({ action: 'track' });
    if (r.ship) { setActs(r.activities ?? []); onChange(r.ship.last_status || t('saved')); }
  }
  async function cancel() {
    if (!confirm(t('cancelCourierQ'))) return;
    const r = await go({ action: 'cancel' });
    if (r.ship) onChange(t('saved'));
  }

  if (ship.awb) {
    return (
      <div className="courier-box">
        <p className="small">✓ <b>{ship.courier_name}</b> · AWB <span className="mono">{ship.awb}</span>{ship.pickup && ` · ${t('pickupOn')} ${ship.pickup}`}</p>
        {ship.pickup_note && <p className="small warn-text">{ship.pickup_note}</p>}
        {ship.last_status && <p className="small">📍 {ship.last_status}</p>}
        <div className="row gap wrap">
          {ship.label_url && <a className="btn mini" href={ship.label_url} target="_blank" rel="noreferrer">🖨 {t('printLabel')}</a>}
          {!ship.label_url && <button className="btn mini" disabled={busy} onClick={() => go({ action: 'label' }).then((r) => r.ship && onChange(t('saved')))}>🖨 {t('makeLabel')}</button>}
          <button className="btn ghost mini" disabled={busy} onClick={track}>🔎 {t('trackNow')}</button>
          {ship.track_url && <a className="btn ghost mini" href={ship.track_url} target="_blank" rel="noreferrer">↗</a>}
          {['new', 'confirmed', 'packed'].includes(status) && <button className="btn ghost mini danger" disabled={busy} onClick={cancel}>{t('cancelCourier')}</button>}
        </div>
        {acts && acts.length > 0 && <ul className="small muted timeline">{acts.map((a, i) => <li key={i}>{a.at} — {a.what}{a.where ? ` · ${a.where}` : ''}</li>)}</ul>}
        <span className="msg">{msg}</span>
      </div>
    );
  }
  return (
    <div className="courier-box">
      <div className="row gap wrap">
        <label className="inline small">{t('parcelWeight')} <input className="tiny" inputMode="numeric" placeholder="500" value={weight} onChange={(e) => setWeight(e.target.value.replace(/\D/g, ''))} /> g</label>
        <button className="btn mini" disabled={busy} onClick={rates}>🚚 {t('seeCourierRates')}</button>
      </div>
      {list && list.length > 0 && (<>
        <table className="list small"><tbody>
          {list.slice(0, 8).map((c) => (
            <tr key={c.id} className="click" onClick={() => setPick(c.id)}>
              <td><input type="radio" checked={pick === c.id} readOnly style={{ width: 'auto' }} /></td>
              <td>{c.name}{c.id === rec && <span className="pill">{t('recommended')}</span>}</td>
              <td className="num">{rs(c.rate)}</td><td className="small muted">{c.days ? `${c.days} ${t('days')}` : ''}</td>
            </tr>
          ))}
        </tbody></table>
        <button className="btn primary mini" disabled={busy || !pick} onClick={book}>✓ {t('bookCourier')}</button>
      </>)}
      <span className="msg">{msg}</span>
    </div>
  );
}
