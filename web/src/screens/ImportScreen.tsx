import { useEffect, useState } from 'react';
import { readSheet } from 'read-excel-file/browser';
import writeExcelFile from 'write-excel-file/browser';
import { supabase } from '../lib/supabase';
import { fetchAll } from '../lib/fetchAll';
import { useSession } from '../lib/session';
import { categoryOptions, loadMasters, type Masters } from '../lib/catalogue';
import { parseRows, TEMPLATE_HEADERS, type ExistingProduct, type ParseResult } from '../lib/importParse';
import { rs } from '../lib/gst';
import { offLabel } from '../lib/pricing';
import { colourHex, COLOUR_NAMES } from '../lib/colourNames';
import PhotoSorter from '../components/PhotoSorter';
import QuickEntry from '../components/QuickEntry';
import ChartGrid from '../components/ChartGrid';
import MultiAdd from '../components/MultiAdd';
import AddCategory from '../components/AddCategory';
import { toSheet, type QRow } from '../lib/quickEntry';
import { bestMatches } from '../lib/aiMatch';
import { skuClashes } from '../lib/cards';
import type { CatalogueRow } from '../lib/catalogue';

interface StockIn { key: number; row: QRow; item: CatalogueRow; qty: number; on: boolean; how: 'sku' | 'match'; set?: boolean }
/** count = your notes are a stock count: set stock to the written number (0 when not written); new items only for colours with stock */
export interface CheckOpts { count?: boolean; zeroNew?: boolean }

type Cell = string | number | boolean | Date | null;

/** Add each existing product's own MRP / selling price, so a new size added to it never changes its old items' prices. */
async function withBase(list: ExistingProduct[]): Promise<ExistingProduct[]> {
  if (!list.length) return list;
  const { data } = await fetchAll<{ id: string; mrp_paise: number; price_paise: number }>((a, b) => supabase.from('product').select('id,mrp_paise,price_paise').order('id').range(a, b) as never);
  const base = new Map(data.map((x) => [x.id, x]));
  return list.map((e) => ({ ...e, base_mrp: base.get(e.product_id)?.mrp_paise ?? null, base_price: base.get(e.product_id)?.price_paise ?? null }));
}

function parseCsv(text: string): Cell[][] {
  const rows: Cell[][] = []; let row: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); rows.push(row); row = []; cur = '';
    } else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

export default function ImportScreen() {
  const { t, isOwner } = useSession();
  const [masters, setMasters] = useState<Masters | null>(null);
  const [result, setResult] = useState<ParseResult | null>(null);
  const [fileName, setFileName] = useState('');
  const [progress, setProgress] = useState('');
  const [done, setDone] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [stockIn, setStockIn] = useState<StockIn[]>([]);
  const [photoFor, setPhotoFor] = useState('');
  const [warn, setWarn] = useState<string[]>([]);

  async function checkQuick(rows: QRow[], mode: CheckOpts = {}) {
    setResult(null); setDone([]); setProgress(''); setFileName('');
    const m = await loadMasters(); setMasters(m);
    const { data: cat } = await fetchAll<CatalogueRow>((a, b) => supabase.from('catalogue').select('*').order('variant_id').range(a, b));
    const live = cat.filter((r) => r.is_active);
    const bySku = new Map(live.map((r) => [r.sku.toUpperCase(), r]));
    const opts = categoryOptions(m.categories);
    const ins: StockIn[] = []; const fresh: QRow[] = [];
    // the same item read twice (two photos, photo + voice) → one row with the pieces added
    const merged = new Map<string, QRow>();
    for (const r of rows.filter((x) => x.name.trim() || x.sku.trim())) {
      const k = [r.sku, r.brand, r.name, r.category, r.size, r.colour].map((x) => x.trim().toLowerCase()).join('|');
      const o = merged.get(k);
      merged.set(k, o ? { ...o, qty: String((parseInt(o.qty, 10) || 0) + (parseInt(r.qty, 10) || 0)) } : r);
    }
    // check before anything: two items with one SKU, or a SKU already used by a different colour/size → stop and tell
    const lc = (x: string | null | undefined) => (x ?? '').trim().toLowerCase();
    const sameItem = (r: QRow, c: CatalogueRow) => (!r.size || lc(r.size) === lc(c.size)) && (!r.colour || lc(r.colour) === lc(c.colour))
      && (!r.name || lc(c.product_name).includes(lc(r.name)) || lc(r.name).includes(lc(c.product_name)));
    const other = new Map<string, string>();
    for (const r of merged.values()) { const c = r.sku ? bySku.get(r.sku.trim().toUpperCase()) : undefined;
      if (c && !sameItem(r, c)) other.set(c.sku.toUpperCase(), [c.brand, c.product_name, c.colour, c.size].filter(Boolean).join(' ')); }
    const clashes = skuClashes([...merged.values()], other);
    setWarn(clashes);
    const bad = new Set([...merged.values()].filter((r) => other.has(r.sku.trim().toUpperCase())).map((r) => r));
    [...merged.values()].forEach((r, i) => {
      if (bad.has(r)) return; // never put Maroon's pieces on White's SKU
      const qty = Math.max(0, parseInt(r.qty, 10) || 0);
      const hit = r.sku ? bySku.get(r.sku.trim().toUpperCase()) : undefined;
      if (hit && mode.count) { ins.push({ key: i, row: r, item: hit, qty, on: qty !== hit.stock_qty, how: 'sku', set: true }); return; }
      if (hit) { ins.push({ key: i, row: r, item: hit, qty, on: qty > 0, how: 'sku' }); return; }
      if (mode.count && !mode.zeroNew && qty === 0) return; // colour not in the notes → no new item
      if (!r.sku) {
        const mm = bestMatches({ text: [r.brand, r.name].join(' '), size: r.size, colour: r.colour }, live, 2);
        if (mm.sure && mm.list[0].s >= 85) { ins.push({ key: i, row: r, item: mm.list[0].r, qty, on: qty > 0, how: 'match' }); return; }
      }
      let row = r;
      if (!r.category.trim()) {
        // a new size/colour of a product you already have → take its category and brand
        const same = live.find((c) => c.product_name.trim().toLowerCase() === r.name.trim().toLowerCase() && (!r.brand || (c.brand ?? '').toLowerCase() === r.brand.trim().toLowerCase()));
        const lbl = same && opts.find((o) => o.id === same.category_id)?.label;
        if (same && lbl) row = { ...r, category: lbl, brand: r.brand || same.brand || '' };
      }
      fresh.push({ ...row, sku: r.sku.trim().toUpperCase() });
    });
    setStockIn(ins);
    const existing = fresh.length ? await withBase(Array.from(new Map(live.map((r) => [r.product_id, r as unknown as ExistingProduct])).values())) : [];
    setResult(fresh.length ? parseRows(toSheet(fresh), m, new Set(cat.map((r) => r.sku.toUpperCase())), existing) : null);
  }

  async function addStock() {
    const change = (x: StockIn) => (x.set ? x.qty - x.item.stock_qty : x.qty);
    const list = stockIn.filter((x) => x.on && change(x) !== 0);
    if (!list.length) return;
    setBusy(true);
    let ok = 0; const log: string[] = [];
    for (const [i, x] of list.entries()) {
      setProgress(`${i + 1} / ${list.length}: ${x.item.sku}`);
      const { error } = await supabase.rpc('adjust_stock', { p_variant: x.item.variant_id, p_qty: change(x), p_reason: x.set ? 'Stock count (bulk entry)' : 'Stock added (bulk entry)', p_branch: null });
      if (error) log.push(`${x.item.sku}: ${error.message}`); else ok++;
    }
    setProgress(`${t('stockAdded')}: ${ok} ${t('items')}, ${list.reduce((a, x) => a + change(x), 0)} ${t('pieces')}`);
    setDone(log); setStockIn([]); setBusy(false);
  }

  async function template() {
    const m = masters ?? await loadMasters(); setMasters(m);
    const example: (string | number)[][] = [
      ['Fly Feel', 'Full Length Leggings', 'Leggings', 'L', 'Black', '01', 280, '', 60, '', 130, 5, '', 3, 15],
      ['Fly Feel', 'Full Length Leggings', 'Leggings', 'XL', 'Black', '001', 280, '', 60, '', 130, 4, '', 3, 15],
      ['Fly Feel', 'Full Length Leggings', 'Leggings', 'XXL', 'Black', '0001', 280, 10, '', '', 130, 2, '', 2, 10],
    ];
    const head = TEMPLATE_HEADERS.map((h) => ({ value: h, fontWeight: 'bold' as const }));
    const body = example.map((r) => r.map((v, i) => (i === 5 ? { value: String(v), type: String, format: '@' } : v)));
    const cats = categoryOptions(m.categories).map((c) => [c.label]);
    const colours = m.colours.map((c) => [c.name]);
    await writeExcelFile([
      { data: [head, ...body], sheet: 'Products', columns: TEMPLATE_HEADERS.map((h) => ({ width: h === 'Product name' ? 28 : h === 'Category' ? 26 : 12 })) },
      { data: [[{ value: 'Category (copy exactly)', fontWeight: 'bold' as const }], ...cats], sheet: 'Categories', columns: [{ width: 40 }] },
      { data: [[{ value: 'Colour', fontWeight: 'bold' as const }], ...colours], sheet: 'Colours', columns: [{ width: 20 }] },
    ]).toFile('SLN-products-template.xlsx');
  }

  async function onFile(f: File) {
    setResult(null); setDone([]); setProgress(''); setFileName(f.name);
    const m = await loadMasters(); setMasters(m);
    let rows: Cell[][];
    try {
      rows = f.name.toLowerCase().endsWith('.csv') ? parseCsv(await f.text()) : (await readSheet(f)) as Cell[][];
    } catch (e) { setProgress(`${t('error')}: ${(e as Error).message}`); return; }
    const { data: cat } = await fetchAll<{ sku: string; product_id: string; brand: string | null; product_name: string; category_id: string; is_active: boolean }>((a, b) => supabase.from('catalogue').select('sku,product_id,brand,product_name,category_id,is_active').order('variant_id').range(a, b));
    const skus = new Set((cat ?? []).map((r) => String(r.sku).toUpperCase()));
    const existing = await withBase(Array.from(new Map((cat ?? []).filter((r) => r.is_active).map((r) => [r.product_id, r as ExistingProduct])).values()));
    setResult(parseRows(rows, m, skus, existing));
  }

  async function importNow() {
    if (!result || !masters) return;
    setBusy(true); const log: string[] = [];
    // add new colours first
    if (result.newColours.length) {
      const { error } = await supabase.from('colour').insert(result.newColours.map((name) => ({ name, hex: colourHex(name) })));
      if (error) { setProgress(error.message); setBusy(false); return; }
    }
    const { data: colours } = await supabase.from('colour').select('id,name');
    const colourId = (n: string) => n ? (colours ?? []).find((c) => c.name.toLowerCase() === n.toLowerCase())?.id ?? null : null;
    let ok = 0;
    for (const [i, p] of result.products.entries()) {
      setProgress(`${i + 1} / ${result.products.length}: ${p.brand_name} ${p.name}`);
      const { error } = await supabase.rpc('save_product', { p: {
        id: p.id, brand_name: p.brand_name, name: p.name, category_id: p.category_id, size_set_id: p.size_set_id,
        mrp_paise: p.mrp_paise, price_paise: p.price_paise, hsn_code: p.hsn_code,
        variants: p.variants.map((v) => ({ size: v.size, colour_id: colourId(v.colour), sku: v.sku, opening_qty: v.opening_qty, cost_paise: v.cost_paise, reorder_level: v.reorder_level, max_stock: v.max_stock, mrp_paise: v.mrp_paise, price_paise: v.price_paise })),
      } });
      if (error) log.push(`${t('row')} ${p.rows.join(', ')}: ${error.message}`); else ok++;
    }
    setProgress(`${t('imported')}: ${ok} / ${result.products.length} ${t('products').toLowerCase()}`);
    const firstP = result.products[0];
    if (ok && firstP) setPhotoFor(result.products.every((x) => x.brand_name === firstP.brand_name && x.name === firstP.name) ? `${firstP.brand_name ?? ''} ${firstP.name}`.trim() : (firstP.brand_name ?? ''));
    setDone(log); setResult(null); setBusy(false);
  }

  const totalVariants = result?.products.reduce((a, p) => a + p.variants.length, 0) ?? 0;
  const totalQty = result?.products.reduce((a, p) => a + p.variants.reduce((b, v) => b + v.opening_qty, 0), 0) ?? 0;

  return (
    <section>
      {warn.length > 0 && <div className="card" style={{ border: '2px solid #a1122b', background: '#fde2e4' }}>
        <b className="bad-text">⚠ {t('checkFound')} ({warn.length}) — {t('notAddedFix')}</b>
        <ul className="small">{warn.map((w, k) => <li key={k}>{w}</li>)}</ul></div>}
      <h1>{t('importItems')}</h1>
      <div className="card narrow-left">
        <p>{t('importHelp')}</p>
        <p className="muted small">{t('skuZeroHelp')}</p>
        <p className="muted small">{t('discountImportHelp')}</p>
        <div className="row wrap">
          <button className="btn" onClick={template}>⬇ {t('downloadTemplate')}</button>
          <label className="btn primary file-btn">{t('chooseFile')}
            <input type="file" accept=".xlsx,.csv" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} hidden />
          </label>
        </div>
        {fileName && <p className="small muted">{fileName}</p>}
      </div>

      <QuickEntryLoader onCheck={checkQuick} />

      {stockIn.length > 0 && (
        <div className="card">
          <h3>{t('alreadyInList')}</h3>
          <p className="small muted">{t('alreadyInListHelp')}</p>
          <table className="list">
            <thead><tr><th /><th>{t('whatYouGave')}</th><th>{t('yourItem')}</th><th className="num">{t('stock')}</th><th className="num">{t('addQty')} / {t('newStock')}</th><th className="num">{t('stockChange')}</th></tr></thead>
            <tbody>{stockIn.map((x) => (
              <tr key={x.key}>
                <td><input type="checkbox" checked={x.on} onChange={(e) => setStockIn((s) => s.map((y) => (y === x ? { ...y, on: e.target.checked } : y)))} style={{ width: 'auto' }} /></td>
                <td className="small">{[x.row.brand, x.row.name, x.row.size, x.row.colour, x.row.sku].filter(Boolean).join(' · ')}</td>
                <td><b className="mono">{x.item.sku}</b> {x.item.brand} {x.item.product_name} · {x.item.size} {x.item.colour ?? ''}{x.how === 'match' && <span className="pill warn">{t('matchedByName')}</span>}</td>
                <td className="num">{x.item.stock_qty}</td>
                <td className="num">{x.set && <span className="small muted">= </span>}<input className="tiny" inputMode="numeric" value={x.qty} onChange={(e) => setStockIn((s) => s.map((y) => (y === x ? { ...y, qty: Math.max(0, parseInt(e.target.value, 10) || 0) } : y)))} /></td>
                <td className="num">{(() => { const d = x.set ? x.qty - x.item.stock_qty : x.qty; return <b className={d < 0 ? 'bad-text' : d > 0 ? 'ok-text' : 'muted'}>{d > 0 ? `+${d}` : d}</b>; })()}</td>
              </tr>))}</tbody>
          </table>
          {stockIn.some((x) => x.set) && <p className="small">{t('countModeNote')}</p>}
          <button className="btn primary" disabled={busy || !stockIn.some((x) => x.on && (x.set ? x.qty !== x.item.stock_qty : x.qty > 0))} onClick={addStock}>✓ {t('saveStock')} ({stockIn.filter((x) => x.on).length} {t('items')})</button>
          <p className="small muted">{t('addStockNote')}</p>
        </div>
      )}

      {result && (
        <div className="card">
          <p><b className="ok-text">{totalVariants} {t('rowsOk')}</b> ({result.products.length} {t('products').toLowerCase()}, {totalQty} {t('pieces')})
            {result.problems.length > 0 && <> · <b className="bad-text">{result.problems.length} {t('rowsBad')}</b></>}</p>
          {result.newColours.length > 0 && <p className="small">{t('newColour')}: {result.newColours.join(', ')}</p>}
          {result.numericSkus > 0 && <p className="small warn-text">⚠ {result.numericSkus} SKU · {t('skuZeroHelp')}</p>}
          {result.problems.length > 0 && (
            <table className="list"><thead><tr><th>{t('row')}</th><th>{t('problem')}</th></tr></thead>
              <tbody>{result.problems.slice(0, 200).map((p, i) => <tr key={i}><td>{p.row}</td><td>{p.message}</td></tr>)}</tbody></table>
          )}
          <table className="list">
            <thead><tr><th>{t('brand')} / {t('productName')}</th><th>{t('category')}</th><th>{t('mrp')}</th><th>{t('sellingPrice')}</th><th>{t('discountPct')}</th><th>{t('sku')}</th></tr></thead>
            <tbody>{result.products.slice(0, 200).map((p) => (
              <tr key={p.key}>
                <td>{p.brand_name} {p.name}{p.id && <span className="muted small"> (+ existing)</span>}</td>
                <td className="small">{p.category_label}</td><td>{rs(p.mrp_paise)}</td><td>{rs(p.price_paise)}</td><td>{offLabel(p.mrp_paise, p.price_paise) || '—'}</td>
                <td className="mono small">{p.variants.map((v) => `${v.sku}${v.opening_qty ? `×${v.opening_qty}` : ''}${v.mrp_paise != null ? ` (${rs(v.mrp_paise)}/${rs(v.price_paise ?? v.mrp_paise)})` : ''}`).join('  ')}</td>
              </tr>))}</tbody>
          </table>
          <button className="btn primary" disabled={busy || result.products.length === 0} onClick={importNow}>{t('importNow')} {totalVariants}</button>
    </div>
      )}
      {progress && <p className="msg">{progress}</p>}
      {done.length > 0 && <div className="card">{done.map((d, i) => <p key={i} className="bad-text small">{d}</p>)}</div>}
      {isOwner && <PhotoSorter filter={photoFor} />}
    </section>
  );
}

/** Loads category and colour names for the quick entry grid. */
function QuickEntryLoader({ onCheck }: { onCheck: (rows: QRow[], opts?: CheckOpts) => void }) {
  const [m, setM] = useState<Masters | null>(null);
  const [adding, setAdding] = useState(false);
  const [fresh, setFresh] = useState('');
  useEffect(() => { void loadMasters().then(setM); }, []);
  if (!m) return null;
  const addCat = () => setAdding(true);
  const opts = categoryOptions(m.categories);
  const cats = opts.map((c) => c.label);
  // each category's sizes: its own size set, else its parent's
  const setOf = (id: string | null) => m.sizeSets.find((z) => z.id === id)?.sizes ?? [];
  const catSizes = Object.fromEntries(opts.map((o) => [o.label, setOf(o.cat.size_set_id ?? m.categories.find((c) => c.id === o.cat.parent_id)?.size_set_id ?? null)]));
  return <>
    {adding && <AddCategory m={m} onClose={() => setAdding(false)} onSaved={(label) => { setAdding(false); void loadMasters().then((x) => { setM(x); setFresh(label); }); }} />}
    <MultiAdd categories={cats} brands={m.brands.map((b) => b.name)} sizes={[...new Set(m.sizeSets.flatMap((z) => z.sizes))]} onCheck={onCheck} onAddCategory={addCat} />
    <ChartGrid categories={cats} sizeSets={m.sizeSets} catSizes={catSizes} onCheck={onCheck} onAddCategory={addCat} newCategory={fresh} />
    <QuickEntry onAddCategory={addCat} categories={categoryOptions(m.categories).map((c) => c.label)} colours={[...new Set([...m.colours.filter((c) => c.is_active).map((c) => c.name), ...COLOUR_NAMES])]} onCheck={onCheck} />
  </>;
}
