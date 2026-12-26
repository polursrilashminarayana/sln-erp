import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { daysBetween, MARKS, monthOf, nextMark, weekday, type Mark } from '../lib/payroll';
import { inDate } from '../lib/format';
import type { Key } from '../lib/i18n';
import AttendanceQr from './AttendanceQr';

interface Staff { id: string; name: string }
interface Att { staff_id: string; day: string; status: Mark; late: boolean; perm_min: number; in_at: string | null; out_at: string | null; via: string | null }
const hm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '');
type Tab = 'day' | 'month' | 'qr';

const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const MARK_KEY: Record<Mark, Key> = { P: 'markP', H: 'markH', A: 'markA', L: 'markL', O: 'markO' };

export default function Attendance() {
  const { t, isOwner } = useSession();
  const [tab, setTab] = useState<Tab>('day');
  const [staff, setStaff] = useState<Staff[]>([]);
  const [weeklyOff, setWeeklyOff] = useState<Record<string, number | null>>({});
  const [day, setDay] = useState(today());
  const [period, setPeriod] = useState(monthOf(today()));
  const [att, setAtt] = useState<Att[]>([]);
  const [paid, setPaid] = useState<{ staff_id: string; period_start: string; period_end: string }[]>([]);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    void (async () => {
      const s = await supabase.from('staff').select('id,name').eq('is_active', true).order('sort_order').order('name');
      setStaff((s.data as Staff[]) ?? []);
      if (isOwner) {
        const [p, r] = await Promise.all([
          supabase.from('staff_pay').select('staff_id,weekly_off'),
          supabase.from('payroll_line').select('staff_id,period_start,period_end,payroll_run!inner(status)').eq('payroll_run.status', 'final'),
        ]);
        setWeeklyOff(Object.fromEntries(((p.data ?? []) as { staff_id: string; weekly_off: number | null }[]).map((x) => [x.staff_id, x.weekly_off])));
        setPaid((r.data ?? []) as unknown as typeof paid);
      }
    })();
  }, [isOwner]);

  const range = tab === 'month' ? period : { start: day, end: day };
  async function load() {
    const { data } = await supabase.from('attendance').select('staff_id,day,status,late,in_at,out_at,via,perm_min').gte('day', range.start).lte('day', range.end).limit(5000);
    setAtt((data as Att[]) ?? []);
  }
  useEffect(() => { void load(); }, [tab, day, period.start]); // eslint-disable-line react-hooks/exhaustive-deps

  const byKey = useMemo(() => new Map(att.map((a) => [`${a.staff_id}|${a.day}`, a])), [att]);
  // a paid salary locks only that person's days
  const locked = (d: string, s: string) => paid.some((p) => p.staff_id === s && d >= p.period_start && d <= p.period_end);
  const canEdit = (d: string, s: string) => (isOwner || d === today()) && d <= today() && !locked(d, s);

  async function mark(d: string, marks: { staff_id: string; status: Mark | null; late?: boolean }[]) {
    setMsg('');
    const { error } = await supabase.rpc('mark_attendance', { p: { day: d, marks } });
    if (error) setMsg(error.message); else await load();
  }

  async function setPerm(staffId: string, min: number) {
    setMsg('');
    const { error } = await supabase.rpc('set_permission', { p_staff: staffId, p_day: day, p_min: min });
    if (error) setMsg(error.message); else await load();
  }

  const unmarked = staff.filter((s) => !byKey.get(`${s.id}|${day}`) && canEdit(day, s.id));

  return (
    <section>
      <h1>{t('attendance')}</h1>
      <div className="tabs">
        <button className={tab === 'day' ? 'tab on' : 'tab'} onClick={() => setTab('day')}>{t('attDay')}</button>
        <button className={tab === 'month' ? 'tab on' : 'tab'} onClick={() => setTab('month')}>{t('attMonth')}</button>
        <button className={tab === 'qr' ? 'tab on' : 'tab'} onClick={() => setTab('qr')}>▦ {t('qrAttendance')}</button>
      </div>

      {tab === 'day' && (
        <div className="card">
          <div className="row gap">
            <label>{t('date')} <input type="date" value={day} max={today()} disabled={!isOwner} onChange={(e) => setDay(e.target.value || today())} /></label>
            {unmarked.length > 0 &&
              <button className="btn" onClick={() => mark(day, unmarked.map((s) => ({ staff_id: s.id, status: isOwner && weeklyOff[s.id] === weekday(day) ? 'O' : 'P' })))}>
                {t('markAllPresent')} ({unmarked.length})</button>}
          </div>
          {staff.length === 0 && <p className="muted pad">{t('noStaffYet')}</p>}
          <table className="att-day">
            <tbody>
              {staff.map((s) => {
                const a = byKey.get(`${s.id}|${day}`);
                const off = isOwner && weeklyOff[s.id] === weekday(day);
                return (
                  <tr key={s.id}>
                    <td><b>{s.name}</b>{off && <span className="pill">{t('weeklyOff')}</span>}{locked(day, s.id) && <span className="pill warn">{t('attLocked')}</span>}
                      {a?.in_at && <div className="small muted">IN {hm(a.in_at)}{a.out_at ? ` · OUT ${hm(a.out_at)}` : ''}{a.via === 'qr' ? ' · QR' : ''}</div>}</td>
                    <td className="att-btns">
                      {MARKS.map((m) => (
                        <button key={m} disabled={!canEdit(day, s.id)} className={`att m${m} ${a?.status === m ? 'on' : ''}`}
                          onClick={() => mark(day, [{ staff_id: s.id, status: a?.status === m ? null : m, late: m === 'P' || m === 'H' ? a?.late : false }])}>
                          {t(MARK_KEY[m])}
                        </button>
                      ))}
                    </td>
                    <td>
                      <label className="small"><input type="checkbox" disabled={!canEdit(day, s.id) || !a || !['P', 'H'].includes(a.status)} checked={!!a?.late}
                        onChange={(e) => a && mark(day, [{ staff_id: s.id, status: a.status, late: e.target.checked }])} /> {t('late')}</label>
                    </td>
                    <td><label className="small inline" title={t('permissionHelp')}>{t('permissionMin')}
                      <input key={`${s.id}${day}${a?.perm_min ?? 0}`} className="tiny" inputMode="numeric" disabled={!canEdit(day, s.id)} defaultValue={a?.perm_min || ''} placeholder="0"
                        onBlur={(e) => { const v = Math.max(0, parseInt(e.target.value, 10) || 0); if (v !== (a?.perm_min ?? 0)) void setPerm(s.id, v); }} /></label></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="small muted">{isOwner ? t('attHelpOwner') : t('attHelpCashier')}</p>
          <span className="msg">{msg}</span>
        </div>
      )}

      {tab === 'qr' && <AttendanceQr staff={staff} />}
      {tab === 'month' && (
        <div className="card">
          <div className="row gap">
            <button className="btn ghost" onClick={() => setPeriod(monthOf(period.start, -1))}>‹</button>
            <b>{inDate(period.start)} – {inDate(period.end)}</b>
            <button className="btn ghost" disabled={period.start >= monthOf(today()).start} onClick={() => setPeriod(monthOf(period.start, 1))}>›</button>
          </div>
          <div className="att-scroll">
            <table className="att-grid">
              <thead>
                <tr><th>{t('name')}</th>
                  {daysBetween(period.start, period.end).map((d) => <th key={d} className={weekday(d) === 0 ? 'sun' : ''}>{Number(d.slice(8))}</th>)}
                  <th>P</th><th>½</th><th>A</th><th>L</th><th>{t('late')}</th></tr>
              </thead>
              <tbody>
                {staff.map((s) => {
                  const rows = att.filter((a) => a.staff_id === s.id);
                  const c = (m: Mark) => rows.filter((a) => a.status === m).length;
                  return (
                    <tr key={s.id}>
                      <td className="nm">{s.name}</td>
                      {daysBetween(period.start, period.end).map((d) => {
                        const a = byKey.get(`${s.id}|${d}`);
                        return <td key={d} className={`cell ${locked(d, s.id) ? 'shut' : ''} ${a ? 'm' + a.status : ''} ${a?.late ? 'late' : ''} ${weekday(d) === 0 ? 'sun' : ''}`}
                          title={a ? t(MARK_KEY[a.status]) : ''}
                          onClick={() => canEdit(d, s.id) && isOwner && mark(d, [{ staff_id: s.id, status: nextMark(a?.status ?? null), late: false }])}>
                          {d > today() ? '' : a ? a.status : '·'}
                        </td>;
                      })}
                      <td>{c('P')}</td><td>{c('H')}</td><td>{c('A')}</td><td>{c('L')}</td><td>{rows.filter((a) => a.late).length}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="small muted">{t('attLegend')}</p>
          <span className="msg">{msg}</span>
        </div>
      )}
    </section>
  );
}
