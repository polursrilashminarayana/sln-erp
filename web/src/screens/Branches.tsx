import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fetchAll } from '../lib/fetchAll';
import { useSession } from '../lib/session';
import { rs } from '../lib/gst';
import { looksLikeGstin } from '../lib/format';

interface Branch { id: string; code: string; name: string; address: string | null; phone: string | null; gstin: string | null; is_active: boolean; created_at: string }
interface Counter { id: string; branch_id: string; code: string; name: string; is_active: boolean }
type Form = { id?: string; code: string; name: string; address: string; phone: string; gstin: string; is_active: boolean };
const blank: Form = { code: '', name: '', address: '', phone: '', gstin: '', is_active: true };

export default function Branches() {
  const { t, session } = useSession();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [counters, setCounters] = useState<Counter[]>([]);
  const [stock, setStock] = useState<Record<string, { pcs: number; value: number }>>({});
  const [transit, setTransit] = useState(0);
  const [mine, setMine] = useState<string>('');
  const [form, setForm] = useState<Form | null>(null);
  const [msg, setMsg] = useState('');

  async function load() {
    const [b, c, me, bal, cost, tr] = await Promise.all([
      supabase.from('branch').select('*').order('created_at'),
      supabase.from('counter').select('*').order('code'),
      supabase.from('app_user').select('branch_id').eq('id', session?.user.id ?? '').maybeSingle(),
      fetchAll<{ variant_id: string; branch_id: string; qty: number }>((a, z) => supabase.from('stock_balance').select('variant_id,branch_id,qty').order('variant_id').order('branch_id').range(a, z)),
      fetchAll<{ variant_id: string; cost_paise: number | null }>((a, z) => supabase.from('stock_value').select('variant_id,cost_paise').order('variant_id').range(a, z)),
      supabase.from('stock_transfer').select('pieces').eq('status', 'sent'),
    ]);
    const bs = (b.data as Branch[]) ?? [];
    setBranches(bs); setCounters((c.data as Counter[]) ?? []);
    setMine(me.data?.branch_id ?? bs[0]?.id ?? '');
    const costOf = new Map(cost.data.map((x) => [x.variant_id, x.cost_paise ?? 0]));
    const s: Record<string, { pcs: number; value: number }> = {};
    for (const r of bal.data) {
      if (r.qty <= 0) continue;
      const k = (s[r.branch_id] ??= { pcs: 0, value: 0 });
      k.pcs += r.qty; k.value += r.qty * (costOf.get(r.variant_id) ?? 0);
    }
    setStock(s);
    setTransit((tr.data ?? []).reduce((a, x) => a + x.pieces, 0));
  }
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const main = branches[0]?.id;
  const active = useMemo(() => branches.filter((b) => b.is_active), [branches]);

  async function workAt(id: string) {
    const { error } = await supabase.rpc('set_my_branch', { p_branch: id });
    if (error) return setMsg(error.message);
    setMine(id); setMsg(`${t('nowWorkingAt')} ${branches.find((b) => b.id === id)?.name ?? ''}`);
  }
  async function save() {
    if (!form) return;
    if (form.gstin && !looksLikeGstin(form.gstin)) return setMsg(t('gstinLooksWrong'));
    const { error } = await supabase.rpc('save_branch', { p: form });
    if (error) return setMsg(error.message);
    setForm(null); setMsg(t('saved')); void load();
  }
  async function addCounter(branchId: string) {
    const { error } = await supabase.rpc('add_counter', { p_branch: branchId, p_name: null });
    setMsg(error ? error.message : t('saved')); void load();
  }
  async function toggleCounter(c: Counter) {
    await supabase.from('counter').update({ is_active: !c.is_active }).eq('id', c.id); void load();
  }
  async function renameCounter(c: Counter, name: string) {
    if (name && name !== c.name) { await supabase.from('counter').update({ name }).eq('id', c.id); void load(); }
  }

  return (
    <section>
      <div className="row between wrap">
        <h1>{t('branches')}</h1>
        <div className="row gap wrap">
          <a className="btn ghost" href="#/transfers">⇄ {t('transfers')}{transit > 0 ? ` · ${transit} ${t('onTheWay')}` : ''}</a>
          <button className="btn primary" onClick={() => setForm({ ...blank })}>+ {t('addBranch')}</button>
        </div>
      </div>

      {active.length > 1 && (
        <div className="card row gap wrap">
          <b>{t('iAmWorkingAt')}</b>
          <select value={mine} onChange={(e) => workAt(e.target.value)} style={{ width: 'auto' }}>
            {active.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <span className="small muted">{t('workingAtHelp')}</span>
        </div>
      )}

      {form && (
        <div className="card">
          <h3>{form.id ? t('editBranch') : t('addBranch')}</h3>
          <div className="grid2">
            {!form.id && <label>{t('branchCode')}<input value={form.code} maxLength={4} placeholder="ARN" onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase().replace(/[^A-Z]/g, '') })} /></label>}
            <label>{t('name')}<input value={form.name} placeholder="Arni" onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label>{t('address')}<input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></label>
            <label>{t('phone')}<input value={form.phone} inputMode="tel" onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
            <label>GSTIN<input value={form.gstin} placeholder={t('sameGstinHint')} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} /></label>
            {form.id && form.id !== main && <label className="inline"><input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} style={{ width: 'auto' }} /> {t('active')}</label>}
          </div>
          {!form.id && <p className="small muted">{t('newBranchHelp')}</p>}
          <div className="row gap"><button className="btn primary" onClick={save}>{t('save')}</button><button className="btn ghost" onClick={() => setForm(null)}>{t('cancel')}</button></div>
        </div>
      )}

      {branches.map((b) => (
        <div className={`card ${b.is_active ? '' : 'faded'}`} key={b.id}>
          <div className="row between wrap">
            <h3>{b.name} <span className="muted small">({b.code}){b.id === main ? ` · ${t('mainShop')}` : ''}{!b.is_active ? ` · ${t('inactive')}` : ''}{b.id === mine ? ' · ★' : ''}</span></h3>
            <button className="btn ghost mini" onClick={() => setForm({ id: b.id, code: b.code, name: b.name, address: b.address ?? '', phone: b.phone ?? '', gstin: b.gstin ?? '', is_active: b.is_active })}>✎ {t('edit')}</button>
          </div>
          <p className="muted small">{[b.address, b.phone, b.gstin && `GSTIN ${b.gstin}`].filter(Boolean).join(' · ')}</p>
          <div className="tiles">
            <div className="tile"><div className="tile-label">{t('piecesInStock')}</div><div className="tile-value">{stock[b.id]?.pcs ?? 0}</div></div>
            <div className="tile"><div className="tile-label">{t('stockValueCost')}</div><div className="tile-value">{rs(stock[b.id]?.value ?? 0)}</div></div>
          </div>
          <table>
            <thead><tr><th>{t('code')}</th><th>{t('name')}</th><th>{t('active')}</th></tr></thead>
            <tbody>
              {counters.filter((c) => c.branch_id === b.id).map((c) => (
                <tr key={c.id}>
                  <td><b>{c.code}</b></td>
                  <td><input defaultValue={c.name} onBlur={(e) => renameCounter(c, e.target.value.trim())} /></td>
                  <td><button className={c.is_active ? 'chip on' : 'chip'} onClick={() => toggleCounter(c)}>{c.is_active ? t('active') : t('inactive')}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="btn" onClick={() => addCounter(b.id)}>+ {t('add')} {t('counter')}</button>
        </div>
      ))}
      <span className="msg">{msg}</span>
    </section>
  );
}
