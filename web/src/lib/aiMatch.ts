// Matching what the AI read (a supplier bill line, spoken words) to the shop's own items, without the AI.
import type { CatalogueRow } from './catalogue';

const SIZE_WORDS = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', '2XL', '3XL', '4XL', '5XL', 'FREE', 'FS'];
export const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9\u0B80-\u0BFF]+/g, ' ').trim();
const tokens = (s: string) => norm(s).split(' ').filter((w) => w.length > 1 || /\d/.test(w));

export interface Want { text: string; size?: string | null; colour?: string | null; sku?: string | null }

/** 0–100: how well a catalogue item fits what was read. */
export function score(w: Want, r: CatalogueRow): number {
  if (w.sku && norm(w.sku) && (norm(w.sku) === norm(r.sku) || norm(w.sku) === norm(r.barcode))) return 100;
  const hay = new Set(tokens([r.brand, r.product_name, r.category, r.colour].filter(Boolean).join(' ')));
  const want = tokens(w.text).filter((x) => !SIZE_WORDS.includes(x.toUpperCase()));
  if (!want.length) return 0;
  let hit = 0;
  for (const x of want) if (hay.has(x) || [...hay].some((h) => h.length > 3 && x.length > 3 && (h.startsWith(x) || x.startsWith(h)))) hit++;
  let s = (hit / want.length) * 70;
  const size = (w.size ?? '').toUpperCase().replace(/\s+/g, '');
  if (size) s += size === (r.size ?? '').toUpperCase().replace(/\s+/g, '') ? 20 : -25;
  const col = norm(w.colour);
  if (col) s += norm(r.colour) && (norm(r.colour).includes(col) || col.includes(norm(r.colour))) ? 10 : -10;
  return Math.max(0, Math.min(99, Math.round(s)));
}

/** Best few candidates, best first. `sure` when the best clearly beats the next. */
export function bestMatches(w: Want, rows: CatalogueRow[], n = 5) {
  const list = rows.map((r) => ({ r, s: score(w, r) })).filter((x) => x.s >= 35).sort((a, b) => b.s - a.s).slice(0, n);
  const sure = list.length > 0 && list[0].s >= 70 && (list.length === 1 || list[0].s - list[1].s >= 10);
  return { list, sure };
}

/** Typical selling price of other items in the same category (median), to suggest a price for a new product. */
export function typicalPrice(rows: CatalogueRow[], categoryId: string): number | null {
  const prices = [...new Set(rows.filter((r) => r.category_id === categoryId).map((r) => `${r.product_id}|${r.price_paise}`))]
    .map((k) => Number(k.split('|')[1])).sort((a, b) => a - b);
  if (!prices.length) return null;
  return prices[Math.floor(prices.length / 2)];
}

/** Supplier by GSTIN, else by name. */
export function matchSupplier<S extends { id: string; name: string; gstin?: string | null }>(list: S[], name?: string | null, gstin?: string | null): S | null {
  const g = (gstin ?? '').trim().toUpperCase();
  if (g) { const x = list.find((s) => (s.gstin ?? '').toUpperCase() === g); if (x) return x; }
  const n = norm(name);
  if (!n) return null;
  return list.find((s) => norm(s.name) === n) ?? list.find((s) => norm(s.name).includes(n) || n.includes(norm(s.name))) ?? null;
}
