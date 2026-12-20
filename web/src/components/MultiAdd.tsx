import { useEffect, useRef, useState } from 'react';
import { useSession } from '../lib/session';
import { useAiCfg } from '../lib/aiCfg';
import { askJson, fileToPart, type Part } from '../lib/ai';
import CameraSnap from './CameraSnap';
import { supabase } from '../lib/supabase';
import { fetchAll } from '../lib/fetchAll';
import { arrange, fillSkus, guessCategory, multiRows, nextSkuNumber, parseMulti, type AiProduct, type MaProduct } from '../lib/multiAdd';
import type { QRow } from '../lib/quickEntry';

const KEEP = 'sln.multiText';
const SCHEMA = { type: 'OBJECT', properties: {
  products: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
    brand: { type: 'STRING', description: 'brand only if written, else empty' },
    name: { type: 'STRING', description: 'product name as written, spelling corrected (e.g. "jeen pant" → "Jeans Pant"), without brand, size or price' },
    category: { type: 'STRING', description: 'the closest category from the list, copied exactly; empty if none fits' },
    mrp: { type: 'NUMBER', description: 'MRP / tag price if written, else 0' },
    price: { type: 'NUMBER', description: 'selling price if written (a single price = selling price), else 0' },
    cost: { type: 'NUMBER', description: 'cost / purchase price if written, else 0' },
    sizes: { type: 'ARRAY', items: { type: 'OBJECT', properties: { size: { type: 'STRING' },
      sku: { type: 'STRING', description: 'SKU / item code / barcode number written for this size, exactly as written (keep leading zeros); empty if none — never make one up' }, qty: { type: 'NUMBER', description: 'pieces; dozens × 12; "9+5" → 14' } }, required: ['size', 'qty'] } } },
    required: ['name', 'sizes'] } },
  doubts: { type: 'STRING', description: 'short note of anything unclear or blotted, in the owner\'s language; empty if all clear' } }, required: ['products'] };

/** Many products at once, each with its own price and sizes + pieces: "open top price 215 size m-10 l-20 …". */
export default function MultiAdd({ categories, sizes, brands = [], onCheck, onAddCategory }: { categories: string[]; sizes: string[]; brands?: string[]; onCheck: (rows: QRow[]) => void; onAddCategory?: () => void }) {
  const { t, isOwner } = useSession();
  const [text, setText] = useState(() => localStorage.getItem(KEEP) ?? '');
  const [list, setList] = useState<MaProduct[]>([]);
  const [used, setUsed] = useState<Set<string>>(new Set());
  const [from, setFrom] = useState('');
  const { cfg } = useAiCfg();
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [cam, setCam] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  /** AI reads photos (notes, bills, tags) and/or the typed text; the result is tidied by fixed rules and added to the table. */
  async function aiRead(files: File[]) {
    if (!cfg?.gemini_key) { setMsg(t('aiNeedsKey')); return; }
    if (!files.length && !text.trim()) return;
    setBusy(files.length ? t('readingPhoto') : t('multiAiReading')); setMsg('');
    try {
      const parts: Part[] = [];
      for (const f of files) parts.push(await fileToPart(f, 2200));
      parts.push({ text: [
        'Read the clothing shop stock list below / in the photos (handwritten notes, supplier bill, or typed text; Tamil, English or Tanglish; the photo may be rotated).',
        'Make ONE entry per brand + product + price, with every size, its pieces and its SKU if written. Columns may be Brand, Product, SKU, Size, Qty, Price in any order. A line like "open top 215 m-10 l-20" = product Open Top, price 215, M 10 pcs, L 20 pcs. Numbers like 28, 30, 36 next to pants/jeans are waist sizes. A size followed by number-number pairs, like "L 335-1, 445-2", means size L: SKU 335 = 1 piece, SKU 445 = 2 pieces (one size entry per SKU).',
        'Copy numbers exactly as written. Never invent products, sizes, pieces or prices; if something cannot be read, leave it out and say so in "doubts".',
        `Categories (copy the closest exactly): ${categories.join(' | ')}`,
        `Sizes used in the shop: ${sizes.join(', ')}`,
        brands.length ? `Brands the shop has (use the same spelling): ${brands.join(', ')}` : '',
        text.trim() && !files.length ? `Text:\n${text.trim()}` : text.trim() ? `Also typed by the owner (use it too):\n${text.trim()}` : '',
      ].filter(Boolean).join('\n') });
      const r = await askJson<{ products: AiProduct[]; doubts?: string }>(cfg, parts, SCHEMA);
      const before = list.length;
      const next = arrange(files.length ? list : [], r.products ?? [], categories, brands);
      setList(next);
      const pcs = next.reduce((a, p) => a + p.sizes.reduce((b, s) => b + (Number(s.qty) || 0), 0), 0);
      setMsg(`✓ ${next.length} ${t('products').toLowerCase()} · ${pcs} ${t('pieces')}${files.length && before ? ` (+${next.length - before})` : ''}${r.doubts?.trim() ? ` · ⚠ ${r.doubts.trim()}` : ''} — ${t('checkThenSave')}`);
    } catch (e) { setMsg((e as Error).message); }
    setBusy('');
  }

  useEffect(() => {
    void fetchAll<{ sku: string }>((a, b) => supabase.from('catalogue').select('sku').order('variant_id').range(a, b) as never)
      .then((r) => { const s = new Set(r.data.map((x) => String(x.sku).toUpperCase())); setUsed(s); setFrom(String(nextSkuNumber(s))); });
  }, []);

  const keepText = (v: string) => { setText(v); try { localStorage.setItem(KEEP, v); } catch { /* */ } };
  const read = () => setList(parseMulti(text, sizes, brands).map((p) => ({ ...p, category: guessCategory(p.name, categories) })));
  const edit = (i: number, o: Partial<MaProduct>) => setList(list.map((p, k) => (k === i ? { ...p, ...o } : p)));
  const editSize = (i: number, j: number, o: Partial<MaProduct['sizes'][number]>) =>
    edit(i, { sizes: list[i].sizes.map((s, k) => (k === j ? { ...s, ...o } : s)) });
  const rows = multiRows(list);
  const pcs = rows.reduce((a, r) => a + (Number(r.qty) || 0), 0);
  const missing = [
    list.some((p) => !p.name.trim()) && t('productName'), list.some((p) => !p.category) && t('category'),
    list.some((p) => !p.price && !p.mrp) && t('sellingPrice'), list.some((p) => !p.sizes.length) && t('size'),
    rows.some((r) => !r.sku) && t('sku'),
  ].filter(Boolean) as string[];

  return (
    <div className="card chart-grid">
      <h3>🧾 {t('multiAdd')}</h3>
      <p className="small muted">{t('multiAddHelp')}</p>
      <textarea rows={4} value={text} onChange={(e) => keepText(e.target.value)}
        placeholder={'open top price 215 size m-10, l-20, xl-5, xxl-2\njeen pant price 325 cost 240 size 28-1, 30-2, 36-7, 40-1'} />
      <div className="row gap wrap">
        <button className="btn primary" disabled={!text.trim() || !!busy} onClick={read}>↓ {t('multiRead')}</button>
        <button className="btn" disabled={!text.trim() || !!busy} onClick={() => void aiRead([])}>✨ {t('multiAiRead')}</button>
        <button className="btn" disabled={!!busy} onClick={() => setCam(true)}>📸 {t('camera')}</button>
        <button className="btn" disabled={!!busy} onClick={() => file.current?.click()}>🖼 {t('multiPhoto')}</button>
        <input ref={file} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => { const fs = [...(e.target.files ?? [])]; if (fs.length) void aiRead(fs); e.target.value = ''; }} />
        {list.length > 0 && <button className="btn ghost mini" onClick={() => { setList([]); setMsg(''); }}>{t('clearAll')}</button>}
      </div>
      {(busy || msg) && <p className="small muted">{busy ? `${busy}…` : msg}</p>}
      {cam && <CameraSnap onDone={(fs) => { setCam(false); if (fs.length) void aiRead(fs); }} onClose={() => setCam(false)} />}

      {list.length > 0 && <>
        <div className="row gap wrap small">
          <label className="inline">{t('multiSkuFrom')}
            <input className="tiny" inputMode="numeric" style={{ width: 80 }} value={from} onChange={(e) => setFrom(e.target.value.replace(/\D/g, ''))} /></label>
          <button className="btn mini" onClick={() => setList(fillSkus(list, Number(from), used))}>🔢 {t('multiFillSku')}</button>
          <span className="muted">{t('multiSkuHelp')}</span>
        </div>
        <datalist id="ma-brands">{brands.map((b) => <option key={b} value={b} />)}</datalist>
        <div className="scroll-x">
          <table className="list compact cg-table">
            <thead><tr><th>{t('brand')}</th><th>{t('productName')}</th><th>{t('category')}</th><th className="num">{t('mrp')}</th><th className="num">{t('sellingPrice')}</th>
              {isOwner && <th className="num">{t('cost')}</th>}<th>{t('sku')} · {t('size')} · {t('pieces')}</th><th /></tr></thead>
            <tbody>{list.map((p, i) => (
              <tr key={i}>
                <td><input style={{ width: 90 }} list="ma-brands" value={p.brand} onChange={(e) => edit(i, { brand: e.target.value })} /></td>
                <td><input style={{ width: 130 }} value={p.name} onChange={(e) => edit(i, { name: e.target.value })} /></td>
                <td><select className={p.category ? '' : 'bad'} value={p.category} onChange={(e) => (e.target.value === '+' ? onAddCategory?.() : edit(i, { category: e.target.value }))} style={{ width: 'auto' }}>
                  <option value="">—</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}
                  {onAddCategory && <option value="+">{t('addCategoryBtn')}</option>}</select></td>
                <td className="num"><input className="tiny" inputMode="decimal" value={p.mrp} placeholder={p.price || '—'} onChange={(e) => edit(i, { mrp: e.target.value })} /></td>
                <td className="num"><input className={`tiny ${p.price || p.mrp ? '' : 'bad'}`} inputMode="decimal" value={p.price} placeholder={p.mrp || '—'} onChange={(e) => edit(i, { price: e.target.value })} /></td>
                {isOwner && <td className="num"><input className="tiny" inputMode="decimal" value={p.cost} onChange={(e) => edit(i, { cost: e.target.value })} /></td>}
                <td><div className="row gap wrap">{p.sizes.map((s, j) => (
                  <span key={j} className="nowrap">
                    <input className={`tiny mono ${s.sku ? '' : 'bad'}`} style={{ width: 64 }} value={s.sku} placeholder={t('sku')} onChange={(e) => editSize(i, j, { sku: e.target.value.trim() })} />
                    {' '}<b>{s.size}</b> <input className="tiny" style={{ width: 44 }} inputMode="numeric" value={s.qty} onChange={(e) => editSize(i, j, { qty: e.target.value.replace(/\D/g, '') })} />
                    <button className="btn ghost mini" title="✕" onClick={() => edit(i, { sizes: p.sizes.filter((_, k) => k !== j) })}>✕</button>
                  </span>))}</div></td>
                <td><button className="btn ghost mini" onClick={() => setList(list.filter((_, k) => k !== i))}>🗑</button></td>
              </tr>))}</tbody>
          </table>
        </div>
        <div className="row gap wrap">
          <button className="btn primary" disabled={missing.length > 0 || !rows.length} onClick={() => onCheck(rows)}>
            ✓ {t('checkRows')} ({list.length} {t('products').toLowerCase()} · {rows.length} {t('rows')} · {pcs} {t('pieces')})</button>
          {missing.length > 0 && <span className="small warn-text">⚠ {missing.join(', ')}</span>}
        </div>
      </>}
    </div>
  );
}
