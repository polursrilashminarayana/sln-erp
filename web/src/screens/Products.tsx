import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fetchAll } from '../lib/fetchAll';
import { useSession } from '../lib/session';
import { categoryOptions, loadMasters, SKU_RE, type CatalogueRow, type Masters } from '../lib/catalogue';
import { rs } from '../lib/gst';
import { offLabel, priceChange } from '../lib/pricing';
import ProductForm from './ProductForm';
import { matchesItem, sizeOptions, colourOptions } from '../lib/itemSearch';

export default function Products() {
  const { t, isOwner } = useSession();
  const [rows, setRows] = useState<CatalogueRow[]>([]);
  const [masters, setMasters] = useState<Masters | null>(null);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [size, setSize] = useState('');
  const [colour, setColour] = useState('');
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [loading, setLoading] = useState(true);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [delMsg, setDelMsg] = useState('');
  const [limit, setLimit] = useState('');
  const [skuEdit, setSkuEdit] = useState<{ id: string; old: string; val: string } | null>(null);
  // ---- owner: change MRP / selling price / cost any time ----
  const [costs, setCosts] = useState<Map<string, number>>(new Map());
  const [cell, setCell] = useState<{ id: string; k: 'mrp' | 'price' | 'cost'; val: string } | null>(null);
  const [bulk, setBulk] = useState<{ mrp: string; price: string; cost: string } | null>(null);
  const [priceMsg, setPriceMsg] = useState('');
  const curOf = (r: CatalogueRow) => ({ mrp: r.mrp_paise, price: r.price_paise, cost: costs.get(r.variant_id) ?? null });
  /** New values for one item from what was typed (null = keep). */
  function plan(r: CatalogueRow, inp: { mrp: string; price: string; cost: string }) {
    const c = curOf(r);
    const mrp = priceChange(c.mrp, inp.mrp);
    const price = priceChange(c.price, inp.price, typeof mrp === 'number' ? mrp : c.mrp);
    const cost = priceChange(c.cost ?? 0, inp.cost);
    if (mrp === 'bad' || price === 'bad' || cost === 'bad') return { bad: t('priceBadInput') };
    const nm = mrp ?? c.mrp, np = price ?? c.price;
    if (np > nm) return { bad: `${r.sku}: ${t('priceOverMrp')}` };
    return { variant_id: r.variant_id, mrp: mrp ?? null, price: price ?? null, cost: cost ?? null };
  }
  async function savePrices(items: CatalogueRow[], inp: { mrp: string; price: string; cost: string }) {
    const list = items.map((r) => plan(r, inp));
    const bad = list.find((x) => 'bad' in x);
    if (bad && 'bad' in bad) { setPriceMsg(`⚠ ${bad.bad}`); return false; }
    const todo = list.filter((x) => !('bad' in x) && (x.mrp != null || x.price != null || x.cost != null));
    if (!todo.length) return true;
    if (todo.length > 1 && !window.confirm(`${t('priceChangeAsk')} ${todo.length} ${t('items')}?`)) return false;
    const { data, error } = await supabase.rpc('set_item_prices', { p_items: todo });
    if (error) { setPriceMsg(`⚠ ${error.message}`); return false; }
    setPriceMsg(`✓ ${t('pricesChanged')}: ${data as number} ${t('items')}`);
    void load();
    return true;
  }
  async function saveCell() {
    if (!cell) return;
    const r = rows.find((x) => x.variant_id === cell.id);
    if (!r) { setCell(null); return; }
    const raw = cell.val.trim();
    const cur = cell.k === 'cost' ? costs.get(r.variant_id) : cell.k === 'mrp' ? r.mrp_paise : r.price_paise;
    if (!raw || (/^\d+(\.\d+)?$/.test(raw) && Math.round(Number(raw)) * 100 === cur)) { setCell(null); return; }
    if (await savePrices([r], { mrp: '', price: '', cost: '', [cell.k]: raw })) setCell(null);
  }
  const editBox = (r: CatalogueRow, k: 'mrp' | 'price' | 'cost', shown: React.ReactNode) => (cell?.id === r.variant_id && cell.k === k
    ? <input className="tiny" autoFocus inputMode="decimal" value={cell.val} style={{ width: 80 }} onClick={(e) => e.stopPropagation()}
        onChange={(e) => setCell({ ...cell, val: e.target.value })}
        onKeyDown={(e) => { if (e.key === 'Enter') void saveCell(); if (e.key === 'Escape') setCell(null); }} onBlur={() => void saveCell()} />
    : <span className={isOwner ? 'editable' : ''} title={isOwner ? t('tapToEditPrice') : undefined}
        onClick={(e) => { if (!isOwner) return; e.stopPropagation(); const cur = k === 'cost' ? costs.get(r.variant_id) : k === 'mrp' ? r.mrp_paise : r.price_paise; setCell({ id: r.variant_id, k, val: cur != null ? String(cur / 100) : '' }); }}>
        {shown}{isOwner && <span className="muted small"> ✏</span>}</span>);
  async function saveSku() {
    if (!skuEdit) return;
    const v = skuEdit.val.trim().toUpperCase();
    if (v === skuEdit.old.toUpperCase()) { setSkuEdit(null); return; }
    if (!SKU_RE.test(v)) { setDelMsg(`SKU "${v}": ${t('skuBadChars')}`); return; }
    const other = rows.find((r) => r.variant_id !== skuEdit.id && (r.sku.toUpperCase() === v || r.barcode.toUpperCase() === v));
    if (other) { setDelMsg(`SKU ${v} ${t('skuTakenBy')} ${[other.brand, other.product_name, other.size, other.colour].filter(Boolean).join(' ')}`); return; }
    const { error } = await supabase.from('product_variant').update({ sku: v }).eq('id', skuEdit.id);
    if (error) { setDelMsg(error.message.includes('duplicate') ? `SKU ${v} ${t('skuTakenBy')} …` : error.message); return; }
    setRows((rs) => rs.map((r) => (r.variant_id === skuEdit.id ? { ...r, sku: v, barcode: r.barcode === skuEdit.old ? v : r.barcode } : r)));
    setDelMsg(`${t('skuChanged')}: ${skuEdit.old} → ${v}`); setSkuEdit(null);
  }
  useEffect(() => { void supabase.from('setting').select('value').eq('key', 'stock_limit').maybeSingle()
    .then(({ data }) => setLimit(String((data?.value as { min?: number } | undefined)?.min ?? 5))); }, []);
  async function saveLimit(only?: string[]) {
    const n = parseInt(limit, 10);
    if (Number.isNaN(n) || n < 0) return;
    const { data, error } = await supabase.rpc('set_stock_limit', { p_min: n, p_variants: only ?? null });
    setDelMsg(error ? error.message : `${t('stockLimitSaved')}: ${n} → ${data as number} ${t('items')}`);
    if (!error) void load();
  }

  async function deleteItems() {
    const ids = [...picked];
    const skus = rows.filter((r) => picked.has(r.variant_id)).map((r) => r.sku);
    if (!ids.length || !window.confirm(`${t('deleteItemsAsk')} (${ids.length}): ${skus.slice(0, 30).join(', ')}${skus.length > 30 ? ' …' : ''}`)) return;
    const { data, error } = await supabase.rpc('delete_items', { p_variants: ids });
    if (error) { setDelMsg(error.message); return; }
    const d = data as { removed: number; hidden: number };
    setDelMsg(`${t('deleted')}: ${d.removed + d.hidden} ${t('items')} — ${t('skuFreeAgain')}: ${skus.join(', ')}`);
    setPicked(new Set()); void load();
  }

  async function load() {
    setLoading(true);
    const [m, c] = await Promise.all([
      loadMasters(),
      fetchAll((a, b) => supabase.from('catalogue').select('*').order('product_name').order('sku').order('variant_id').range(a, b)),
    ]);
    setMasters(m); setRows((c.data as CatalogueRow[]) ?? []); setLoading(false);
    if (isOwner) {
      const { data } = await fetchAll<{ variant_id: string; cost_paise: number }>((a, b) => supabase.from('variant_cost').select('variant_id,cost_paise').order('variant_id').range(a, b));
      setCosts(new Map(data.map((x) => [x.variant_id, Number(x.cost_paise)])));
    }
  }
  useEffect(() => { void load(); }, []);

  const live = useMemo(() => rows.filter((r) => !(!r.is_active && (r.sku.includes('-DEL-') || r.sku.startsWith('QK-'))) && (!cat || r.category_id === cat)), [rows, cat]);
  const sizes = useMemo(() => sizeOptions(live), [live]);
  const colours = useMemo(() => colourOptions(live), [live]);
  const shown = useMemo(() => live.filter((r) =>
    (!size || r.size === size) && (!colour || r.colour === colour) && matchesItem(r, q)), [live, q, size, colour]);

  if (editing && masters) {
    return <ProductForm masters={masters} productId={editing === 'new' ? null : editing}
      onDone={(changed) => { setEditing(null); if (changed) void load(); else void loadMasters().then(setMasters); }} />;
  }

  const productsCount = new Set(shown.map((r) => r.product_id)).size;
  const pieces = shown.reduce((a, r) => a + r.stock_qty, 0);

  return (
    <section>
      <div className="row between wrap">
        <h1>{t('products')}</h1>
        {isOwner && <button className="btn primary" onClick={() => setEditing('new')}>+ {t('addProduct')}</button>}
      </div>
      <div className="row wrap filters">
        <input className="grow" placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        <select value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">{t('allCategories')}</option>
          {masters && categoryOptions(masters.categories).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <select value={size} onChange={(e) => setSize(e.target.value)} style={{ width: 'auto' }}>
          <option value="">{t('allSizes')}</option>{sizes.map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
        <select value={colour} onChange={(e) => setColour(e.target.value)} style={{ width: 'auto' }}>
          <option value="">{t('allColoursF')}</option>{colours.map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
        {(q || cat || size || colour) && <button className="link small" onClick={() => { setQ(''); setCat(''); setSize(''); setColour(''); }}>{t('clear')}</button>}
      </div>
      {isOwner && <div className="row gap wrap small">
        <label className="inline">⚠ {t('stockLimitAll')}
          <input className="tiny" inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value.replace(/\D/g, ''))} style={{ width: 60 }} /></label>
        <button className="btn mini" onClick={() => void saveLimit()}>{t('applyAllItems')}</button>
        {picked.size > 0 && <button className="btn ghost mini" onClick={() => void saveLimit([...picked])}>{t('applySelected')} ({picked.size})</button>}
      </div>}
      {isOwner && picked.size > 0 && <div className="card price-bulk">
        {!bulk ? <button className="btn" onClick={() => { setBulk({ mrp: '', price: '', cost: '' }); setPriceMsg(''); }}>💰 {t('changePrices')} ({picked.size})</button> : <>
          <div className="row between"><b>💰 {t('changePrices')} — {picked.size} {t('items')}</b><button className="btn ghost mini" onClick={() => setBulk(null)}>✕</button></div>
          <p className="small muted">{t('priceChangeHelp')}</p>
          <div className="row gap wrap">
            <label className="small">{t('mrp')}<input className="tiny" style={{ width: 110 }} value={bulk.mrp} placeholder="300 / +20 / +10%" onChange={(e) => setBulk({ ...bulk, mrp: e.target.value })} /></label>
            <label className="small">{t('sellingPrice')}<input className="tiny" style={{ width: 110 }} value={bulk.price} placeholder="250 / 20% off" onChange={(e) => setBulk({ ...bulk, price: e.target.value })} /></label>
            <label className="small">{t('cost')} <span className="tag-owner">{t('ownerOnly')}</span><input className="tiny" style={{ width: 110 }} value={bulk.cost} placeholder="130 / +5" onChange={(e) => setBulk({ ...bulk, cost: e.target.value })} /></label>
            <button className="btn primary" disabled={!bulk.mrp.trim() && !bulk.price.trim() && !bulk.cost.trim()}
              onClick={() => void savePrices(rows.filter((r) => picked.has(r.variant_id)), bulk).then((ok) => ok && setBulk(null))}>✓ {t('applyPrices')}</button>
          </div>
          {(() => { const ex = rows.find((r) => picked.has(r.variant_id)); if (!ex || (!bulk.mrp.trim() && !bulk.price.trim() && !bulk.cost.trim())) return null;
            const x = plan(ex, bulk); if ('bad' in x) return <p className="small warn-text">⚠ {x.bad}</p>;
            const c = curOf(ex); const f = (o: number | null, n: number | null) => (n == null ? (o == null ? '—' : rs(o)) : `${o == null ? '—' : rs(o)} → ${rs(n)}`);
            return <p className="small">{t('example')}: <b className="mono">{ex.sku}</b> · {t('mrp')} {f(c.mrp, x.mrp)} · {t('sellingPrice')} {f(c.price, x.price)} · {t('cost')} {f(c.cost, x.cost)}</p>; })()}
        </>}
      </div>}
      {isOwner && priceMsg && <p className="small">{priceMsg}</p>}
      {isOwner && (picked.size > 0 || delMsg) && <div className="row gap wrap">
        {picked.size > 0 && <><button className="btn danger" onClick={() => void deleteItems()}>🗑 {t('deleteSelected')} ({picked.size})</button>
          <button className="btn ghost mini" onClick={() => setPicked(new Set())}>✕</button></>}
        {delMsg && <span className="small">{delMsg}</span>}
      </div>}
      <p className="muted small">{productsCount} {t('products').toLowerCase()} · {shown.length} {t('items')} · {pieces} {t('pieces')}</p>
      <div className="card flush">
        {loading ? <p className="muted pad">{t('loading')}</p> : (
          <table className="list">
            <thead><tr>
              {isOwner && <th><input type="checkbox" style={{ width: 'auto' }} title={t('selectAll')}
                checked={shown.length > 0 && shown.slice(0, 500).every((r) => picked.has(r.variant_id))}
                onChange={(e) => setPicked(e.target.checked ? new Set(shown.slice(0, 500).map((r) => r.variant_id)) : new Set())} /></th>}
              <th>{t('sku')}</th><th>{t('brand')} / {t('productName')}</th><th>{t('size')}</th><th>{t('colour')}</th>
              <th className="num">{t('mrp')}</th><th className="num">{t('sellingPrice')}</th>{isOwner && <th className="num">{t('cost')}</th>}<th className="num">{t('stock')}</th>
            </tr></thead>
            <tbody>
              {shown.slice(0, 500).map((r) => {
                const low = r.stock_qty <= 0 ? 'out' : r.stock_qty <= r.reorder_level ? 'low' : '';
                return (
                  <tr key={r.variant_id} className={isOwner ? 'click' : ''} onClick={() => isOwner && setEditing(r.product_id)}>
                    {isOwner && <td onClick={(e) => e.stopPropagation()}><input type="checkbox" style={{ width: 'auto' }} checked={picked.has(r.variant_id)}
                      onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(r.variant_id); else n.delete(r.variant_id); return n; })} /></td>}
                    <td className="mono" onClick={(e) => { if (isOwner) { e.stopPropagation(); setSkuEdit({ id: r.variant_id, old: r.sku, val: r.sku }); } }}>
                      {skuEdit?.id === r.variant_id
                        ? <input className="tiny mono" autoFocus value={skuEdit.val} style={{ width: 90 }}
                            onChange={(e) => setSkuEdit({ ...skuEdit, val: e.target.value })}
                            onKeyDown={(e) => { if (e.key === 'Enter') void saveSku(); if (e.key === 'Escape') setSkuEdit(null); }}
                            onBlur={() => void saveSku()} />
                        : <b title={isOwner ? t('tapToEditSku') : undefined}>{r.sku}{isOwner && <span className="muted small"> ✏</span>}</b>}
                    </td>
                    <td><span className="muted small">{r.brand}</span> {r.product_name}<div className="muted small">{r.category}</div></td>
                    <td>{r.size}</td>
                    <td>{r.colour_hex && <span className="swatch" style={{ background: r.colour_hex }} />}{r.colour ?? '—'}</td>
                    <td className="num muted">{editBox(r, 'mrp', rs(r.mrp_paise))}</td>
                    <td className="num">{editBox(r, 'price', <b>{rs(r.price_paise)}</b>)}{offLabel(r.mrp_paise, r.price_paise) && <div><span className="off">{offLabel(r.mrp_paise, r.price_paise)}</span></div>}</td>
                    {isOwner && <td className="num">{editBox(r, 'cost', costs.has(r.variant_id) ? rs(costs.get(r.variant_id)!) : '—')}
                      {costs.has(r.variant_id) && r.price_paise > 0 && <div className="small muted">{Math.round((1 - costs.get(r.variant_id)! / r.price_paise) * 100)}%</div>}</td>}
                    <td className="num">
                      <span className={`stock ${low}`} title={low === 'out' ? t('outOfStock') : low === 'low' ? t('lowStock') : ''}>{r.stock_qty}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {shown.length > 500 && <p className="muted small pad">Showing first 500. Type in the search box to find more.</p>}
      </div>
    </section>
  );
}
