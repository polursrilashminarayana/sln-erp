import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { rs, toPaise } from '../lib/gst';
import { inDate } from '../lib/format';
import { daysTo } from '../lib/orders';
import { whatsappUrl } from '../components/Receipt';

type St = 'new' | 'stitching' | 'ready' | 'delivered' | 'cancelled';
interface Job { id: string; job_no: string; bill_no: string | null; work: string; measurements: string | null; tailor: string | null; charge: number; due_on: string; status: St; note: string | null; customer: { name: string | null; mobile: string } | null }
type Form = { id?: string; uuid: string; mobile: string; name: string; bill_no: string; work: string; measurements: string; tailor: string; charge: string; due_on: string; note: string };
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const blank = (): Form => ({ uuid: crypto.randomUUID(), mobile: '', name: '', bill_no: '', work: '', measurements: '', tailor: '', charge: '', due_on: '', note: '' });
const WORKS = ['Blouse stitching', 'Fall & pico', 'Alteration', 'Churidar stitching', 'Saree tassels (kuchu)'];
const SEL = 'id,job_no,bill_no,work,measurements,tailor,charge,due_on,status,note,customer(name,mobile)';

export default function Tailoring() {
  const { t } = useSession();
  const [done, setDone] = useState(false);
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [f, setF] = useState<Form | null>(null);
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const s = supabase.from('tailor_job').select(SEL);
    const { data, error } = done ? await s.in('status', ['delivered', 'cancelled']).order('created_at', { ascending: false }).limit(200) : await s.in('status', ['new', 'stitching', 'ready']).order('due_on');
    if (error) setMsg(error.message);
    setJobs((data as unknown as Job[]) ?? []);
  }, [done]);
  useEffect(() => { setJobs(null); void load(); }, [load]);

  // the same customer's last measurements come up by themselves
  async function lookUp(mobile: string) {
    const m = mobile.replace(/\D/g, '');
    if (m.length !== 10) return;
    const { data: c } = await supabase.from('customer').select('id,name').eq('mobile', m).maybeSingle();
    if (!c) return;
    const { data: j } = await supabase.from('tailor_job').select('measurements').eq('customer_id', c.id).not('measurements', 'is', null).order('created_at', { ascending: false }).limit(1);
    setF((x) => x && x.mobile === mobile ? { ...x, name: x.name || (c.name ?? ''), measurements: x.measurements || ((j?.[0]?.measurements as string) ?? '') } : x);
  }
  async function save() {
    if (!f) return;
    const charge = f.charge.trim() ? toPaise(f.charge) : 0;
    if (!f.work.trim()) return setMsg(t('tlWorkAsk'));
    if (!f.due_on) return setMsg(t('tlDueAsk'));
    if (Number.isNaN(charge) || charge < 0) return setMsg(`${t('tlCharge')}?`);
    setBusy(true);
    const { error } = await supabase.rpc('save_tailor_job', { p: { id: f.id ?? null, client_uuid: f.uuid, mobile: f.mobile, name: f.name, bill_no: f.bill_no, work: f.work, measurements: f.measurements, tailor: f.tailor, charge, due_on: f.due_on, note: f.note } });
    setBusy(false); setMsg(error ? error.message : t('saved'));
    if (!error) { setF(null); void load(); }
  }
  async function move(j: Job, s: St) {
    if (s === 'cancelled' && !confirm(`${j.job_no}: ${t('tl_cancelled')}?`)) return;
    const { error } = await supabase.rpc('set_tailor_status', { p_id: j.id, p_status: s });
    setMsg(error ? error.message : ''); void load();
  }
  const next: Partial<Record<St, St>> = { new: 'stitching', stitching: 'ready', ready: 'delivered' };
  const text = (j: Job) => `Vanakkam ${j.customer?.name ?? ''}! ${j.work} (${j.job_no}) ${j.status === 'ready' ? 'is ready. Please collect it from the shop.\nஉங்கள் துணி தயார். கடையில் பெற்றுக்கொள்ளவும்.' : `will be ready on ${inDate(j.due_on)}.\n${inDate(j.due_on)} அன்று தயாராகும்.`}\n${j.charge ? `Charge: ${rs(j.charge)}\n` : ''}– Sri Lashmi Narayana Silks & Readymades`;
  const shown = (jobs ?? []).filter((j) => !q.trim() || `${j.job_no} ${j.customer?.name} ${j.customer?.mobile} ${j.work} ${j.tailor} ${j.bill_no}`.toLowerCase().includes(q.trim().toLowerCase()));
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setF((x) => x && { ...x, [k]: e.target.value });

  return (
    <section>
      <div className="row between wrap"><h1>{t('tailoring')}</h1><div className="row"><input className="small-input" value={q} placeholder={t('searchHere')} aria-label={t('searchHere')} onChange={(e) => setQ(e.target.value)} />
        <button className="btn primary" onClick={() => { setF(blank()); setMsg(''); }}>+ {t('tlNew')}</button></div></div>
      <p className="small muted">{t('tlHelp')}</p>
      {msg && <p className="msg">{msg}</p>}
      {f && <div className="card form">
        <label>{t('mobile')} *<input autoFocus inputMode="tel" maxLength={14} value={f.mobile} onChange={(e) => { set('mobile')(e); void lookUp(e.target.value); }} /></label>
        <label>{t('name')}<input value={f.name} onChange={set('name')} /></label>
        <label>{t('tlWork')} *<input list="tl-works" value={f.work} onChange={set('work')} /><datalist id="tl-works">{WORKS.map((w) => <option key={w} value={w} />)}</datalist></label>
        <label>{t('tlDue')} *<input type="date" min={f.id ? undefined : today()} value={f.due_on} onChange={set('due_on')} /></label>
        <label>{t('tlMeasure')}<textarea rows={3} value={f.measurements} placeholder="Bust 36, waist 30, shoulder 14, sleeve 10…" onChange={set('measurements')} /></label>
        <label>{t('tlTailor')}<input value={f.tailor} onChange={set('tailor')} /></label>
        <label>{t('tlCharge')} ₹<input inputMode="decimal" value={f.charge} onChange={set('charge')} /></label>
        <label>{t('tlBill')}<input value={f.bill_no} placeholder="SLN/A/26-27/0001" onChange={set('bill_no')} /></label>
        <label>{t('note')}<input value={f.note} onChange={set('note')} /></label>
        <div className="row"><button className="btn primary" disabled={busy} onClick={save}>{t('save')}</button><button className="btn ghost" onClick={() => setF(null)}>{t('cancel')}</button></div>
      </div>}
      <div className="tabs"><button className={done ? 'tab' : 'tab on'} onClick={() => setDone(false)}>{t('tlOpen')}</button><button className={done ? 'tab on' : 'tab'} onClick={() => setDone(true)}>{t('tlDone')}</button></div>
      {!jobs && <p className="muted">{t('loading')}</p>}
      {jobs && shown.length === 0 && <div className="card muted">{t('noBookings')}</div>}
      <div className="order-grid">{shown.map((j) => {
        const d = daysTo(j.due_on, today()) ?? 0, open = !['delivered', 'cancelled'].includes(j.status);
        return <div key={j.id} className={`card order ${open && j.status !== 'ready' ? (d < 0 ? 'late' : d <= 1 ? 'soon' : '') : ''}`}>
          <div className="row between"><b className="mono">{j.job_no}</b><span className={`po-status ${j.status === 'ready' ? 'received' : ''}`}>{t(`tl_${j.status}`)}</span></div>
          <div><b>{j.customer?.name || '—'}</b> <span className="muted small">{j.customer?.mobile}</span></div>
          <div>✂️ <b>{j.work}</b>{j.charge > 0 && ` · ${rs(j.charge)}`}</div>
          <div className={open && j.status !== 'ready' && d < 0 ? 'bad-text' : ''}>{t('tlDue')}: <b>{inDate(j.due_on)}</b>{open && j.status !== 'ready' && <span className="small"> · {d < 0 ? `${-d} ${t('daysLate')}` : d === 0 ? t('today') : `${d} ${t('daysLeft')}`}</span>}</div>
          {j.measurements && <p className="small" style={{ whiteSpace: 'pre-wrap' }}>📏 {j.measurements}</p>}
          <p className="small muted">{[j.tailor && `${t('tlTailor')}: ${j.tailor}`, j.bill_no, j.note].filter(Boolean).join(' · ')}</p>
          {open && <div className="row wrap">
            <button className="btn primary" onClick={() => move(j, next[j.status]!)}>→ {t(`tl_${next[j.status]!}`)}</button>
            <a className="btn" target="_blank" rel="noreferrer" href={whatsappUrl(j.customer?.mobile, text(j))}>WhatsApp</a>
            <button className="btn ghost" onClick={() => { setMsg(''); setF({ id: j.id, uuid: crypto.randomUUID(), mobile: j.customer?.mobile ?? '', name: j.customer?.name ?? '', bill_no: j.bill_no ?? '', work: j.work, measurements: j.measurements ?? '', tailor: j.tailor ?? '', charge: j.charge ? String(j.charge / 100) : '', due_on: j.due_on, note: j.note ?? '' }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>{t('edit')}</button>
            <button className="btn ghost" onClick={() => move(j, 'cancelled')}>{t('cancel')}…</button>
          </div>}
        </div>; })}</div>
    </section>
  );
}
