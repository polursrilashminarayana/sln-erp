// Offers at the counter. Same rules as offer_amount() in the database (0038), which has the final word.
import type { CartLine } from './billing';
import { rs } from './gst';

export interface CounterOffer {
  id: string; title: string; kind: 'percent' | 'flat' | 'buy_get' | 'bundle'; value: number; buy_qty: number; get_qty: number; min_amount: number;
  category_ids: string[]; starts_on: string | null; ends_on: string | null; is_active: boolean;
}
type CatOf = (variantId: string) => string | undefined;

export const offerRuns = (o: CounterOffer, day: string) => o.is_active && (!o.starts_on || day >= o.starts_on) && (!o.ends_on || day <= o.ends_on);
const fits = (o: CounterOffer, l: CartLine, cat: CatOf) => l.qty > 0 && (o.category_ids.length === 0 || o.category_ids.includes(cat(l.variant_id) ?? ''));
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

/** Paise taken off this cart by one offer. */
export function offerAmount(o: CounterOffer, cart: CartLine[], cat: CatOf): number {
  const p = cart.filter((l) => fits(o, l, cat)).flatMap((l) => Array<number>(l.qty).fill(l.unit_price)).sort((a, b) => a - b);
  const total = sum(p);
  if (!p.length || total < o.min_amount) return 0;
  if (o.kind === 'percent') return Math.floor((total * o.value) / 100);
  if (o.kind === 'flat') return Math.min(o.value, total);
  if (o.kind === 'buy_get') return sum(p.slice(0, Math.floor(p.length / (o.buy_qty + o.get_qty)) * o.get_qty));
  const sets = Math.floor(p.length / o.buy_qty);
  return Math.max(0, sum(p.slice(p.length - sets * o.buy_qty)) - sets * o.value);
}

export function bestOffer(offers: CounterOffer[], cart: CartLine[], cat: CatOf, day: string): { offer: CounterOffer; amount: number } | null {
  let best: { offer: CounterOffer; amount: number } | null = null;
  for (const offer of offers) {
    if (!offerRuns(offer, day)) continue;
    const amount = offerAmount(offer, cart, cat);
    if (amount > (best?.amount ?? 0)) best = { offer, amount };
  }
  return best;
}

/** Share the offer over the pieces it covers, so GST and later returns use the price really paid.
 *  A line is split in two when its share does not divide evenly. list_price drops too: an offer does not use up the cashier's discount limit. */
export function applyOffer(cart: CartLine[], offer: CounterOffer, amount: number, cat: CatOf): (CartLine & { offer_disc?: number })[] {
  const lines = cart.filter((l) => fits(offer, l, cat));
  const total = sum(lines.map((l) => l.unit_price * l.qty));
  let left = amount, before = total;
  return cart.flatMap((l) => {
    if (!lines.includes(l) || before <= 0) return [l];
    const value = l.unit_price * l.qty;
    const part = Math.round((left * value) / before);
    left -= part; before -= value;
    const each = Math.floor(part / l.qty), more = part - each * l.qty;
    const mk = (qty: number, off: number, key: string) => ({ ...l, key, qty, unit_price: l.unit_price - off, list_price: l.list_price - off, offer_disc: off });
    return [...(l.qty - more > 0 ? [mk(l.qty - more, each, l.key)] : []), ...(more > 0 ? [mk(more, each + 1, `${l.key}+`)] : [])];
  });
}

export function offerRule(o: CounterOffer, t: (k: never) => string): string {
  const T = (k: string) => t(k as never);
  const main = o.kind === 'percent' ? `${o.value}%` : o.kind === 'flat' ? rs(o.value) : o.kind === 'buy_get' ? `${o.buy_qty} + ${o.get_qty} ${T('offFree')}` : `${o.buy_qty} = ${rs(o.value)}`;
  return `${main}${o.min_amount ? ` · ${T('offMin')} ${rs(o.min_amount)}` : ''}`;
}
