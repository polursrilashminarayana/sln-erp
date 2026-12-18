import { useMemo, useState } from 'react';
import type { CatalogueRow } from '../lib/catalogue';
import { useSession } from '../lib/session';
import { rs } from '../lib/gst';

/** Scan or type SKU / name; Enter on an exact SKU or barcode adds it straight away. */
export default function ItemPicker({ rows, onPick, placeholder }: { rows: CatalogueRow[]; onPick: (r: CatalogueRow) => void; placeholder?: string }) {
  const { t } = useSession();
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');
  const bySku = useMemo(() => {
    const m = new Map<string, CatalogueRow>();
    for (const r of rows) { m.set(r.sku.toUpperCase(), r); m.set(r.barcode.toUpperCase(), r); }
    return m;
  }, [rows]);
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (s.length < 2) return [];
    return rows.filter((r) => r.sku.toLowerCase().startsWith(s) || r.product_name.toLowerCase().includes(s) || (r.brand ?? '').toLowerCase().includes(s)).slice(0, 8);
  }, [q, rows]);
  const pick = (r: CatalogueRow) => { onPick(r); setQ(''); setMsg(''); };
  return (
    <div className="picker">
      <input className="scan" value={q} placeholder={placeholder ?? t('scanHere')} onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          const hit = bySku.get(q.trim().toUpperCase());
          if (hit) pick(hit); else if (hits.length === 1) pick(hits[0]); else if (!hits.length && q.trim()) setMsg(`${t('notFound')}: ${q}`);
        }} />
      {hits.length > 0 && (
        <div className="suggest">
          {hits.map((r) => (
            <button key={r.variant_id} type="button" onClick={() => pick(r)}>
              <b className="mono">{r.sku}</b> {r.brand} {r.product_name} · {r.size} {r.colour} · {rs(r.price_paise)}
              <span className="stock">{r.stock_qty}</span>
            </button>
          ))}
        </div>
      )}
      {msg && <p className="bad-text small">{msg}</p>}
    </div>
  );
}
