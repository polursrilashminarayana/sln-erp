import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { rs, toPaise } from '../lib/gst';

interface Staff { id: string; name: string; phone: string | null; is_active: boolean; sort_order: number }
interface Pay { staff_id: string; monthly_salary: number; joining_date: string | null; leaving_date: string | null; paid_leaves: number; late_cut: number; weekly_off: number | null; sales_target: number; inc_pct: number | null }

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

export default function StaffScreen() {
  const { t } = useSession();
  const [list, setList] = useState<Staff[]>([]);
  const [pay, setPay] = useState<Record<string, Pay>>({});
  const [due, setDue] = useState<Record<string, number>>({});
  const [freeLates, setFreeLates] = useState('2');
  const [name, setName] = useState('');
  const [msg, setMsg] = useState('');

  const load = async () => {
    const [s, p, d, f] = await Promise.all([
      supabase.from('staff').select('*').order('sort_order').order('name'),
      supabase.from('staff_pay').select('*'),
      supabase.from('staff_due').select('staff_id,due'),
      supabase.from('setting').select('value').eq('key', 'late_free_per_month').maybeSingle(),
    ]);
    setList((s.data as Staff[]) ?? []);
    setPay(Object.fromEntries(((p.data ?? []) as Pay[]).map((x) => [x.staff_id, x])));
    setDue(Object.fromEntries(((d.data ?? []) as { staff_id: string; due: number }[]).map((x) => [x.staff_id, x.due])));
    if (f.data) setFreeLates(String((f.data as { value: number }).value));
  };
  useEffect(() => { void load(); }, []);

  async function run(p: PromiseLike<{ error: { message: string } | null }>) {
    const { error } = await p; setMsg(error ? error.message : t('saved')); await load();
  }
  const savePay = (id: string, patch: Partial<Pay>) =>
    run(supabase.from('staff_pay').upsert({ ...(pay[id] ?? { staff_id: id }), ...patch, staff_id: id }));

  return (
    <section>
      <h1>{t('salesStaff')}</h1>
      <p className="muted small">{t('salesStaffHelp')}</p>
      <div className="card">
        <form className="row addrow" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { void run(supabase.from('staff').insert({ name: name.trim(), sort_order: list.length + 1 })); setName(''); } }}>
          <input value={name} placeholder={t('name')} onChange={(e) => setName(e.target.value)} />
          <button className="btn">+ {t('add')}</button>
        </form>
        <div className="pay-scroll">
          <table className="staff-table">
            <thead><tr><th>{t('name')}</th><th>{t('phone')}</th><th>{t('monthlySalary')} ₹</th><th>{t('joiningDate')}</th><th>{t('leavingDate')}</th>
              <th>{t('paidLeaves')}</th><th>{t('lateCutEach')} ₹</th><th>{t('weeklyOff')}</th><th>{t('salesTarget')} ₹</th><th>{t('incentivePct')}</th><th className="num">{t('staffOwes')}</th><th>{t('active')}</th></tr></thead>
            <tbody>
              {list.map((s) => {
                const p = pay[s.id];
                return (
                  <tr key={s.id + (p?.monthly_salary ?? '')}>
                    <td><input defaultValue={s.name} onBlur={(e) => e.target.value.trim() && e.target.value !== s.name && run(supabase.from('staff').update({ name: e.target.value.trim() }).eq('id', s.id))} /></td>
                    <td><input className="w-phone" defaultValue={s.phone ?? ''} inputMode="tel" onBlur={(e) => e.target.value !== (s.phone ?? '') && run(supabase.from('staff').update({ phone: e.target.value || null }).eq('id', s.id))} /></td>
                    <td><input className="w-num" inputMode="decimal" defaultValue={p ? String(p.monthly_salary / 100) : ''} placeholder="0"
                      onBlur={(e) => toPaise(e.target.value || '0') !== (p?.monthly_salary ?? 0) && savePay(s.id, { monthly_salary: toPaise(e.target.value || '0') })} /></td>
                    <td><input type="date" defaultValue={p?.joining_date ?? ''} onBlur={(e) => (e.target.value || null) !== (p?.joining_date ?? null) && savePay(s.id, { joining_date: e.target.value || null })} /></td>
                    <td><input type="date" defaultValue={p?.leaving_date ?? ''} onBlur={(e) => (e.target.value || null) !== (p?.leaving_date ?? null) && savePay(s.id, { leaving_date: e.target.value || null })} /></td>
                    <td><input className="w-small" inputMode="decimal" defaultValue={p ? String(p.paid_leaves) : ''} placeholder="0"
                      onBlur={(e) => Number(e.target.value || 0) !== Number(p?.paid_leaves ?? 0) && savePay(s.id, { paid_leaves: Number(e.target.value || 0) })} /></td>
                    <td><input className="w-small" inputMode="decimal" defaultValue={p ? String(p.late_cut / 100) : ''} placeholder="0"
                      onBlur={(e) => toPaise(e.target.value || '0') !== (p?.late_cut ?? 0) && savePay(s.id, { late_cut: toPaise(e.target.value || '0') })} /></td>
                    <td><select value={p?.weekly_off ?? ''} onChange={(e) => savePay(s.id, { weekly_off: e.target.value === '' ? null : Number(e.target.value) })}>
                      <option value="">—</option>{DAYS.map((d, i) => <option key={d} value={i}>{t(d)}</option>)}</select></td>
                    <td><input className="w-small" inputMode="decimal" defaultValue={p?.sales_target ? String(p.sales_target / 100) : ''} placeholder="0"
                      onBlur={(e) => toPaise(e.target.value || '0') !== (p?.sales_target ?? 0) && savePay(s.id, { sales_target: toPaise(e.target.value || '0') })} /></td>
                    <td><input className="w-small" inputMode="decimal" defaultValue={p?.inc_pct != null ? String(p.inc_pct) : ''} placeholder={t('asRule')}
                      onBlur={(e) => { const v = e.target.value.trim() === '' ? null : Math.min(100, Math.max(0, Number(e.target.value) || 0)); if (v !== (p?.inc_pct ?? null)) savePay(s.id, { inc_pct: v }); }} /></td>
                    <td className="num">{due[s.id] ? rs(due[s.id]) : '—'}</td>
                    <td><button className={s.is_active ? 'chip on' : 'chip'} onClick={() => run(supabase.from('staff').update({ is_active: !s.is_active }).eq('id', s.id))}>{s.is_active ? t('active') : t('inactive')}</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="row gap">
          <label>{t('freeLates')} <input className="w-small" inputMode="numeric" value={freeLates} onChange={(e) => setFreeLates(e.target.value)}
            onBlur={() => run(supabase.from('setting').upsert({ key: 'late_free_per_month', value: Math.max(0, Math.floor(Number(freeLates) || 0)), owner_only: true }))} /></label>
        </div>
        <p className="small muted">{t('salaryHelp')}</p>
        <span className="msg">{msg}</span>
      </div>
    </section>
  );
}
