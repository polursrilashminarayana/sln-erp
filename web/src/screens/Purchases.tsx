import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { rs } from '../lib/gst';
import { inDate } from '../lib/format';
import PurchaseForm from './PurchaseForm';

interface Row {
  id: string; doc_no: string; kind: 'purchase' | 'return'; entry_date: string; supplier_bill_no: string | null; qty: number;
  taxable_total: number; cgst_total: number; sgst_total: number; igst_total: number; net_total: number; status: string; void_reason: string | null;
  supplier: { name: string } | null;
}

export default function Purchases() {
  const { t } = useSession();
  const [rows, setRows] = useState<Row[]>([]);
  const [mode, setMode] = useState<'list' | 'purchase' | 'return'>('list');
  const [from, setFrom] = useState(new Date(Date.now() + 5.5 * 3600e3 - 30 * 864e5).toISOString().slice(0, 10));
  const [voidId, setVoidId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [lines, setLines] = useState<{ sku: string; description: string; qty: number; cost: number; gst_rate: number; landed: number }[]>([]);
  const [msg, setMsg] = useState('');

  async function load() {
    const { data } = await supabase.from('purchase').select('id,doc_no,kind,entry_date,supplier_bill_no,qty,taxable_total,cgst_total,sgst_total,igst_total,net_total,status,void_reason,supplier(name)')
      .gte('entry_date', from).order('entry_date', { ascending: false }).order('created_at', { ascending: false });
    setRows((data as unknown as Row[]) ?? []);
  }
  useEffect(() => { void load(); }, [from]); // eslint-disable-line react-hooks/exhaustive-deps

  async function toggle(id: string) {
    if (open === id) { setOpen(null); return; }
    const { data } = await supabase.from('purchase_line').select('sku,description,qty,cost,gst_rate,landed').eq('purchase_id', id).order('line_no');
    setLines(data ?? []); setOpen(id);
  }
  async function doVoid() {
    const { error } = await supabase.rpc('void_purchase', { p_id: voidId, p_reason: reason });
    setMsg(error ? error.message : t('saved')); setVoidId(null); setReason(''); void load();
  }

  if (mode !== 'list') return <PurchaseForm kind={mode} onDone={(c) => { setMode('list'); if (c) void load(); }} />;

  const fin = rows.filter((r) => r.status === 'final');
  const bought = fin.filter((r) => r.kind === 'purchase').reduce((a, r) => a + r.net_total, 0);
  const itc = fin.reduce((a, r) => a + (r.kind === 'purchase' ? 1 : -1) * (r.cgst_total + r.sgst_total + r.igst_total), 0);

  return (
    <section>
      <div className="row between wrap">
        <h1>{t('purchases')}</h1>
        <div className="row">
          <button className="btn primary" onClick={() => setMode('purchase')}>+ {t('newPurchase')}</button>
          <button className="btn" onClick={() => setMode('return')}>↩ {t('returnToSupplier')}</button>
        </div>
      </div>
      <div className="row wrap"><label className="inline">{t('from')} <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 'auto' }} /></label></div>
      <div className="tiles">
        <div className="tile"><div className="tile-label">{t('purchases')}</div><div className="tile-value">{rs(bought)}</div></div>
        <div className="tile"><div className="tile-label">{t('gstInput')}</div><div className="tile-value">{rs(itc)}</div></div>
      </div>
      {msg && <p className="msg">{msg}</p>}
      <div className="card flush">
        <table className="list">
          <thead><tr><th>{t('doc')}</th><th>{t('date')}</th><th>{t('supplier')}</th><th>{t('supplierBillNo')}</th><th className="num">{t('pieces')}</th><th className="num">GST</th><th className="num">{t('billTotal')}</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => [
              <tr key={r.id} className={`click ${r.status === 'void' ? 'voided' : ''}`} onClick={() => toggle(r.id)}>
                <td className="mono"><b>{r.doc_no}</b>{r.kind === 'return' && <span className="ret-tag"> {t('returnItem')}</span>}
                  {r.status === 'void' && <div className="bad-text small">{t('cancelled')}: {r.void_reason}</div>}</td>
                <td className="nowrap">{inDate(r.entry_date)}</td><td>{r.supplier?.name}</td><td className="small">{r.supplier_bill_no}</td>
                <td className="num">{r.qty}</td><td className="num small">{rs(r.cgst_total + r.sgst_total + r.igst_total)}</td>
                <td className="num"><b>{rs(r.net_total)}</b></td>
                <td onClick={(e) => e.stopPropagation()}>{r.status === 'final' && (voidId === r.id
                  ? <span className="row"><input className="small-input" placeholder={t('reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
                      <button className="btn warn mini" disabled={!reason.trim()} onClick={doVoid}>{t('cancelBill')}</button><button className="btn ghost mini" onClick={() => setVoidId(null)}>✕</button></span>
                  : <button className="btn ghost mini" onClick={() => setVoidId(r.id)}>{t('cancelBill')}</button>)}</td>
              </tr>,
              open === r.id && (
                <tr key={r.id + 'x'}><td colSpan={8}>
                  <table className="inner"><tbody>{lines.map((l, i) => (
                    <tr key={i}><td className="mono">{l.sku}</td><td>{l.description}</td><td className="num">{l.qty} × {rs(l.cost)}</td><td>{Number(l.gst_rate)}%</td><td className="num muted small">{t('landed')} {rs(l.landed)}</td></tr>))}
                  </tbody></table>
                </td></tr>
              ),
            ])}
            {rows.length === 0 && <tr><td colSpan={8} className="muted pad">{t('nothingYet')}</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
