// Stock hub: turns the item list into one card per product with a size × colour grid (like the stock notebook).

export interface HubRow {
  variant_id: string; sku: string; size: string; colour: string | null; colour_hex: string | null;
  product_id: string; product_name: string; brand: string | null; category: string;
  price_paise: number; reorder_level: number; stock_qty: number; cost_paise?: number | null; last_in_at?: string | null;
}
export type Level = 'out' | 'low' | 'ok' | 'over';

export interface Cell { row: HubRow; level: Level; sold: number }
export interface ProductCard {
  product_id: string; name: string; brand: string | null; category: string;
  sizes: string[]; colours: { name: string; hex: string | null }[];
  cells: Map<string, Cell>;           // key: `${size}|${colour}`
  pieces: number; value: number; sold: number; low: number; out: number;
}

const COMMON = ['FREE', 'XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL', '5XL', '6XL'];

/** Sizes in a sensible order: the size set's order first, then common garment sizes, then numbers, then the rest. */
export function sortSizes(sizes: string[], setOrder?: string[]): string[] {
  const rank = (s: string) => {
    const u = s.toUpperCase().trim();
    const i = setOrder?.findIndex((x) => x.toUpperCase().trim() === u) ?? -1;
    if (i >= 0) return [0, i, 0] as const;
    const c = COMMON.indexOf(u);
    if (c >= 0) return [1, c, 0] as const;
    const n = parseFloat(u);
    if (!Number.isNaN(n)) return [2, n, 0] as const;
    return [3, 0, 0] as const;
  };
  return [...new Set(sizes)].sort((a, b) => {
    const ra = rank(a), rb = rank(b);
    return ra[0] - rb[0] || ra[1] - rb[1] || a.localeCompare(b);
  });
}

export function level(qty: number, reorder: number, max?: number): Level {
  if (qty <= 0) return 'out';
  if (max != null && qty > max) return 'over';
  if (reorder > 0 && qty <= reorder) return 'low';
  return 'ok';
}

/** One card per product. `sold` = pieces sold per variant (last 30 days), `maxOf` = max stock per variant. */
export function buildCards(rows: HubRow[], sold: Map<string, number>, maxOf: Map<string, number>, setOrders: Map<string, string[]>): ProductCard[] {
  const by = new Map<string, HubRow[]>();
  for (const r of rows) { const l = by.get(r.product_id); if (l) l.push(r); else by.set(r.product_id, [r]); }
  const out: ProductCard[] = [];
  for (const [pid, list] of by) {
    const f = list[0];
    const colours: { name: string; hex: string | null }[] = [];
    const seen = new Set<string>();
    for (const r of [...list].sort((a, b) => a.sku.localeCompare(b.sku, undefined, { numeric: true }))) {
      const c = r.colour ?? '—';
      if (!seen.has(c)) { seen.add(c); colours.push({ name: c, hex: r.colour_hex }); }
    }
    const cells = new Map<string, Cell>();
    let pieces = 0, value = 0, sd = 0, low = 0, outN = 0;
    for (const r of list) {
      const lv = level(r.stock_qty, r.reorder_level, maxOf.get(r.variant_id));
      const s = sold.get(r.variant_id) ?? 0;
      cells.set(`${r.size}|${r.colour ?? '—'}`, { row: r, level: lv, sold: s });
      pieces += Math.max(0, r.stock_qty); value += Math.max(0, r.stock_qty) * (r.cost_paise ?? 0); sd += s;
      if (lv === 'low') low++; if (lv === 'out') outN++;
    }
    out.push({ product_id: pid, name: f.product_name, brand: f.brand, category: f.category,
      sizes: sortSizes(list.map((r) => r.size), setOrders.get(pid)), colours, cells, pieces, value, sold: sd, low, out: outN });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || (a.brand ?? '').localeCompare(b.brand ?? ''));
}

/** Days of stock left at the last-30-days speed (null = nothing sold). */
export function daysLeft(pieces: number, sold30: number): number | null {
  if (sold30 <= 0) return null;
  return Math.round(pieces / (sold30 / 30));
}
