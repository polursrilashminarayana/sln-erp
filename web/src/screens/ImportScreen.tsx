import { useState } from 'react';
import { readSheet } from 'read-excel-file/browser';
import writeExcelFile from 'write-excel-file/browser';
import { supabase } from '../lib/supabase';
import { fetchAll } from '../lib/fetchAll';
import { useSession } from '../lib/session';
import { categoryOptions, loadMasters, type Masters } from '../lib/catalogue';
import { parseRows, TEMPLATE_HEADERS, type ExistingProduct, type ParseResult } from '../lib/importParse';
import { rs } from '../lib/gst';
import { offLabel } from '../lib/pricing';

type Cell = string | number | boolean | Date | null;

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
  const { t } = useSession();
  const [masters, setMasters] = useState<Masters | null>(null);
  const [result, setResult] = useState<ParseResult | null>(null);
  const [fileName, setFileName] = useState('');
  const [progress, setProgress] = useState('');
  const [done, setDone] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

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
    const { data: cat } = await fetchAll<{ sku: string; product_id: string; brand: string | null; product_name: string; category_id: string }>((a, b) => supabase.from('catalogue').select('sku,product_id,brand,product_name,category_id').order('variant_id').range(a, b));
    const skus = new Set((cat ?? []).map((r) => String(r.sku).toUpperCase()));
    const existing: ExistingProduct[] = Array.from(new Map((cat ?? []).map((r) => [r.product_id, r as ExistingProduct])).values());
    setResult(parseRows(rows, m, skus, existing));
  }

  async function importNow() {
    if (!result || !masters) return;
    setBusy(true); const log: string[] = [];
    // add new colours first
    if (result.newColours.length) {
      const { error } = await supabase.from('colour').insert(result.newColours.map((name) => ({ name })));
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
        variants: p.variants.map((v) => ({ size: v.size, colour_id: colourId(v.colour), sku: v.sku, opening_qty: v.opening_qty, cost_paise: v.cost_paise, reorder_level: v.reorder_level, max_stock: v.max_stock })),
      } });
      if (error) log.push(`${t('row')} ${p.rows.join(', ')}: ${error.message}`); else ok++;
    }
    setProgress(`${t('imported')}: ${ok} / ${result.products.length} ${t('products').toLowerCase()}`);
    setDone(log); setResult(null); setBusy(false);
  }

  const totalVariants = result?.products.reduce((a, p) => a + p.variants.length, 0) ?? 0;
  const totalQty = result?.products.reduce((a, p) => a + p.variants.reduce((b, v) => b + v.opening_qty, 0), 0) ?? 0;

  return (
    <section>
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
                <td className="mono small">{p.variants.map((v) => `${v.sku}${v.opening_qty ? `×${v.opening_qty}` : ''}`).join('  ')}</td>
              </tr>))}</tbody>
          </table>
          <button className="btn primary" disabled={busy || result.products.length === 0} onClick={importNow}>{t('importNow')} {totalVariants}</button>
        </div>
      )}
      {progress && <p className="msg">{progress}</p>}
      {done.length > 0 && <div className="card">{done.map((d, i) => <p key={i} className="bad-text small">{d}</p>)}</div>}
    </section>
  );
}
