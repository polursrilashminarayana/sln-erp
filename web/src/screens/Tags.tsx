import { useEffect, useMemo, useState } from 'react';
import JsBarcode from 'jsbarcode';
import { supabase } from '../lib/supabase';
import { fetchAll } from '../lib/fetchAll';
import { useSession } from '../lib/session';
import type { CatalogueRow } from '../lib/catalogue';
import { rs } from '../lib/gst';
import { offLabel } from '../lib/pricing';
import { layoutSheets, LAYOUTS, type SheetLayout } from '../lib/sheets';

const barcodeCache = new Map<string, string>();
function barcodeSvg(value: string, small: boolean): string {
  const k = `${value}|${small}`;
  const hit = barcodeCache.get(k);
  if (hit) return hit;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  try {
    // margin = blank "quiet zone" either side, which scanners need
    JsBarcode(svg, value, { format: 'CODE128', displayValue: false, margin: 10, marginTop: 0, marginBottom: 0, height: small ? 30 : 44, width: 2 });
  } catch { return ''; }
  const w = svg.getAttribute('width'), h = svg.getAttribute('height');
  svg.setAttribute('viewBox', `0 0 ${parseFloat(w ?? '100')} ${parseFloat(h ?? '40')}`);
  svg.removeAttribute('width'); svg.removeAttribute('height');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  const out = svg.outerHTML;
  barcodeCache.set(k, out);
  return out;
}

function Tag({ r, l }: { r: CatalogueRow; l: SheetLayout }) {
  const small = l.h < 25;
  const svg = useMemo(() => barcodeSvg(r.barcode, small), [r.barcode, small]);
  return (
    <div className={`tag ${small ? 'tag-sm' : ''}`}>
      {!small && <div className="tag-shop">SRI LASHMI NARAYANA</div>}
      <div className="tag-name">{r.brand ? `${r.brand} · ` : ''}{r.product_name}</div>
      <div className="tag-size">{[r.size, r.colour].filter(Boolean).join(' · ')}</div>
      <div className="tag-bar" dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="tag-foot">
        <span className="tag-sku">{r.sku}</span>
        <span className="tag-price">
          {offLabel(r.mrp_paise, r.price_paise) && <span className="tag-off">{offLabel(r.mrp_paise, r.price_paise)}</span>}
          {r.mrp_paise > r.price_paise && <s>{rs(r.mrp_paise)}</s>} <b>{rs(r.price_paise)}</b>
        </span>
      </div>
    </div>
  );
}

export default function Tags() {
  const { t } = useSession();
  const [rows, setRows] = useState<CatalogueRow[]>([]);
  const [q, setQ] = useState('');
  const [copies, setCopies] = useState<Record<string, number>>(() => {
    // copies handed over from a purchase entry ("Print tags for these")
    try { const s = localStorage.getItem('sln.tagCopies'); if (s) { localStorage.removeItem('sln.tagCopies'); return JSON.parse(s); } } catch { /* ignore */ }
    return {};
  });
  const [layoutId, setLayoutId] = useState(() => { try { return localStorage.getItem('sln.tagLayout') ?? LAYOUTS[0].id; } catch { return LAYOUTS[0].id; } });
  const [startAt, setStartAt] = useState(1);

  useEffect(() => {
    fetchAll((a, b) => supabase.from('catalogue').select('*').eq('is_active', true).order('product_name').order('sku').order('variant_id').range(a, b))
      .then(({ data }) => setRows((data as CatalogueRow[]) ?? []));
  }, []);
  useEffect(() => { try { localStorage.setItem('sln.tagLayout', layoutId); } catch { /* ignore */ } }, [layoutId]);

  const layout = LAYOUTS.find((l) => l.id === layoutId) ?? LAYOUTS[0];
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter((r) => !s || r.sku.toLowerCase().startsWith(s) || r.product_name.toLowerCase().includes(s) || (r.brand ?? '').toLowerCase().includes(s)).slice(0, 300);
  }, [rows, q]);
  const items = useMemo(() => rows.flatMap((r) => Array(copies[r.variant_id] ?? 0).fill(r) as CatalogueRow[]), [rows, copies]);
  const sheets = useMemo(() => layoutSheets(items, layout, startAt), [items, layout, startAt]);
  const selectedCount = Object.values(copies).filter((n) => n > 0).length;

  const setN = (id: string, n: number) => setCopies((c) => ({ ...c, [id]: Math.max(0, Math.min(999, n || 0)) }));

  return (
    <section className="tags-screen">
      <div className="no-print">
        <h1>{t('priceTags')}</h1>
        <p className="muted small">{t('tagsHelp')}</p>
        <div className="card">
          <div className="row wrap">
            <label>{t('sheetLayout')}
              <select value={layoutId} onChange={(e) => setLayoutId(e.target.value)}>
                {LAYOUTS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </label>
            <label>{t('startAt')}<input className="tiny" type="number" min={1} max={layout.cols * layout.rows} value={startAt}
              onChange={(e) => setStartAt(Math.max(1, parseInt(e.target.value, 10) || 1))} /></label>
            <div className="grow" />
            <div className="small">{selectedCount} {t('selected')} · {items.length} {t('totalStickers')} · {sheets.length} {t('sheets')}</div>
            <button className="btn primary" disabled={items.length === 0} onClick={() => window.print()}>🖨 {t('print')}</button>
          </div>
        </div>
        <div className="card">
          <div className="row wrap">
            <input className="grow" placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} />
            <button className="btn" onClick={() => setCopies((c) => ({ ...c, ...Object.fromEntries(shown.map((r) => [r.variant_id, Math.max(0, r.stock_qty)])) }))}>{t('useStock')}</button>
            <button className="btn ghost" onClick={() => setCopies({})}>{t('clear')}</button>
          </div>
          <table className="list">
            <thead><tr><th>{t('sku')}</th><th>{t('productName')}</th><th>{t('size')}</th><th>{t('colour')}</th><th className="num">{t('sellingPrice')}</th><th className="num">{t('stock')}</th><th>{t('copies')}</th></tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.variant_id} className={(copies[r.variant_id] ?? 0) > 0 ? 'picked' : ''}>
                  <td className="mono"><b>{r.sku}</b></td>
                  <td><span className="muted small">{r.brand}</span> {r.product_name}</td>
                  <td>{r.size}</td><td>{r.colour ?? '—'}</td>
                  <td className="num">{rs(r.price_paise)}</td><td className="num">{r.stock_qty}</td>
                  <td className="nowrap">
                    <button className="btn mini" onClick={() => setN(r.variant_id, (copies[r.variant_id] ?? 0) - 1)}>−</button>
                    <input className="tiny" inputMode="numeric" value={copies[r.variant_id] ?? 0} onChange={(e) => setN(r.variant_id, parseInt(e.target.value, 10))} />
                    <button className="btn mini" onClick={() => setN(r.variant_id, (copies[r.variant_id] ?? 0) + 1)}>+</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="print-area">
        {sheets.map((sheet, si) => (
          <div className="sheet" key={si}>
            {sheet.map((p, i) => p.item && (
              <div key={i} className="sticker" style={{ left: `${p.x}mm`, top: `${p.y}mm`, width: `${layout.w}mm`, height: `${layout.h}mm` }}>
                <Tag r={p.item} l={layout} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
