import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { rs, toPaise } from '../lib/gst';
import { inDate, inDateTime } from '../lib/format';
import { countCash, NOTES, type NoteCount } from '../lib/orders';
import { localBills } from '../lib/offline';

interface Close {
  id: string; from_date: string; close_date: string; opening: number; cash_sales: number; other_in: number; paid_out: number; expected: number; counted: number;
  difference: number; taken: number; left_in: number; notes: NoteCount; remark: string | null; closed_at: string; by?: string;
}
interface Status { day: string; first_time: boolean; from_date: string; closed: Close | null; opening?: number | null; cash_sales?: number; other_in?: number; paid_out?: number }
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

export default function DayClose() {
  const { t, isOwner } = useSession();
  const [day, setDay] = useState(today());
  const [st, setSt] = useState<Status | null>(null);
  const [hist, setHist] = useState<Close[]>([]);
  const [count, setCount] = useState<NoteCount>({});
  const [opening, setOpening] = useState('');
  const [taken, setTaken] = useState('');
  const [remark, setRemark] = useState('');
  const [again, setAgain] = useState(false);
  const [waiting, setWaiting] = useState(0);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [{ data, error }, h, lb] = await Promise.all([
      supabase.rpc('day_status', { p_day: day }),
      isOwner ? supabase.from('day_close').select('*').order('close_date', { ascending: false }).limit(60) : Promise.resolve({ data: [] }),
      localBills()]);
    if (error) { setMsg(error.message); return; }
    setSt(data as Status); setHist((h.data as Close[]) ?? []); setWaiting(lb.filter((b) => b.status !== 'synced').length);
  }, [day, isOwner]);
  useEffect(() => { setSt(null); setAgain(false); setCount({}); setTaken(''); setRemark(''); setMsg(''); void load(); }, [load]);

  const counted = countCash(count);
  const takenP = taken.trim() ? toPaise(taken) : 0;
  const openP = st?.first_time ? toPaise(opening) : st?.opening ?? null;
  const expected = isOwner && st && openP != null && !Number.isNaN(openP) ? openP + (st.cash_sales ?? 0) + (st.other_in ?? 0) - (st.paid_out ?? 0) : null;

  async function close() {
    if (st?.first_time && (!opening.trim() || Number.isNaN(toPaise(opening)))) return setMsg(t('openingAsk'));
    if (Number.isNaN(takenP) || takenP < 0 || takenP > counted) return setMsg(t('takenWrong'));
    setBusy(true); setMsg('');
    const { error } = await supabase.rpc('close_day', { p: { day, notes: count, taken: takenP, remark, opening: st?.first_time ? toPaise(opening) : null } });
    setBusy(false);
    if (error) return setMsg(error.message);
    setAgain(false); void load();
  }

  const c = st?.closed;
  const diff = (n: number) => <b className={n === 0 ? 'ok-text' : 'bad-text'}>{n === 0 ? `✔ ${t('exact')}` : `${rs(Math.abs(n))} ${n < 0 ? t('short') : t('excess')}`}</b>;
  return (
    <section>
      <div className="row between wrap"><h1>{t('dayClose')}</h1>
        {isOwner && <input type="date" max={today()} value={day} aria-label={t('dayClose')} onChange={(e) => e.target.value && setDay(e.target.value)} style={{ width: 'auto' }} />}</div>
      <p className="small muted">{t('dayCloseHelp')}</p>
      {waiting > 0 && <p className="card warn-card">⚠ {waiting} {t('waitingToSend')}. {t('syncFirst')}</p>}
      {!st && <p className="muted">{msg || t('loading')}</p>}
      {st && c && !again && (
        <div className="card totals narrow-left">
          <h3>✔ {t('closedOn')} {inDate(c.close_date)}</h3>
          {c.from_date !== c.close_date && <p className="small muted">{inDate(c.from_date)} – {inDate(c.close_date)}</p>}
          <div className="tl"><span>{t('openingCash')}</span><span>{rs(c.opening)}</span></div>
          <div className="tl"><span>+ {t('cashSales')}</span><span>{rs(c.cash_sales)}</span></div>
          <div className="tl"><span>+ {t('otherCashIn')}</span><span>{rs(c.other_in)}</span></div>
          <div className="tl"><span>− {t('paidOut')}</span><span>{rs(c.paid_out)}</span></div>
          <div className="tl"><b>{t('shouldBe')}</b><b>{rs(c.expected)}</b></div>
          <div className="tl"><b>{t('counted')}</b><b>{rs(c.counted)}</b></div>
          <div className="tl net"><span>{t('difference')}</span><span>{diff(c.difference)}</span></div>
          <div className="tl"><span>{t('takenOut')}</span><span>{rs(c.taken)}</span></div>
          <div className="tl"><span>{t('leftInDrawer')}</span><b>{rs(c.left_in)}</b></div>
          {c.remark && <p className="small">{c.remark}</p>}
          <p className="small muted">{c.by} · {inDateTime(c.closed_at)}</p>
          {isOwner && !hist.some((h) => h.close_date > c.close_date) && <button className="btn" onClick={() => { setAgain(true); setCount(c.notes); setTaken(c.taken ? String(c.taken / 100) : ''); setRemark(c.remark ?? ''); setOpening(String(c.opening / 100)); }}>{t('countAgain')}</button>}
        </div>)}
      {st && (!c || again) && (
        <div className="day-grid">
          <div className="card">
            <h3>1 · {t('countNotes')}</h3>
            {NOTES.map((n) => (
              <label key={n} className="note-row"><span>{n === 'coins' ? `${t('coins')} ₹` : `₹${n} ×`}</span>
                <input inputMode="numeric" value={count[n] ?? ''} placeholder="0" onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 6); setCount({ ...count, [n]: v ? Number(v) : undefined }); }} />
                <span className="num">{rs((count[n] ?? 0) * (n === 'coins' ? 1 : Number(n)) * 100)}</span></label>))}
            <div className="tl net"><span>{t('counted')}</span><span>{rs(counted)}</span></div>
          </div>
          <div className="card">
            <h3>2 · {t('dayClose')} · {inDate(day)}</h3>
            {st.from_date !== day && <p className="small warn-text">{t('daysTogether')}: {inDate(st.from_date)} – {inDate(day)}</p>}
            {st.first_time && <label>{t('openingAsk')} ₹<input inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} /></label>}
            {isOwner && <>
              {!st.first_time && <div className="tl"><span>{t('openingCash')}</span><span>{rs(st.opening ?? 0)}</span></div>}
              <div className="tl"><span>+ {t('cashSales')}</span><span>{rs(st.cash_sales ?? 0)}</span></div>
              <div className="tl"><span>+ {t('otherCashIn')}</span><span>{rs(st.other_in ?? 0)}</span></div>
              <div className="tl"><span>− {t('paidOut')}</span><span>{rs(st.paid_out ?? 0)}</span></div>
              {expected != null && <><div className="tl"><b>{t('shouldBe')}</b><b>{rs(expected)}</b></div>{counted > 0 && <div className="tl"><span>{t('difference')}</span>{diff(counted - expected)}</div>}</>}
            </>}
            <label>{t('takenOut')} ₹<input inputMode="decimal" value={taken} placeholder="0" onChange={(e) => setTaken(e.target.value)} /></label>
            {!Number.isNaN(takenP) && <div className="tl"><span>{t('leftInDrawer')}</span><b>{rs(Math.max(0, counted - takenP))}</b></div>}
            <label>{t('note')}<input value={remark} onChange={(e) => setRemark(e.target.value)} /></label>
            {msg && <p className="bad-text small">{msg}</p>}
            <button className="btn primary big" disabled={busy} onClick={close}>🔒 {t('closeDay')}</button>
          </div>
        </div>)}
      {isOwner && hist.length > 0 && <div className="card flush scroll-x"><h3 className="pad">{t('closedDays')}</h3>
        <table className="list"><thead><tr><th>{t('date')}</th><th className="num">{t('shouldBe')}</th><th className="num">{t('counted')}</th><th className="num">{t('difference')}</th><th className="num">{t('takenOut')}</th><th className="num">{t('leftInDrawer')}</th></tr></thead>
          <tbody>{hist.map((h) => <tr key={h.id} className="click" onClick={() => setDay(h.close_date)}><td className="nowrap">{inDate(h.close_date)}</td><td className="num">{rs(h.expected)}</td><td className="num">{rs(h.counted)}</td><td className="num nowrap">{diff(h.difference)}</td><td className="num">{rs(h.taken)}</td><td className="num">{rs(h.left_in)}</td></tr>)}</tbody></table></div>}
    </section>
  );
}
