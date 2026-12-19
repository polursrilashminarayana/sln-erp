import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fetchAll } from '../lib/fetchAll';
import { useSession } from '../lib/session';
import { categoryOptions, loadMasters, SKU_RE, type CatalogueRow, type Masters } from '../lib/catalogue';
import { rs } from '../lib/gst';
import { offLabel } from '../lib/pricing';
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
  }
  useEffect(() => { void load(); }, []);

  const live = useMemo(() => rows.filter((r) => !(!r.is_active && r.sku.includes('-DEL-')) && (!cat || r.category_id === cat)), [rows, cat]);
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
              <th className="num">{t('mrp')}</th><th className="num">{t('sellingPrice')}</th><th className="num">{t('stock')}</th>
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
                    <td className="num muted">{rs(r.mrp_paise)}</td>
                    <td className="num"><b>{rs(r.price_paise)}</b>{offLabel(r.mrp_paise, r.price_paise) && <div><span className="off">{offLabel(r.mrp_paise, r.price_paise)}</span></div>}</td>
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
