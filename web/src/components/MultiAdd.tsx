import { useEffect, useState } from 'react';
import { useSession } from '../lib/session';
import { supabase } from '../lib/supabase';
import { fetchAll } from '../lib/fetchAll';
import { fillSkus, guessCategory, multiRows, nextSkuNumber, parseMulti, type MaProduct } from '../lib/multiAdd';
import type { QRow } from '../lib/quickEntry';

const KEEP = 'sln.multiText';

/** Many products at once, each with its own price and sizes + pieces: "open top price 215 size m-10 l-20 …". */
export default function MultiAdd({ categories, sizes, onCheck, onAddCategory }: { categories: string[]; sizes: string[]; onCheck: (rows: QRow[]) => void; onAddCategory?: () => void }) {
  const { t, isOwner } = useSession();
  const [text, setText] = useState(() => localStorage.getItem(KEEP) ?? '');
  const [list, setList] = useState<MaProduct[]>([]);
  const [used, setUsed] = useState<Set<string>>(new Set());
  const [from, setFrom] = useState('');

  useEffect(() => {
    void fetchAll<{ sku: string }>((a, b) => supabase.from('catalogue').select('sku').order('variant_id').range(a, b) as never)
      .then((r) => { const s = new Set(r.data.map((x) => String(x.sku).toUpperCase())); setUsed(s); setFrom(String(nextSkuNumber(s))); });
  }, []);

  const keepText = (v: string) => { setText(v); try { localStorage.setItem(KEEP, v); } catch { /* */ } };
  const read = () => setList(parseMulti(text, sizes).map((p) => ({ ...p, category: guessCategory(p.name, categories) })));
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
        <button className="btn primary" disabled={!text.trim()} onClick={read}>↓ {t('multiRead')}</button>
        {list.length > 0 && <button className="btn ghost mini" onClick={() => setList([])}>{t('clearAll')}</button>}
      </div>

      {list.length > 0 && <>
        <div className="row gap wrap small">
          <label className="inline">{t('multiSkuFrom')}
            <input className="tiny" inputMode="numeric" style={{ width: 80 }} value={from} onChange={(e) => setFrom(e.target.value.replace(/\D/g, ''))} /></label>
          <button className="btn mini" onClick={() => setList(fillSkus(list, Number(from), used))}>🔢 {t('multiFillSku')}</button>
          <span className="muted">{t('multiSkuHelp')}</span>
        </div>
        <div className="scroll-x">
          <table className="list compact cg-table">
            <thead><tr><th>{t('brand')}</th><th>{t('productName')}</th><th>{t('category')}</th><th className="num">{t('mrp')}</th><th className="num">{t('sellingPrice')}</th>
              {isOwner && <th className="num">{t('cost')}</th>}<th>{t('size')} · {t('pieces')} · {t('sku')}</th><th /></tr></thead>
            <tbody>{list.map((p, i) => (
              <tr key={i}>
                <td><input style={{ width: 90 }} value={p.brand} onChange={(e) => edit(i, { brand: e.target.value })} /></td>
                <td><input style={{ width: 130 }} value={p.name} onChange={(e) => edit(i, { name: e.target.value })} /></td>
                <td><select className={p.category ? '' : 'bad'} value={p.category} onChange={(e) => (e.target.value === '+' ? onAddCategory?.() : edit(i, { category: e.target.value }))} style={{ width: 'auto' }}>
                  <option value="">—</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}
                  {onAddCategory && <option value="+">{t('addCategoryBtn')}</option>}</select></td>
                <td className="num"><input className="tiny" inputMode="decimal" value={p.mrp} placeholder={p.price || '—'} onChange={(e) => edit(i, { mrp: e.target.value })} /></td>
                <td className="num"><input className={`tiny ${p.price || p.mrp ? '' : 'bad'}`} inputMode="decimal" value={p.price} placeholder={p.mrp || '—'} onChange={(e) => edit(i, { price: e.target.value })} /></td>
                {isOwner && <td className="num"><input className="tiny" inputMode="decimal" value={p.cost} onChange={(e) => edit(i, { cost: e.target.value })} /></td>}
                <td><div className="row gap wrap">{p.sizes.map((s, j) => (
                  <span key={j} className="nowrap">
                    <b>{s.size}</b> <input className="tiny" style={{ width: 44 }} inputMode="numeric" value={s.qty} onChange={(e) => editSize(i, j, { qty: e.target.value.replace(/\D/g, '') })} />
                    <input className={`tiny mono ${s.sku ? '' : 'bad'}`} style={{ width: 64 }} value={s.sku} placeholder={t('sku')} onChange={(e) => editSize(i, j, { sku: e.target.value.trim() })} />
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
