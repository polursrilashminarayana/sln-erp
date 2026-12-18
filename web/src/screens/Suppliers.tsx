import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { inDate, looksLikeGstin } from '../lib/format';
import { rs, toPaise } from '../lib/gst';
import { stateOfGstin } from '../lib/purchase';

interface Supplier { id: string; name: string; gstin: string | null; state_code: string; phone: string | null; address: string | null; opening_balance: number; is_active: boolean }
interface Entry { date: string; doc: string; what: string; plus: number; minus: number; status: string; id: string; kind: 'purchase' | 'return' | 'payment' }

export default function Suppliers() {
  const { t } = useSession();
  const [list, setList] = useState<Supplier[]>([]);
  const [bal, setBal] = useState<Record<string, number>>({});
  const [edit, setEdit] = useState<Partial<Supplier> | null>(null);
  const [open, setOpen] = useState<Supplier | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [pay, setPay] = useState({ amount: '', mode: 'cash', ref: '', date: new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10) });
  const [msg, setMsg] = useState('');

  async function load() {
    const [s, b] = await Promise.all([supabase.from('supplier').select('*').order('name'), supabase.from('supplier_balance').select('*')]);
    setList((s.data as Supplier[]) ?? []);
    setBal(Object.fromEntries((b.data ?? []).map((x) => [x.supplier_id, x.balance])));
  }
  useEffect(() => { void load(); }, []);

  async function save() {
    if (!edit?.name?.trim()) return setMsg(`${t('name')}?`);
    const gstin = edit.gstin?.trim().toUpperCase() || null;
    if (gstin && !looksLikeGstin(gstin)) return setMsg('GSTIN: 15 characters, e.g. 33ABCDE1234F1Z5');
    const row = { name: edit.name.trim(), gstin, state_code: stateOfGstin(gstin) ?? edit.state_code ?? '33', phone: edit.phone || null,
      address: edit.address || null, opening_balance: edit.opening_balance ?? 0 };
    const { error } = edit.id ? await supabase.from('supplier').update(row).eq('id', edit.id) : await supabase.from('supplier').insert(row);
    setMsg(error ? error.message : t('saved')); if (!error) { setEdit(null); void load(); }
  }

  async function openStatement(s: Supplier) {
    setOpen(s); setMsg('');
    const [p, sp] = await Promise.all([
      supabase.from('purchase').select('id,doc_no,kind,entry_date,supplier_bill_no,net_total,status').eq('supplier_id', s.id),
      supabase.from('supplier_payment').select('id,doc_no,pay_date,mode,amount,ref,status').eq('supplier_id', s.id),
    ]);
    const e: Entry[] = [
      ...(p.data ?? []).map((x) => ({ id: x.id, date: x.entry_date, doc: x.doc_no, kind: x.kind as 'purchase' | 'return', status: x.status,
        what: x.kind === 'purchase' ? `${t('purchase')} ${x.supplier_bill_no ?? ''}` : t('returnToSupplier'),
        plus: x.kind === 'purchase' ? x.net_total : 0, minus: x.kind === 'return' ? x.net_total : 0 })),
      ...(sp.data ?? []).map((x) => ({ id: x.id, date: x.pay_date, doc: x.doc_no, kind: 'payment' as const, status: x.status,
        what: `${t('paid')} · ${x.mode}${x.ref ? ` · ${x.ref}` : ''}`, plus: 0, minus: x.amount })),
    ].sort((a, b) => a.date.localeCompare(b.date) || a.doc.localeCompare(b.doc));
    setEntries(e);
  }

  async function doPay() {
    if (!open) return;
    const amt = toPaise(pay.amount);
    if (Number.isNaN(amt) || amt <= 0) return setMsg(`${t('amount')}?`);
    const { error } = await supabase.rpc('pay_supplier', { p: { supplier_id: open.id, amount: amt, mode: pay.mode, ref: pay.ref, pay_date: pay.date } });
    setMsg(error ? error.message : t('saved'));
    if (!error) { setPay({ ...pay, amount: '', ref: '' }); await load(); await openStatement(open); }
  }

  if (open) {
    let run = open.opening_balance;
    return (
      <section>
        <div className="row between wrap"><h1>{open.name}</h1><button className="btn ghost" onClick={() => setOpen(null)}>← {t('back')}</button></div>
        <div className="tiles"><div className="tile"><div className="tile-label">{t('youOwe')}</div><div className="tile-value">{rs(bal[open.id] ?? 0)}</div></div></div>
        <div className="card row wrap">
          <label>{t('amount')} (₹)<input className="price" inputMode="decimal" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></label>
          <label>{t('payment')}<select value={pay.mode} onChange={(e) => setPay({ ...pay, mode: e.target.value })}>
            <option value="cash">Cash</option><option value="bank">Bank transfer</option><option value="upi">UPI</option><option value="cheque">Cheque</option></select></label>
          <label>{t('refOptional')}<input value={pay.ref} onChange={(e) => setPay({ ...pay, ref: e.target.value })} /></label>
          <label>{t('date')}<input type="date" value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></label>
          <button className="btn primary" onClick={doPay}>{t('paySupplier')}</button>
          <span className="msg">{msg}</span>
        </div>
        <div className="card flush">
          <table className="list">
            <thead><tr><th>{t('date')}</th><th>{t('doc')}</th><th>{t('what')}</th><th className="num">{t('billAmount')}</th><th className="num">{t('paidOrReturned')}</th><th className="num">{t('balance')}</th></tr></thead>
            <tbody>
              <tr><td /><td /><td className="muted">{t('openingBalance')}</td><td /><td /><td className="num">{rs(run)}</td></tr>
              {entries.map((e) => {
                if (e.status === 'final') run += e.plus - e.minus;
                return (
                  <tr key={e.id} className={e.status === 'void' ? 'voided' : ''}>
                    <td className="nowrap">{inDate(e.date)}</td><td className="mono small">{e.doc}</td><td>{e.what}</td>
                    <td className="num">{e.plus ? rs(e.plus) : ''}</td><td className="num">{e.minus ? rs(e.minus) : ''}</td>
                    <td className="num"><b>{rs(run)}</b></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    );
  }

  return (
    <section>
      <div className="row between wrap">
        <h1>{t('suppliers')}</h1>
        <button className="btn primary" onClick={() => setEdit({ state_code: '33', opening_balance: 0 })}>+ {t('addSupplier')}</button>
      </div>
      {edit && (
        <div className="card grid2">
          <label>{t('name')} *<input value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
          <label>{t('gstin')}<input value={edit.gstin ?? ''} onChange={(e) => setEdit({ ...edit, gstin: e.target.value })} placeholder="33ABCDE1234F1Z5" /></label>
          <label>{t('phone')}<input value={edit.phone ?? ''} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></label>
          <label>{t('stateCode')}<input className="tiny" value={stateOfGstin(edit.gstin) ?? edit.state_code ?? '33'} disabled={!!stateOfGstin(edit.gstin)}
            onChange={(e) => setEdit({ ...edit, state_code: e.target.value })} /></label>
          <label className="span2">{t('address')}<input value={edit.address ?? ''} onChange={(e) => setEdit({ ...edit, address: e.target.value })} /></label>
          <label>{t('openingBalance')} (₹)<input className="price" inputMode="decimal" value={(edit.opening_balance ?? 0) / 100}
            onChange={(e) => { const v = toPaise(e.target.value || '0'); if (!Number.isNaN(v)) setEdit({ ...edit, opening_balance: v }); }} /></label>
          <div className="row"><button className="btn primary" onClick={save}>{t('save')}</button><button className="btn ghost" onClick={() => setEdit(null)}>{t('cancel')}</button><span className="msg">{msg}</span></div>
        </div>
      )}
      <div className="card flush">
        <table className="list">
          <thead><tr><th>{t('name')}</th><th>{t('gstin')}</th><th>{t('phone')}</th><th className="num">{t('youOwe')}</th><th /></tr></thead>
          <tbody>
            {list.map((s) => (
              <tr key={s.id} className="click" onClick={() => openStatement(s)}>
                <td><b>{s.name}</b>{s.state_code !== '33' && <span className="off" style={{ background: '#eef3ff', color: '#1e5bb8' }}>IGST</span>}</td>
                <td className="mono small">{s.gstin ?? '—'}</td><td className="small">{s.phone}</td>
                <td className="num"><b>{rs(bal[s.id] ?? 0)}</b></td>
                <td onClick={(e) => e.stopPropagation()}><button className="btn ghost mini" onClick={() => setEdit(s)}>✎</button></td>
              </tr>
            ))}
            {list.length === 0 && <tr><td colSpan={5} className="muted pad">{t('noSuppliers')}</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
