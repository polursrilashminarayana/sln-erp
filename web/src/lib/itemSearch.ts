import type { CatalogueRow } from './catalogue';

type Row = Pick<CatalogueRow, 'sku' | 'barcode' | 'size' | 'colour' | 'product_name' | 'brand' | 'category'>;

const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().trim();

/**
 * Smart item search: every word typed must match the item somewhere.
 * "leggings black xl", "fly feel 011", "saree red" all work.
 * - a word that is a size (L, XL, 80, 1m) must equal the size exactly, so "L" never finds "XL"
 * - a word can be the start of the SKU or the full barcode
 * - words of 2+ letters can be part of the name, brand, colour or category
 */
export function matchesItem(r: Row, query: string): boolean {
  const q = norm(query);
  if (!q) return true;
  const sku = norm(r.sku);
  if (sku === q || norm(r.barcode) === q) return true;
  const size = norm(r.size);
  const text = [r.product_name, r.brand, r.colour, r.category].map(norm).join(' ');
  return q.split(/\s+/).every((w) =>
    size === w || sku.startsWith(w) || (w.length >= 2 && text.includes(w)));
}

/** Exact SKU first, then SKU starts, then the rest — keeps billing quick. */
export function searchItems<T extends Row>(rows: T[], query: string, max = Infinity): T[] {
  const q = norm(query);
  if (!q) return rows.slice(0, max);
  const rank = (r: T) => (norm(r.sku) === q || norm(r.barcode) === q ? 0 : norm(r.sku).startsWith(q) ? 1 : 2);
  const out: T[][] = [[], [], []];
  for (const r of rows) if (matchesItem(r, q)) out[rank(r)].push(r);
  return out.flat().slice(0, max);
}

/** Sizes and colours present in the list, for the filter drop-downs. */
const SIZE_ORDER = ['FREE', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL', '5XL', '6XL'];
export function sizeOptions(rows: Pick<CatalogueRow, 'size'>[]): string[] {
  const set = [...new Set(rows.map((r) => (r.size ?? '').trim()).filter(Boolean))];
  const key = (s: string) => { const i = SIZE_ORDER.indexOf(s.toUpperCase()); const n = parseFloat(s);
    return i >= 0 ? [0, i] : !Number.isNaN(n) ? [1, n] : [2, 0]; };
  return set.sort((a, b) => { const x = key(a), y = key(b); return x[0] - y[0] || x[1] - y[1] || a.localeCompare(b); });
}
export function colourOptions(rows: Pick<CatalogueRow, 'colour'>[]): string[] {
  return [...new Set(rows.map((r) => (r.colour ?? '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}
