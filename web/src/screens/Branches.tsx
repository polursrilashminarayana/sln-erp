import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';

interface Branch { id: string; code: string; name: string; address: string | null; is_active: boolean }
interface Counter { id: string; branch_id: string; code: string; name: string; is_active: boolean }

export default function Branches() {
  const { t } = useSession();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [counters, setCounters] = useState<Counter[]>([]);
  const [msg, setMsg] = useState('');

  async function load() {
    const [b, c] = await Promise.all([
      supabase.from('branch').select('*').order('code'),
      supabase.from('counter').select('*').order('code'),
    ]);
    setBranches(b.data ?? []); setCounters(c.data ?? []);
  }
  useEffect(() => { void load(); }, []);

  async function addCounter(branchId: string) {
    const used = counters.filter((c) => c.branch_id === branchId).map((c) => c.code);
    const code = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find((l) => !used.includes(l));
    if (!code) return;
    const { data, error } = await supabase.from('counter').insert({ branch_id: branchId, code, name: `Counter ${code}` }).select().single();
    if (error) { setMsg(error.message); return; }
    // give the new counter its own number series for the current year
    const { data: fy } = await supabase.from('financial_year').select('id,label').eq('is_current', true).single();
    if (fy && data) {
      const types = [['SALE', 'SLN'], ['EXCHANGE', 'EX'], ['CREDIT_NOTE', 'CN'], ['RECEIPT', 'RC'], ['PAYMENT', 'PY'], ['PURCHASE', 'PU'], ['ORDER', 'OR']];
      await supabase.from('number_series').insert(types.map(([d, p]) => ({
        counter_id: data.id, fy_id: fy.id, doc_type: d, prefix: `${p}/${code}/${fy.label}/`,
      })));
    }
    setMsg(t('saved')); void load();
  }

  async function toggleCounter(c: Counter) {
    await supabase.from('counter').update({ is_active: !c.is_active }).eq('id', c.id); void load();
  }
  async function renameCounter(c: Counter, name: string) {
    if (name && name !== c.name) { await supabase.from('counter').update({ name }).eq('id', c.id); void load(); }
  }

  return (
    <section>
      <h1>{t('branches')}</h1>
      {branches.map((b) => (
        <div className="card" key={b.id}>
          <h3>{b.name} <span className="muted small">({b.code})</span></h3>
          <p className="muted small">{b.address}</p>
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
