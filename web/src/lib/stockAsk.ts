// "Ask your shop" stock search: product-wise stock and any one item, from the live stock list.
// Pure functions here; Smart.tsx fetches the rows and hands them in.

export interface StockRow {
  sku: string; brand: string | null; product_name: string; category: string | null;
  size: string | null; colour: string | null; colour_id: string | null;
  stock_qty: number; reorder_level: number | null;
  price_paise: number | null; mrp_paise: number | null; cost_paise?: number | null;
}
export interface Card { brand: string; card_no: string; colour_id: string }

const SIZE_ORDER = ['FREE', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL', '5XL', '6XL'];
const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().trim();
const rupees = (p: number | null | undefined) => Math.round(p ?? 0) / 100;

export function sizeRank(s: string): [number, number, string] {
  const i = SIZE_ORDER.indexOf(s.toUpperCase());
  const n = parseFloat(s);
  return i >= 0 ? [0, i, s] : !Number.isNaN(n) ? [1, n, s] : [2, 0, s];
}
const bySize = (a: string, b: string) => { const x = sizeRank(a), y = sizeRank(b); return x[0] - y[0] || x[1] - y[1] || x[2].localeCompare(y[2]); };

export const status = (r: Pick<StockRow, 'stock_qty' | 'reorder_level'>) =>
  r.stock_qty <= 0 ? 'Out of stock' : (r.reorder_level ?? 0) > 0 && r.stock_qty <= (r.reorder_level ?? 0) ? 'Low' : 'OK';

/** Colour card number of an item: per brand + colour. */
export function cardIndex(cards: Card[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const c of cards) { const k = `${norm(c.brand)}|${c.colour_id}`; if (!m.has(k)) m.set(k, c.card_no); }
  return m;
}

/**
 * Every word must match: a size word equals the size ("l" never finds XL), the start of the SKU,
 * the colour card number (019 = 19), or 2+ letters inside brand, product, colour or category.
 */
export function matches(r: StockRow, card: string | undefined, query: string): boolean {
  const q = norm(query);
  if (!q) return true;
  const sku = norm(r.sku);
  if (sku === q) return true;
  const size = norm(r.size);
  const text = [r.brand, r.product_name, r.colour, r.category].map(norm).join(' ');
  const cardN = (card ?? '').replace(/^0+(?=\d)/, '');
  return q.split(/\s+/).every((w) => size === w || sku.startsWith(w) || (cardN !== '' && w.replace(/^0+(?=\d)/, '') === cardN)
    || (w.length >= 2 && text.includes(w)) || (w === 'free' && !size));
}

export interface FindResult {
  query: string; matched_items: number; total_pieces: number;
  products: { brand: string; product: string; category: string; items: number; pieces: number; by_size: string; low: number; out_of_stock: number; mrp: number; price: number; cost?: number; value_cost?: number; value_selling: number }[];
  items: { sku: string; brand: string; product: string; size: string; colour: string; card_no: string; stock: number; status: string }[];
  more_items_not_listed: number;
}

/** Product-wise totals plus the matching items (at most `max`), sorted brand → product → size → card no. */
export function findStock(rows: StockRow[], cards: Card[], query = '', only: 'all' | 'low' | 'out' = 'all', max = 60, withCost = true): FindResult {
  const idx = cardIndex(cards);
  const cardOf = (r: StockRow) => (r.colour_id ? idx.get(`${norm(r.brand)}|${r.colour_id}`) : undefined) ?? '';
  let hit = rows.filter((r) => matches(r, cardOf(r), query));
  if (only === 'low') hit = hit.filter((r) => status(r) === 'Low');
  if (only === 'out') hit = hit.filter((r) => status(r) === 'Out of stock');
  const num = (s: string) => { const n = parseInt(s, 10); return Number.isNaN(n) ? Infinity : n; };
  hit.sort((a, b) => norm(a.brand).localeCompare(norm(b.brand)) || norm(a.product_name).localeCompare(norm(b.product_name))
    || bySize(a.size || 'Free', b.size || 'Free') || num(cardOf(a)) - num(cardOf(b)) || a.sku.localeCompare(b.sku));

  const groups = new Map<string, StockRow[]>();
  for (const r of hit) { const k = `${r.brand ?? ''}|${r.product_name}`; groups.set(k, [...(groups.get(k) ?? []), r]); }
  const products = [...groups.values()].map((g) => {
    const sizes = new Map<string, number>();
    for (const r of g) sizes.set(r.size || 'Free size', (sizes.get(r.size || 'Free size') ?? 0) + Math.max(r.stock_qty, 0));
    const pieces = g.reduce((s, r) => s + Math.max(r.stock_qty, 0), 0);
    const p = {
      brand: g[0].brand ?? '', product: g[0].product_name, category: g[0].category ?? '', items: g.length, pieces,
      by_size: [...sizes.entries()].sort((a, b) => bySize(a[0], b[0])).map(([s, q]) => `${s} ${q}`).join(' · '),
      low: g.filter((r) => status(r) === 'Low').length, out_of_stock: g.filter((r) => status(r) === 'Out of stock').length,
      mrp: rupees(g[0].mrp_paise), price: rupees(g[0].price_paise),
      value_selling: g.reduce((s, r) => s + Math.max(r.stock_qty, 0) * rupees(r.price_paise), 0),
    };
    return withCost ? { ...p, cost: rupees(g[0].cost_paise), value_cost: g.reduce((s, r) => s + Math.max(r.stock_qty, 0) * rupees(r.cost_paise), 0) } : p;
  });
  return {
    query, matched_items: hit.length, total_pieces: products.reduce((s, p) => s + p.pieces, 0), products,
    items: hit.slice(0, max).map((r) => ({ sku: r.sku, brand: r.brand ?? '', product: r.product_name, size: r.size || 'Free size', colour: r.colour ?? '', card_no: cardOf(r), stock: r.stock_qty, status: status(r) })),
    more_items_not_listed: Math.max(hit.length - max, 0),
  };
}
