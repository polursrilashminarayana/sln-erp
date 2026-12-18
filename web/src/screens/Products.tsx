import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fetchAll } from '../lib/fetchAll';
import { useSession } from '../lib/session';
import { categoryOptions, loadMasters, type CatalogueRow, type Masters } from '../lib/catalogue';
import { rs } from '../lib/gst';
import { offLabel } from '../lib/pricing';
import ProductForm from './ProductForm';

export default function Products() {
  const { t, isOwner } = useSession();
  const [rows, setRows] = useState<CatalogueRow[]>([]);
  const [masters, setMasters] = useState<Masters | null>(null);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    const [m, c] = await Promise.all([
      loadMasters(),
      fetchAll((a, b) => supabase.from('catalogue').select('*').order('product_name').order('sku').order('variant_id').range(a, b)),
    ]);
    setMasters(m); setRows((c.data as CatalogueRow[]) ?? []); setLoading(false);
  }
  useEffect(() => { void load(); }, []);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter((r) =>
      (!cat || r.category_id === cat) &&
      (!s || r.sku.toLowerCase() === s || r.sku.toLowerCase().startsWith(s) ||
        r.product_name.toLowerCase().includes(s) || (r.brand ?? '').toLowerCase().includes(s) ||
        (r.colour ?? '').toLowerCase().includes(s)));
  }, [rows, q, cat]);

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
      </div>
      <p className="muted small">{productsCount} {t('products').toLowerCase()} · {shown.length} {t('items')} · {pieces} {t('pieces')}</p>
      <div className="card flush">
        {loading ? <p className="muted pad">{t('loading')}</p> : (
          <table className="list">
            <thead><tr>
              <th>{t('sku')}</th><th>{t('brand')} / {t('productName')}</th><th>{t('size')}</th><th>{t('colour')}</th>
              <th className="num">{t('mrp')}</th><th className="num">{t('sellingPrice')}</th><th className="num">{t('stock')}</th>
            </tr></thead>
            <tbody>
              {shown.slice(0, 500).map((r) => {
                const low = r.stock_qty <= 0 ? 'out' : r.stock_qty <= r.reorder_level ? 'low' : '';
                return (
                  <tr key={r.variant_id} className={isOwner ? 'click' : ''} onClick={() => isOwner && setEditing(r.product_id)}>
                    <td className="mono"><b>{r.sku}</b></td>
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
