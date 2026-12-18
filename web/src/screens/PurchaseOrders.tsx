import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fetchAll } from '../lib/fetchAll';
import { useSession } from '../lib/session';
import type { CatalogueRow } from '../lib/catalogue';
import { rs, toPaise } from '../lib/gst';
import { inDate } from '../lib/format';
import ItemPicker from '../components/ItemPicker';
import PurchaseForm, { type PrefillLine } from './PurchaseForm';

interface PoLine { id?: number; variant_id: string; qty: number; cost: number; received_qty: number }
interface Po { id: string; po_no: string; supplier_id: string; po_date: string; expected_date: string | null; status: string; note: string | null;
  supplier: { name: string } | null; po_line: PoLine[] }
interface Supplier { id: string; name: string }

/** Items picked on the Stock › Reorder tab arrive here to become a new order. */
export function stagePo(supplierId: string | null, lines: { variant_id: string; qty: number; cost: number }[]) {
  try { localStorage.setItem('sln.newPo', JSON.stringify({ supplierId, lines })); } catch { /* ignore */ }
}

export default function PurchaseOrders() {
  const { t } = useSession();
  const [list, setList] = useState<Po[]>([]);
  const [rows, setRows] = useState<CatalogueRow[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [edit, setEdit] = useState<{ id?: string; supplier_id: string; expected_date: string; note: string; lines: { variant_id: string; qty: string; cost: string }[] } | null>(null);
  const [receive, setReceive] = useState<{ po: Po; prefill: PrefillLine[] } | null>(null);
  const [msg, setMsg] = useState('');

  async function load() {
    const [p, c, s] = await Promise.all([
      supabase.from('purchase_order').select('*, supplier(name), po_line(id,variant_id,qty,cost,received_qty)').order('po_date', { ascending: false }).limit(200),
      fetchAll((a, b) => supabase.from('stock_value').select('*').order('variant_id').range(a, b)),
      supabase.from('supplier').select('id,name').eq('is_active', true).order('name'),
    ]);
    setList((p.data as Po[]) ?? []); setRows((c.data as CatalogueRow[]) ?? []); setSuppliers((s.data as Supplier[]) ?? []);
  }
  useEffect(() => {
    void load();
    try {
      const staged = localStorage.getItem('sln.newPo');
      if (staged) {
        const s = JSON.parse(staged) as { supplierId: string | null; lines: { variant_id: string; qty: number; cost: number }[] };
        setEdit({ supplier_id: s.supplierId ?? '', expected_date: '', note: '', lines: s.lines.map((l) => ({ variant_id: l.variant_id, qty: String(l.qty), cost: l.cost ? String(l.cost / 100) : '' })) });
        localStorage.removeItem('sln.newPo');
      }
    } catch { /* ignore */ }
  }, []);

  const byId = new Map(rows.map((r) => [r.variant_id, r]));

  async function save() {
    if (!edit) return;
    if (!edit.supplier_id) return setMsg(t('chooseSupplier'));
    const lines = edit.lines.map((l) => ({ variant_id: l.variant_id, qty: parseInt(l.qty, 10), cost: l.cost ? toPaise(l.cost) : 0 }));
    if (lines.some((l) => !(l.qty > 0) || Number.isNaN(l.cost))) return setMsg(`${t('qty')} / ${t('cost')}?`);
    const { error } = await supabase.rpc('save_po', { p: { id: edit.id, supplier_id: edit.supplier_id, expected_date: edit.expected_date || null, note: edit.note, lines } });
    setMsg(error ? error.message : t('saved')); if (!error) { setEdit(null); void load(); }
  }

  if (receive) {
    return <PurchaseForm kind="purchase" supplierId={receive.po.supplier_id} poId={receive.po.id} prefill={receive.prefill}
      onDone={(c) => { setReceive(null); if (c) void load(); }} />;
  }

  if (edit) {
    const total = edit.lines.reduce((a, l) => a + (parseInt(l.qty, 10) || 0) * (toPaise(l.cost || '0') || 0), 0);
    return (
      <section>
        <div className="row between wrap"><h1>{edit.id ? t('editPo') : t('newPo')}</h1><button className="btn ghost" onClick={() => setEdit(null)}>← {t('back')}</button></div>
        <div className="card grid2">
          <label>{t('supplier')} *<select value={edit.supplier_id} onChange={(e) => setEdit({ ...edit, supplier_id: e.target.value })}>
            <option value="">—</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label>{t('expectedDate')}<input type="date" value={edit.expected_date} onChange={(e) => setEdit({ ...edit, expected_date: e.target.value })} /></label>
          <label className="span2">{t('note')}<input value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} /></label>
        </div>
        <div className="card">
          <ItemPicker rows={rows} onPick={(r) => setEdit({ ...edit, lines: edit.lines.some((l) => l.variant_id === r.variant_id) ? edit.lines
            : [...edit.lines, { variant_id: r.variant_id, qty: '1', cost: (r as CatalogueRow & { last_cost?: number }).last_cost ? String(((r as CatalogueRow & { last_cost: number }).last_cost) / 100) : '' }] })} />
          <table className="list">
            <thead><tr><th>{t('productName')}</th><th className="num">{t('stock')}</th><th className="c">{t('qty')}</th><th className="num">{t('costExGst')}</th><th /></tr></thead>
            <tbody>{edit.lines.map((l, i) => { const r = byId.get(l.variant_id); return (
              <tr key={l.variant_id}>
                <td><b className="mono">{r?.sku}</b> {r?.brand} {r?.product_name} <span className="muted small">{r?.size} {r?.colour}</span></td>
                <td className="num">{r?.stock_qty}</td>
                <td className="c"><input className="tiny" inputMode="numeric" value={l.qty} onChange={(e) => setEdit({ ...edit, lines: edit.lines.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)) })} /></td>
                <td className="num"><input className="price" inputMode="decimal" value={l.cost} onChange={(e) => setEdit({ ...edit, lines: edit.lines.map((x, j) => (j === i ? { ...x, cost: e.target.value } : x)) })} /></td>
                <td><button className="btn ghost mini" onClick={() => setEdit({ ...edit, lines: edit.lines.filter((_, j) => j !== i) })}>✕</button></td>
              </tr>); })}</tbody>
          </table>
          <p className="small">{t('estimatedValue')}: <b>{rs(total)}</b> + GST</p>
        </div>
        <div className="row"><button className="btn primary" onClick={save}>{t('save')}</button><span className="msg">{msg}</span></div>
      </section>
    );
  }

  return (
    <section>
      <div className="row between wrap">
        <h1>{t('purchaseOrders')}</h1>
        <button className="btn primary" onClick={() => setEdit({ supplier_id: '', expected_date: '', note: '', lines: [] })}>+ {t('newPo')}</button>
      </div>
      {msg && <p className="msg">{msg}</p>}
      <div className="card flush">
        <table className="list">
          <thead><tr><th>{t('doc')}</th><th>{t('date')}</th><th>{t('supplier')}</th><th className="num">{t('ordered')}</th><th className="num">{t('received')}</th><th>{t('status')}</th><th /></tr></thead>
          <tbody>
            {list.map((p) => {
              const ord = p.po_line.reduce((a, l) => a + l.qty, 0), rec = p.po_line.reduce((a, l) => a + l.received_qty, 0);
              const live = p.status === 'open' || p.status === 'partial';
              return (
                <tr key={p.id}>
                  <td className="mono"><b>{p.po_no}</b></td><td className="nowrap">{inDate(p.po_date)}{p.expected_date && <div className="muted small">→ {inDate(p.expected_date)}</div>}</td>
                  <td>{p.supplier?.name}</td><td className="num">{ord}</td><td className="num">{rec}</td>
                  <td><span className={`po-status ${p.status}`}>{t(`po_${p.status}` as never)}</span></td>
                  <td className="nowrap">{live && <>
                    <button className="btn primary mini" onClick={() => setReceive({ po: p, prefill: p.po_line.filter((l) => l.received_qty < l.qty).map((l) => ({ variant_id: l.variant_id, qty: l.qty - l.received_qty, cost: l.cost })) })}>📦 {t('receive')}</button>
                    <button className="btn ghost mini" onClick={() => setEdit({ id: p.id, supplier_id: p.supplier_id, expected_date: p.expected_date ?? '', note: p.note ?? '', lines: p.po_line.map((l) => ({ variant_id: l.variant_id, qty: String(l.qty), cost: l.cost ? String(l.cost / 100) : '' })) })}>✎</button>
                    <button className="btn ghost mini" onClick={async () => { await supabase.rpc('close_po', { p_id: p.id }); void load(); }}>{t('closePo')}</button>
                  </>}</td>
                </tr>
              );
            })}
            {list.length === 0 && <tr><td colSpan={7} className="muted pad">{t('nothingYet')}</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
