// Plain rules for the marketplace extras: delivery dates, cart check against live stock, compare list, saved addresses.
import { lineId, type Card, type CartLine, type Product } from '../shop/cart';

/** "2–4 days" → the first and last working day (Sundays skipped), after one day for packing. null when the text has no number. */
export function deliveryDates(days: string | undefined, from = new Date()): [Date, Date] | null {
  const n = (days ?? '').match(/\d+/g)?.map(Number);
  if (!n?.length) return null;
  const add = (k: number) => { const d = new Date(from); while (k > 0) { d.setDate(d.getDate() + 1); if (d.getDay() !== 0) k--; } return d; };
  return [add(1 + n[0]), add(1 + (n[1] ?? n[0]))];
}
export const dayText = (d: Date, lang: string) => d.toLocaleDateString(lang === 'ta' ? 'ta-IN' : 'en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

/** The bag can be days old: take today's prices, and find pieces that are sold out or no longer on the website. */
export function checkCart(cart: CartLine[], products: Product[]): { cart: CartLine[]; gone: string[]; changed: Record<string, number> } {
  const sizes = new Map(products.flatMap((p) => p.colours.flatMap((c) => c.sizes.map((z) => [z.variant_id, z] as const))));
  const gone: string[] = [], changed: Record<string, number> = {};
  const out = cart.map((l) => {
    const z = sizes.get(l.variant_id);
    if (!z?.in_stock) { gone.push(lineId(l)); return l; }
    if (z.price === l.price && z.mrp === l.mrp) return l;
    if (z.price !== l.price) changed[lineId(l)] = l.price;
    return { ...l, price: z.price, mrp: z.mrp };
  });
  return { cart: out, gone, changed };
}

export const MAX_COMPARE = 4;
export const toggleIn = (list: string[], k: string, max = MAX_COMPARE) => (list.includes(k) ? list.filter((x) => x !== k) : list.length >= max ? list : [...list, k]);

/** Rows of the comparison table that at least one item has something to say about. */
export function compareAttrs(cards: Card[]): string[] {
  return [...new Set(cards.flatMap((c) => Object.entries(c.product.attrs ?? {}).filter(([, v]) => v?.trim()).map(([k]) => k)))];
}

export interface Address { name: string; mobile: string; address: string; city: string; pincode: string }
export function rememberAddress(list: Address[], a: Address): Address[] {
  if (!a.address.trim()) return list;
  const id = (x: Address) => [x.name, x.address, x.pincode].map((v) => v.toLowerCase().replace(/\s+/g, ' ').trim()).join('|');
  return [a, ...list.filter((x) => id(x) !== id(a))].slice(0, 5);
}
