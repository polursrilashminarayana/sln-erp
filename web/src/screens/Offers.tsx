import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { rs, toPaise } from '../lib/gst';
import { inDate } from '../lib/format';
import { offerRule, offerRuns, type CounterOffer } from '../lib/offers';

type Form = { id?: string; title: string; kind: CounterOffer['kind']; value: string; buy: string; get: string; min: string; cats: string[]; from: string; to: string };
const blank: Form = { title: '', kind: 'percent', value: '10', buy: '2', get: '1', min: '', cats: [], from: '', to: '' };
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

export default function Offers() {
  const { t } = useSession();
  const [list, setList] = useState<CounterOffer[]>([]);
  const [stats, setStats] = useState<Record<string, { bills: number; sales: number; given: number }>>({});
  const [cats, setCats] = useState<{ id: string; name: string }[]>([]);
  const [f, setF] = useState<Form | null>(null);
  const [msg, setMsg] = useState('');
  const load = useCallback(async () => {
    const [o, s, c] = await Promise.all([supabase.from('counter_offer').select('*').order('created_at', { ascending: false }), supabase.rpc('offer_stats'), supabase.from('category').select('id,name').order('name')]);
    setList((o.data as CounterOffer[]) ?? []); setCats((c.data as { id: string; name: string }[]) ?? []);
    setStats(Object.fromEntries(((s.data ?? []) as { offer_id: string; bills: number; sales: number; given: number }[]).map((x) => [x.offer_id, x])));
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function save() {
    if (!f) return;
    const int = (s: string) => { const n = parseInt(s, 10); return Number.isNaN(n) ? 0 : n; };
    const money = (s: string) => { const n = s.trim() ? toPaise(s) : 0; return Number.isNaN(n) ? -1 : n; };
    const value = f.kind === 'percent' ? int(f.value) : f.kind === 'buy_get' ? 0 : money(f.value), min = money(f.min);
    const buy = f.kind === 'buy_get' || f.kind === 'bundle' ? int(f.buy) : 0, get = f.kind === 'buy_get' ? int(f.get) : 0;
    if (!f.title.trim()) return setMsg(t('offNameAsk'));
    if (min < 0 || (f.kind === 'percent' && (value < 1 || value > 90)) || (f.kind === 'flat' && (value <= 0 || min < value)) || (f.kind === 'buy_get' && (buy < 1 || get < 1)) || (f.kind === 'bundle' && (buy < 2 || value <= 0)))
      return setMsg(t(f.kind === 'flat' ? 'offFlatCheck' : 'offCheck'));
    if (f.from && f.to && f.to < f.from) return setMsg(t('offDates'));
    const row = { title: f.title.trim(), kind: f.kind, value, buy_qty: buy, get_qty: get, min_amount: min, category_ids: f.cats, starts_on: f.from || null, ends_on: f.to || null };
    const { error } = f.id ? await supabase.from('counter_offer').update(row).eq('id', f.id) : await supabase.from('counter_offer').insert(row);
    setMsg(error ? error.message : t('saved'));
    if (!error) { setF(null); void load(); }
  }
  async function toggle(o: CounterOffer) {
    const { error } = await supabase.from('counter_offer').update({ is_active: !o.is_active }).eq('id', o.id);
    setMsg(error ? error.message : ''); void load();
  }
  const edit = (o: CounterOffer) => setF({ id: o.id, title: o.title, kind: o.kind, value: String(o.kind === 'percent' ? o.value : o.value / 100), buy: String(o.buy_qty || 2), get: String(o.get_qty || 1),
    min: o.min_amount ? String(o.min_amount / 100) : '', cats: o.category_ids, from: o.starts_on ?? '', to: o.ends_on ?? '' });

  return (
    <section>
      <div className="row between wrap"><h1>{t('offers')}</h1><button className="btn primary" onClick={() => { setF(blank); setMsg(''); }}>+ {t('offNew')}</button></div>
      <p className="small muted">{t('offHelp')}</p>
      {msg && <p className="msg">{msg}</p>}
      {f && <div className="card form">
        <label>{t('offName')}<input autoFocus value={f.title} placeholder="Pongal offer" onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
        <label>{t('offKind')}<select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as Form['kind'], value: e.target.value === 'percent' ? '10' : '' })}>
          {(['percent', 'flat', 'buy_get', 'bundle'] as const).map((k) => <option key={k} value={k}>{t(`offK_${k}`)}</option>)}</select></label>
        {(f.kind === 'buy_get' || f.kind === 'bundle') && <label>{t(f.kind === 'bundle' ? 'offPieces' : 'offBuy')}<input inputMode="numeric" value={f.buy} onChange={(e) => setF({ ...f, buy: e.target.value })} /></label>}
        {f.kind === 'buy_get' && <label>{t('offGet')}<input inputMode="numeric" value={f.get} onChange={(e) => setF({ ...f, get: e.target.value })} /></label>}
        {f.kind !== 'buy_get' && <label>{f.kind === 'percent' ? '%' : f.kind === 'bundle' ? t('offSetPrice') : t('offRupees')}<input inputMode="decimal" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></label>}
        <label>{t('offMinBill')}<input inputMode="decimal" value={f.min} placeholder="0" onChange={(e) => setF({ ...f, min: e.target.value })} /></label>
        <label>{t('from')}<input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
        <label>{t('to')}<input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
        <div><div className="small">{t('offCats')}</div><div className="chips">{cats.map((c) => <label key={c.id} className="inline small"><input type="checkbox" style={{ width: 'auto' }} checked={f.cats.includes(c.id)}
          onChange={(e) => setF({ ...f, cats: e.target.checked ? [...f.cats, c.id] : f.cats.filter((x) => x !== c.id) })} /> {c.name}</label>)}</div></div>
        <div className="row"><button className="btn primary" onClick={save}>{t('save')}</button><button className="btn ghost" onClick={() => setF(null)}>{t('cancel')}</button></div>
      </div>}
      {list.length === 0 && !f && <div className="card muted">{t('offNone')}</div>}
      <div className="order-grid">{list.map((o) => {
        const s = stats[o.id], on = offerRuns(o, today());
        return <div key={o.id} className={`card order ${on ? 'soon' : ''}`}>
          <div className="row between"><b>🎁 {o.title}</b><span className={`po-status ${on ? 'received' : ''}`}>{t(on ? 'offOn' : o.is_active && o.starts_on && o.starts_on > today() ? 'offSoon' : 'offOff')}</span></div>
          <div>{t(`offK_${o.kind}`)}: <b>{offerRule(o, t)}</b></div>
          <div className="small muted">{o.category_ids.length ? o.category_ids.map((c) => cats.find((x) => x.id === c)?.name).join(', ') : t('offAll')}{(o.starts_on || o.ends_on) && ` · ${inDate(o.starts_on)} – ${inDate(o.ends_on)}`}</div>
          {s && <div className="small">{s.bills} {t('bills')} · {rs(s.sales)} · {t('offGiven')} {rs(s.given)}</div>}
          <div className="row"><button className="btn" onClick={() => edit(o)}>{t('edit')}</button><button className="btn ghost" onClick={() => toggle(o)}>{t(o.is_active ? 'offStop' : 'offStart')}</button></div>
        </div>; })}</div>
    </section>
  );
}
