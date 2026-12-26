import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { rs, toPaise } from '../lib/gst';
import { inDate } from '../lib/format';
import { calcPay, payslipText, type PayRow } from '../lib/payroll';
import { whatsappUrl } from '../components/Receipt';
import PayRules from './PayRules';

interface Preview { back: number; rows: PayRow[] }
interface Pick { on: boolean; bonus: string; recover: string; via: 'cash' | 'bank'; inc: boolean }
interface Line { staff_id: string; period_start: string; period_end: string; incentive: number; perm_cut: number; bonus: number; earned: number; recovered: number; net: number; paid_from: string; detail: PayRow; staff: { name: string; phone: string | null } | null }
interface Run { id: string; period_start: string; period_end: string; paid_on: string; status: string; payroll_line: Line[] }

const SHOP = 'Sri Lashmi Narayana Silks & Readymades';
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

export default function Payroll() {
  const { t } = useSession();
  const [back, setBack] = useState(0);   // 0 = the salary month that ended last, for each person
  const [pv, setPv] = useState<Preview | null>(null);
  const [pick, setPick] = useState<Record<string, Pick>>({});
  const [paidOn, setPaidOn] = useState(today());
  const [runs, setRuns] = useState<Run[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function load() {
    setMsg(''); setConfirm(false);
    const [p, r] = await Promise.all([
      supabase.rpc('payroll_due', { p_back: back }),
      supabase.from('payroll_run').select('id,period_start,period_end,paid_on,status,payroll_line(staff_id,period_start,period_end,incentive,perm_cut,bonus,earned,recovered,net,paid_from,detail,staff(name,phone))')
        .order('paid_on', { ascending: false }).order('created_at', { ascending: false }).limit(40),
    ]);
    if (p.error) { setMsg(p.error.message); setPv(null); } else {
      const data = p.data as Preview; setPv(data);
      setPick(Object.fromEntries(data.rows.map((x) => {
        const e = x.gross - x.late_cut - (x.perm_cut ?? 0) + (x.incentive ?? 0);
        return [x.staff_id, { on: x.over && !x.paid_run, bonus: '', recover: String(Math.max(0, Math.min(x.due, e)) / 100), via: 'cash' as const, inc: true }];
      })));
    }
    setRuns((r.data as unknown as Run[]) ?? []);
  }
  useEffect(() => { void load(); }, [back]); // eslint-disable-line react-hooks/exhaustive-deps

  const payOf = (x: PayRow) => { const k = pick[x.staff_id]; return calcPay(x, toPaise(k?.bonus || '0'), toPaise(k?.recover || '0'), k?.inc !== false); };
  const chosen = (pv?.rows ?? []).filter((x) => pick[x.staff_id]?.on && x.over && !x.paid_run);
  const total = chosen.reduce((s, x) => s + payOf(x).net, 0);
  const set = (id: string, patch: Partial<Pick>) => setPick({ ...pick, [id]: { ...pick[id], ...patch } });

  async function pay() {
    setBusy(true); setMsg('');
    const { error } = await supabase.rpc('run_payroll', { p: {
      back, paid_on: paidOn,
      lines: chosen.map((x) => ({ staff_id: x.staff_id, period_start: x.period_start, bonus: toPaise(pick[x.staff_id].bonus || '0'), recover: toPaise(pick[x.staff_id].recover || '0'), paid_from: pick[x.staff_id].via, incentive: pick[x.staff_id].inc !== false })),
    } });
    setBusy(false);
    if (error) setMsg(error.message); else { setMsg(t('salaryPaid')); await load(); }
  }
  async function voidRun(id: string) {
    const { error } = await supabase.rpc('void_payroll', { p_id: id });
    if (error) setMsg(error.message); else await load();
  }

  return (
    <section>
      <h1>{t('payroll')}</h1>
      <p className="small muted">{t('salaryMonthHelp')}</p>
      <div className="tabs">
        <button className="tab" aria-label={t('monthBefore')} onClick={() => setBack(back + 1)}>‹</button>
        <button className={back === 0 ? 'tab on' : 'tab'} onClick={() => setBack(0)}>{t('salaryToPay')}</button>
        <button className={back === -1 ? 'tab on' : 'tab'} onClick={() => setBack(-1)}>{t('salaryRunning')}</button>
        {back > 0 && <span className="tab on">{back} {t('monthsBack')}</span>}
      </div>

      {pv && (
        <div className="card">
          {pv.rows.length === 0 ? <p className="muted pad">{t('noSalarySet')}</p> : (
            <>
              <div className="pay-scroll">
                <table className="pay-table">
                  <thead><tr><th /><th>{t('name')}</th><th className="num">{t('monthlySalary')}</th><th>{t('daysPaid')}</th><th className="num">{t('salaryForDays')}</th>
                    <th className="num">{t('lateCut')}</th><th className="num">{t('permissionCut')}</th><th className="num">{t('incentive')}</th><th>{t('bonus')}</th><th className="num">{t('staffOwes')}</th><th>{t('recover')}</th><th className="num">{t('netPay')}</th><th>{t('payFrom')}</th></tr></thead>
                  <tbody>
                    {pv.rows.map((x) => {
                      const k = pick[x.staff_id]; const p = payOf(x);
                      return (
                        <tr key={x.staff_id} className={k?.on ? '' : 'dim'}>
                          <td><input type="checkbox" aria-label={x.name} disabled={!x.over || !!x.paid_run} checked={!!k?.on && x.over && !x.paid_run} onChange={(e) => set(x.staff_id, { on: e.target.checked })} /></td>
                          <td><b>{x.name}</b><div className="small muted nowrap">{inDate(x.period_start)} – {inDate(x.period_end)}</div>
                            {x.no_joining && <div className="small warn">{t('noJoining')}</div>}
                            {x.paid_run ? <span className="pill ok-pill">✔ {t('paid')}</span> : !x.over ? <span className="pill">{t('stillRunning')}</span>
                              : <span className={x.pay_on <= today() ? 'pill warn' : 'pill'}>{t('payOn')} {inDate(x.pay_on)}</span>}</td>
                          <td className="num">{rs(x.monthly_salary)}</td>
                          <td><b>{x.paid_days}</b> / {x.period_days}
                            <div className="small muted">
                              {x.absent > 0 && <span>{t('markA')} {x.absent} · </span>}{x.half > 0 && <span>{t('markH')} {x.half} · </span>}
                              {x.leave > 0 && <span>{t('markL')} {x.leave}{x.extra_leave > 0 ? ` (${x.extra_leave} ${t('unpaid')})` : ''} · </span>}
                              {x.unmarked > 0 && <span className="warn">{x.unmarked} {t('unmarkedDays')}</span>}
                            </div></td>
                          <td className="num">{rs(x.gross)}</td>
                          <td className="num">{x.late_cut ? `−${rs(x.late_cut)}` : '—'}{x.lates > 0 && <div className="small muted">{x.lates} {t('late')} · {x.late_free} {t('free')}</div>}
                            {(x.very_late ?? 0) > 0 && <div className="small warn">{x.very_late} {t('veryLateHalf')}</div>}</td>
                          <td className="num">{x.perm_cut ? `−${rs(x.perm_cut)}` : '—'}{((x.perm_min ?? 0) + (x.early_min ?? 0)) > 0 &&
                            <div className="small muted">{(x.perm_min ?? 0) + (x.early_min ?? 0)} {t('min')} · {x.perm_free} {t('free')}</div>}</td>
                          <td className="num"><label className="inline small"><input type="checkbox" checked={k?.inc !== false} disabled={!x.incentive} onChange={(e) => set(x.staff_id, { inc: e.target.checked })} style={{ width: 'auto' }} /> {x.incentive ? `+${rs(x.incentive)}` : '—'}</label>
                            <div className="small muted">{t('salesShort')} {rs(x.sales ?? 0)}{x.target ? ` / ${rs(x.target)}` : ''}{x.target ? ` (${Math.round(100 * (x.sales ?? 0) / x.target)}%)` : ''}</div></td>
                          <td><input className="w-num" inputMode="decimal" value={k?.bonus ?? ''} placeholder="0" onChange={(e) => set(x.staff_id, { bonus: e.target.value })} /></td>
                          <td className="num">{rs(x.due)}</td>
                          <td><input className="w-num" inputMode="decimal" value={k?.recover ?? ''} disabled={x.due <= 0} onChange={(e) => set(x.staff_id, { recover: e.target.value })} /></td>
                          <td className="num"><b>{rs(p.net)}</b></td>
                          <td><select value={k?.via} onChange={(e) => set(x.staff_id, { via: e.target.value as 'cash' | 'bank' })}>
                            <option value="cash">{t('cash')}</option><option value="bank">{t('bank')}</option></select></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="row gap pay-foot">
                <label>{t('payDate')} <input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value || today())} /></label>
                <span className="grow" />
                <b>{t('totalToPay')}: {rs(total)}</b>
                {!confirm
                  ? <button className="btn" disabled={chosen.length === 0} onClick={() => setConfirm(true)}>{t('paySalary')}</button>
                  : <><span>{t('payConfirm')} ({chosen.length})</span>
                    <button className="btn" disabled={busy} onClick={pay}>{t('yesPay')}</button>
                    <button className="btn ghost" onClick={() => setConfirm(false)}>{t('cancel')}</button></>}
              </div>
              <p className="small muted">{t('payrollHelp')}</p>
            </>
          )}
        </div>
      )}
      <span className="msg">{msg}</span>

      <PayRules onSaved={load} />
      <h3>{t('pastSalary')}</h3>
      <div className="card">
        <table>
          <thead><tr><th>{t('paidOn')}</th><th>{t('name')}</th><th>{t('salaryMonth')}</th><th className="num">{t('earned')}</th><th className="num">{t('recovered')}</th><th className="num">{t('netPaid')}</th><th /></tr></thead>
          <tbody>
            {runs.flatMap((r) => r.payroll_line.map((l, i) => (
              <tr key={`${r.id}${l.staff_id}`} className={r.status === 'void' ? 'dim' : ''}>
                <td className="nowrap">{i === 0 && inDate(r.paid_on)}</td><td>{l.staff?.name}</td>
                <td className="nowrap small">{inDate(l.period_start)} – {inDate(l.period_end)}</td>
                <td className="num">{rs(l.earned)}</td><td className="num">{rs(l.recovered)}</td>
                <td className="num"><b>{rs(l.net)}</b> <span className="small muted">{t(l.paid_from === 'bank' ? 'bank' : 'cash')}</span></td>
                <td className="nowrap">{r.status === 'void' ? <span className="pill">{t('void')}</span> : <>
                  <a className="btn mini" target="_blank" rel="noreferrer" href={whatsappUrl(l.staff?.phone ?? undefined, payslipText(SHOP, l.detail, { bonus: l.bonus, recovered: l.recovered, net: l.net, earned: l.earned, incentive: l.incentive, perm_cut: l.perm_cut }, { start: l.period_start, end: l.period_end }))}>{t('payslipWhatsapp')}</a>
                  {i === 0 && <button className="btn ghost danger mini" title={t('voidSalaryHelp')} onClick={() => window.confirm(`${t('voidSalary')}? ${r.payroll_line.map((x) => x.staff?.name).join(', ')}`) && void voidRun(r.id)}>{t('voidSalary')}</button>}</>}</td>
              </tr>)))}
            {runs.length === 0 && <tr><td colSpan={7} className="muted">—</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
