import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fetchAll } from '../lib/fetchAll';
import { useSession } from '../lib/session';
import type { CatalogueRow } from '../lib/catalogue';
import { rs, toPaise } from '../lib/gst';
import { calcPurchase, costExGst } from '../lib/purchase';
import ItemPicker from '../components/ItemPicker';
import ScanBill, { type BillLine, type ReadBill, type Picked } from '../components/ScanBill';
import { matchSupplier } from '../lib/aiMatch';

export interface PrefillLine { variant_id: string; qty: number; cost: number }
interface Line { key: string; row: CatalogueRow; qty: string; cost: string; gst: string }
interface Supplier { id: string; name: string; state_code: string; is_active: boolean; gstin: string | null }

const GST_RATES = [0, 5, 12, 18, 28];

export default function PurchaseForm({ kind, supplierId, poId, prefill, onDone }: {
  kind: 'purchase' | 'return'; supplierId?: string; poId?: string; prefill?: PrefillLine[]; onDone: (changed: boolean) => void;
}) {
  const { t } = useSession();
  const [rows, setRows] = useState<CatalogueRow[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [sup, setSup] = useState(supplierId ?? '');
  const [billNo, setBillNo] = useState('');
  const [billDate, setBillDate] = useState('');
  const [entryDate, setEntryDate] = useState(new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10));
  const [freight, setFreight] = useState('');
  const [incl, setIncl] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<{ line: BillLine; options: CatalogueRow[] }[]>([]);
  const [readNote, setReadNote] = useState('');
  const [saved, setSaved] = useState<{ doc_no: string; items: { variant_id: string; qty: number }[] } | null>(null);

  useEffect(() => {
    Promise.all([
      fetchAll((a, b) => supabase.from('stock_value').select('*').order('variant_id').range(a, b)),
      supabase.from('supplier').select('id,name,state_code,is_active,gstin').eq('is_active', true).order('name'),
    ]).then(([c, s]) => {
      const cat = (c.data as (CatalogueRow & { cost_paise: number | null; last_cost: number | null })[]) ?? [];
      setRows(cat); setSuppliers((s.data as Supplier[]) ?? []);
      if (prefill?.length) {
        setLines(prefill.map((p) => {
          const r = cat.find((x) => x.variant_id === p.variant_id)!;
          return { key: crypto.randomUUID(), row: r, qty: String(p.qty), cost: String(p.cost / 100), gst: '5' };
        }).filter((l) => l.row));
      }
    });
  }, [prefill]);

  const supplier = suppliers.find((s) => s.id === sup);
  const inter = !!supplier && supplier.state_code !== '33';
  const parsed = useMemo(() => lines.map((l) => {
    const rate = Number(l.gst); const c = toPaise(l.cost);
    return { qty: parseInt(l.qty, 10) || 0, gst_rate: Number.isNaN(rate) ? 0 : rate, cost: Number.isNaN(c) ? 0 : incl ? costExGst(c, rate) : c };
  }), [lines, incl]);
  const freightP = toPaise(freight || '0');
  const calc = useMemo(() => calcPurchase(parsed, Number.isNaN(freightP) ? 0 : freightP, inter), [parsed, freightP, inter]);

  function add(r: CatalogueRow) {
    setLines((ls) => {
      const i = ls.findIndex((l) => l.row.variant_id === r.variant_id);
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, qty: String((parseInt(l.qty, 10) || 0) + 1) } : l));
      const v = r as CatalogueRow & { cost_paise?: number | null; last_cost?: number | null };
      const cost = v.last_cost ?? v.cost_paise ?? null;
      return [...ls, { key: crypto.randomUUID(), row: r, qty: '1', cost: cost != null ? String(cost / 100) : '', gst: '5' }];
    });
  }
  function fromBill(b: ReadBill, picked: Picked[], unmatched: { line: BillLine; options: CatalogueRow[] }[]) {
    if (b.bill_no) setBillNo(b.bill_no);
    if (b.bill_date && /^\d{4}-\d{2}-\d{2}$/.test(b.bill_date)) setBillDate(b.bill_date);
    if (b.other_charges) setFreight(String(b.other_charges));
    setIncl(!!b.prices_include_gst);
    const s = matchSupplier(suppliers, b.supplier_name, b.supplier_gstin);
    if (s && !poId) setSup(s.id);
    setReadNote(s ? '' : `${t('supplierNotFound')}: ${b.supplier_name ?? ''} ${b.supplier_gstin ?? ''}`.trim());
    setLines((ls) => [...ls, ...picked.map((p) => ({ key: crypto.randomUUID(), row: p.row, qty: String(p.qty), cost: String(p.cost / 100), gst: String(p.gst) }))]);
    setReview(unmatched);
  }
  function choose(i: number, variantId: string) {
    const u = review[i]; const r = u.options.find((x) => x.variant_id === variantId) ?? rows.find((x) => x.variant_id === variantId);
    if (r) setLines((ls) => [...ls, { key: crypto.randomUUID(), row: r, qty: String(u.line.qty), cost: String(u.line.rate), gst: String(u.line.gst_rate) }]);
    setReview((rv) => rv.filter((_, j) => j !== i));
  }
  const patch = (key: string, p: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));

  async function save() {
    setMsg('');
    if (!sup) return setMsg(t('chooseSupplier'));
    if (!lines.length) return setMsg(t('emptyBill'));
    for (const [i, l] of lines.entries()) {
      if (!(parsed[i].qty > 0)) return setMsg(`${l.row.sku}: ${t('qty')}?`);
      if (Number.isNaN(toPaise(l.cost))) return setMsg(`${l.row.sku}: ${t('cost')}?`);
    }
    if (Number.isNaN(freightP)) return setMsg(`${t('freight')}?`);
    setBusy(true);
    const { data, error } = await supabase.rpc('create_purchase', { p: {
      kind, supplier_id: sup, supplier_bill_no: billNo, supplier_bill_date: billDate || null, entry_date: entryDate, po_id: poId ?? null,
      other_charges: kind === 'purchase' ? calc.other_charges : 0,
      lines: lines.map((l, i) => ({ variant_id: l.row.variant_id, qty: parsed[i].qty, cost: parsed[i].cost, gst_rate: parsed[i].gst_rate })),
    } });
    setBusy(false);
    if (error) return setMsg(error.message);
    setSaved({ doc_no: (data as { doc_no: string }).doc_no, items: lines.map((l, i) => ({ variant_id: l.row.variant_id, qty: parsed[i].qty })) });
  }

  if (saved) {
    return (
      <section>
        <h1>✔ {saved.doc_no}</h1>
        <p>{kind === 'purchase' ? t('purchaseSaved') : t('returnSaved')}</p>
        <div className="row wrap">
          {kind === 'purchase' && <button className="btn primary" onClick={() => {
            try { localStorage.setItem('sln.tagCopies', JSON.stringify(Object.fromEntries(saved.items.map((x) => [x.variant_id, x.qty])))); } catch { /* ignore */ }
            location.hash = '#/tags';
          }}>🏷 {t('printTagsForThese')}</button>}
          <button className="btn" onClick={() => onDone(true)}>{t('back')}</button>
        </div>
      </section>
    );
  }

  return (
    <section>
      <div className="row between wrap">
        <h1>{kind === 'purchase' ? t('newPurchase') : t('returnToSupplier')}</h1>
        <button className="btn ghost" onClick={() => onDone(false)}>← {t('back')}</button>
      </div>
      <div className="card grid2">
        <label>{t('supplier')} *<select value={sup} onChange={(e) => setSup(e.target.value)} disabled={!!poId}>
          <option value="">—</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label>{t('entryDate')}<input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} /></label>
        <label>{kind === 'purchase' ? t('supplierBillNo') : t('refOptional')}<input value={billNo} onChange={(e) => setBillNo(e.target.value)} /></label>
        <label>{t('supplierBillDate')}<input type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} /></label>
        {supplier && <p className="small muted span2">{inter ? t('igstNote') : t('cgstNote')}</p>}
      </div>
      {kind === 'purchase' && <div className="card row gap wrap"><ScanBill rows={rows} onRead={fromBill} /><span className="small muted">{t('scanBillHelp')}</span>
        {readNote && <p className="warn-text small span2">{readNote}</p>}</div>}
      {review.length > 0 && (
        <div className="card">
          <h3>{t('checkTheseLines')}</h3>
          <table className="list small"><tbody>{review.map((u, i) => (
            <tr key={i}><td><b>{u.line.description}</b>{[u.line.sku, u.line.size, u.line.colour].filter(Boolean).length > 0 && <div className="muted">{[u.line.sku, u.line.size, u.line.colour].filter(Boolean).join(' · ')}</div>}</td>
              <td className="num">{u.line.qty} × ₹{u.line.rate}</td>
              <td><select value="" onChange={(e) => e.target.value && choose(i, e.target.value)} style={{ width: 'auto', maxWidth: 320 }}>
                <option value="">{u.options.length ? t('chooseItem') : t('noMatchPickBelow')}</option>
                {u.options.map((r) => <option key={r.variant_id} value={r.variant_id}>{r.sku} · {r.brand} {r.product_name} {r.size} {r.colour ?? ''}</option>)}
              </select></td>
              <td><button className="btn ghost mini" onClick={() => setReview((rv) => rv.filter((_, j) => j !== i))}>{t('skip')}</button></td></tr>))}
          </tbody></table>
          <p className="small muted">{t('newItemHint')}</p>
        </div>
      )}
      <div className="card">
        <ItemPicker rows={rows} onPick={add} />
        <label className="inline small"><input type="checkbox" checked={incl} onChange={(e) => setIncl(e.target.checked)} style={{ width: 'auto' }} /> {t('costIncludesGst')}</label>
        <table className="list">
          <thead><tr><th>{t('productName')}</th><th className="c">{t('qty')}</th><th className="num">{incl ? t('costInclGst') : t('costExGst')}</th><th>GST %</th><th className="num">{t('taxable')}</th><th className="num">GST</th>{kind === 'purchase' && <th className="num">{t('landed')}</th>}<th /></tr></thead>
          <tbody>
            {lines.map((l, i) => {
              const c = calc.lines[i];
              return (
                <tr key={l.key}>
                  <td><b className="mono">{l.row.sku}</b> {l.row.brand} {l.row.product_name}<div className="muted small">{[l.row.size, l.row.colour].filter(Boolean).join(' / ')} · {t('stock')} {l.row.stock_qty} · {t('sellingPrice')} {rs(l.row.price_paise)}</div></td>
                  <td className="c"><input className="tiny" inputMode="numeric" value={l.qty} onChange={(e) => patch(l.key, { qty: e.target.value })} /></td>
                  <td className="num"><input className="price" inputMode="decimal" value={l.cost} onChange={(e) => patch(l.key, { cost: e.target.value })} /></td>
                  <td><select value={l.gst} onChange={(e) => patch(l.key, { gst: e.target.value })} style={{ width: 'auto' }}>{GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}</select></td>
                  <td className="num">{rs(c?.taxable ?? 0)}</td>
                  <td className="num small">{rs((c?.cgst ?? 0) + (c?.sgst ?? 0) + (c?.igst ?? 0))}</td>
                  {kind === 'purchase' && <td className="num small">{rs(c?.landed ?? 0)}</td>}
                  <td><button className="btn ghost mini" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>✕</button></td>
                </tr>
              );
            })}
            {lines.length === 0 && <tr><td colSpan={8} className="muted pad">{t('scanToAdd')}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="card totals narrow-left">
        <div className="tl"><span>{t('pieces')}</span><span>{calc.qty}</span></div>
        <div className="tl"><span>{t('taxable')}</span><span>{rs(calc.taxable)}</span></div>
        {inter ? <div className="tl"><span>IGST</span><span>{rs(calc.igst)}</span></div>
          : <><div className="tl"><span>CGST</span><span>{rs(calc.cgst)}</span></div><div className="tl"><span>SGST</span><span>{rs(calc.sgst)}</span></div></>}
        {kind === 'purchase' && <div className="tl"><span>{t('freight')}</span><input className="price" inputMode="decimal" value={freight} placeholder="0" onChange={(e) => setFreight(e.target.value)} /></div>}
        {calc.round_off !== 0 && <div className="tl muted small"><span>{t('roundOff')}</span><span>{rs(calc.round_off)}</span></div>}
        <div className="tl net"><span>{kind === 'purchase' ? t('billTotal') : t('supplierOwesBack')}</span><span>{rs(calc.net)}</span></div>
      </div>
      <div className="row sticky-save">
        <button className="btn primary big" disabled={busy || !lines.length} onClick={save}>✔ {t('save')}</button>
        <span className="msg">{msg}</span>
      </div>
    </section>
  );
}
