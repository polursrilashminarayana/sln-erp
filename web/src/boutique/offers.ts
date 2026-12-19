// Coupons and offers on the website. The server checks everything again when the order is placed (quote_coupon / place_order_v2).
import type { Area } from '../shop/cart';

export interface Offer {
  code: string | null; title: string; kind: 'percent' | 'flat' | 'free_delivery'; value: number;
  min_order: number; min_qty: number; max_off: number | null; ends_at: string | null; auto: boolean;
}
export interface OfferResult { discount: number; free: boolean; err?: 'min_order' | 'min_qty'; need?: number }

export function evalOffer(o: Offer, items: number, qty: number): OfferResult {
  if (items < o.min_order) return { discount: 0, free: false, err: 'min_order', need: o.min_order - items };
  if (qty < o.min_qty) return { discount: 0, free: false, err: 'min_qty', need: o.min_qty - qty };
  if (o.kind === 'percent') {
    let d = Math.round((items * o.value) / 100);
    if (o.max_off != null) d = Math.min(d, o.max_off);
    return { discount: d, free: false };
  }
  if (o.kind === 'flat') return { discount: Math.min(o.value, items), free: false };
  return { discount: 0, free: true };
}

/** The automatic offer (no code) that saves the most on this cart, counting a free delivery as the fee saved. */
export function bestAuto(offers: Offer[], items: number, qty: number, fee: number): { offer: Offer; discount: number; free: boolean } | null {
  let best: { offer: Offer; discount: number; free: boolean } | null = null, save = -1;
  for (const o of offers.filter((x) => x.auto)) {
    const r = evalOffer(o, items, qty);
    if (r.err) continue;
    const s = r.discount + (r.free ? fee : 0);
    if (s > save) { save = s; best = { offer: o, discount: r.discount, free: r.free }; }
  }
  return best;
}

/** The next automatic offer the customer is close to (for "add 1 more piece to get ₹100 off"). */
export function nextAuto(offers: Offer[], items: number, qty: number): { offer: Offer; err: 'min_order' | 'min_qty'; need: number } | null {
  const near = offers.filter((x) => x.auto).map((o) => ({ o, r: evalOffer(o, items, qty) })).filter((x) => x.r.err)
    .sort((a, b) => (a.r.err === 'min_qty' ? a.r.need! * 50000 : a.r.need!) - (b.r.err === 'min_qty' ? b.r.need! * 50000 : b.r.need!));
  return near.length ? { offer: near[0].o, err: near[0].r.err!, need: near[0].r.need! } : null;
}

/** Paise more needed for free delivery (0 = already free, null = no free-delivery limit). */
export function freeGap(items: number, area: Area | null | undefined): number | null {
  if (!area || area.free_above == null) return null;
  return Math.max(0, area.free_above - items);
}

/** Short words for an offer badge, e.g. "10% OFF", "₹100 OFF", "FREE DELIVERY". */
export function offerBadge(o: Offer): string {
  if (o.kind === 'percent') return `${o.value}% OFF`;
  if (o.kind === 'flat') return `₹${Math.round(o.value / 100)} OFF`;
  return 'FREE DELIVERY';
}
