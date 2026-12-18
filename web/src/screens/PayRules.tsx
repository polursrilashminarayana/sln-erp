import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';

interface Rules {
  close_time: string; late_mode: 'amount' | 'half_day'; late_every: number; late_half_after_min: number;
  perm_free_min: number; early_grace_min: number; inc_mode: 'above_target' | 'all_if_target' | 'off'; inc_pct: number;
}

/** Salary rules the salary page uses automatically (owner). */
export default function PayRules({ onSaved }: { onSaved?: () => void }) {
  const { t } = useSession();
  const [r, setR] = useState<Rules | null>(null);
  const [free, setFree] = useState(2);
  const [open, setOpen] = useState('10:00');
  const [show, setShow] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    void Promise.all([
      supabase.from('setting').select('key,value').in('key', ['pay_rules', 'late_free_per_month', 'attendance_qr']),
    ]).then(([{ data }]) => {
      const m = Object.fromEntries((data ?? []).map((x) => [x.key, x.value]));
      setR(m.pay_rules as Rules); setFree(Number(m.late_free_per_month ?? 2)); setOpen((m.attendance_qr as { open_time?: string })?.open_time ?? '10:00');
    });
  }, []);
  if (!r) return null;
  const n = (k: keyof Rules) => (
    <input className="tiny" inputMode="numeric" value={r[k] as number} onChange={(e) => setR({ ...r, [k]: Math.max(0, Number(e.target.value) || 0) })} />);

  async function save() {
    const [a, b] = await Promise.all([
      supabase.from('setting').update({ value: r }).eq('key', 'pay_rules'),
      supabase.from('setting').upsert({ key: 'late_free_per_month', value: free, owner_only: true }),
    ]);
    const e = a.error ?? b.error;
    setMsg(e ? e.message : t('saved')); if (!e) onSaved?.();
  }

  return (
    <div className="card pay-rules">
      <div className="row between"><h3>⚙ {t('salaryRules')}</h3><button className="btn ghost mini" onClick={() => setShow(!show)}>{show ? '▲' : '▼'}</button></div>
      {!show ? <p className="small muted">{t('salaryRulesShort').replace('{f}', String(free)).replace('{p}', String(r.perm_free_min)).replace('{i}', r.inc_mode === 'off' ? '—' : `${r.inc_pct}%`)}</p> : (<>
        <h4>{t('workingHours')}</h4>
        <p className="row gap wrap">{t('shopOpens')} <b>{open}</b> <span className="small muted">({t('setInQrTab')})</span> · {t('shopCloses')}
          <input type="time" value={r.close_time} onChange={(e) => setR({ ...r, close_time: e.target.value })} style={{ width: 'auto' }} /></p>

        <h4>{t('lateRules')}</h4>
        <div className="rule-lines">
          <label>{t('freeLates')} {<input className="tiny" inputMode="numeric" value={free} onChange={(e) => setFree(Math.max(0, Number(e.target.value) || 0))} />}</label>
          <label><input type="radio" checked={r.late_mode === 'amount'} onChange={() => setR({ ...r, late_mode: 'amount' })} style={{ width: 'auto' }} /> {t('lateModeAmount')}</label>
          <label><input type="radio" checked={r.late_mode === 'half_day'} onChange={() => setR({ ...r, late_mode: 'half_day' })} style={{ width: 'auto' }} /> {t('lateModeHalf1')} {n('late_every')} {t('lateModeHalf2')}</label>
          <label>{t('veryLateRule1')} {n('late_half_after_min')} {t('veryLateRule2')}</label>
        </div>

        <h4>{t('permissionRules')}</h4>
        <div className="rule-lines">
          <label>{t('permFree1')} {n('perm_free_min')} {t('permFree2')}</label>
          <label>{t('earlyGrace1')} {n('early_grace_min')} {t('earlyGrace2')}</label>
          <p className="small muted">{t('permCutHow')}</p>
        </div>

        <h4>{t('incentiveRules')}</h4>
        <div className="rule-lines">
          <label><input type="radio" checked={r.inc_mode === 'above_target'} onChange={() => setR({ ...r, inc_mode: 'above_target' })} style={{ width: 'auto' }} /> {t('incAbove')}</label>
          <label><input type="radio" checked={r.inc_mode === 'all_if_target'} onChange={() => setR({ ...r, inc_mode: 'all_if_target' })} style={{ width: 'auto' }} /> {t('incAll')}</label>
          <label><input type="radio" checked={r.inc_mode === 'off'} onChange={() => setR({ ...r, inc_mode: 'off' })} style={{ width: 'auto' }} /> {t('incOff')}</label>
          {r.inc_mode !== 'off' && <label>{t('incPct')} <input className="tiny" inputMode="decimal" value={r.inc_pct} onChange={(e) => setR({ ...r, inc_pct: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })} /> %</label>}
          <p className="small muted">{t('targetWhere')}</p>
        </div>
        <button className="btn primary" onClick={save}>{t('save')}</button>
        <p className="small muted">{t('rulesJoinHelp')}</p>
      </>)}
      <span className="msg">{msg}</span>
    </div>
  );
}
