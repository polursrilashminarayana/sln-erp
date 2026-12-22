// Shopping cart for the website. Kept on the phone (localStorage). Prices are checked again by the server when ordering.

export interface Size { variant_id: string; size: string; sku: string; mrp: number; price: number; in_stock: boolean }
export interface Colour { colour_id: string | null; name: string; hex: string | null; photos: string[]; spin?: string[]; sizes: Size[] }
export interface Product {
  id: string; name: string; brand: string | null; category: string; category_id: string; group: string;
  description: string | null; featured: boolean; mrp: number; price: number; photos: string[]; colours: Colour[]; attrs?: Record<string, string>;
}
export interface Area { code: string; name: string; fee: number; free_above: number | null; days?: string }
/** Other countries: courier (Shiprocket X), paid by bank transfer. fee null = told on WhatsApp after packing. */
export interface Country { name: string; fee: number | null; days?: string }
export interface Abroad { on: boolean; courier: string; countries: Country[] }
export interface Site {
  open: boolean; strip: string; tagline: string; about: string; whatsapp: string;
  banners: { path: string; title?: string; link?: string }[];
  delivery: { areas: Area[]; pickup: boolean; abroad?: Abroad };
  payments: { upi: boolean; cod: boolean; cod_fee: number; cod_max: number; bank_note?: string };
  auto_confirm: boolean;
  countdown: { on: boolean; title: string; ends_at: string | null };
  policies: { shipping: string; returns: string; privacy: string; terms: string; contact?: string };
  shop: { name: string; tagline: string | null; address: string | null; district: string | null; pincode: string | null; phone: string | null; whatsapp: string | null; email: string | null; gstin: string | null };
  upi_id: string | null; upi_name: string | null;
}
export interface CartLine { variant_id: string; product_id: string; colour_id: string | null; name: string; colour: string; size: string; price: number; mrp: number; photo: string | null; qty: number }

/** One card per colour (each colour of a product shows on its own, with its sizes). */
export interface Card { key: string; product: Product; colour: Colour; photo: string | null; price: number; mrp: number; anyInStock: boolean; at?: number }
export function cardsOf(products: Product[]): Card[] {
  const out: Card[] = [];
  for (const p of products) for (const c of p.colours) {
    const prices = c.sizes.map((s) => s.price);
    out.push({ key: `${p.id}:${c.colour_id ?? ''}`, product: p, colour: c, photo: c.photos[0] ?? p.photos[0] ?? null,
      price: prices.length ? Math.min(...prices) : p.price, mrp: c.sizes.find((s) => s.price === Math.min(...prices))?.mrp ?? p.mrp,
      anyInStock: c.sizes.some((s) => s.in_stock) });
  }
  return out;
}

/** The different selling prices of one colour, lowest first. */
export const pricesOf = (c: Colour): number[] => [...new Set(c.sizes.map((s) => s.price))].sort((a, b) => a - b);

/** Only the sizes sold at this price; a size kept under two SKUs at the same price shows once (the one in stock). */
export function atPrice(c: Colour, price: number): Colour {
  const by = new Map<string, Size>();
  for (const s of c.sizes) if (s.price === price && (!by.has(s.size) || (!by.get(s.size)!.in_stock && s.in_stock))) by.set(s.size, s);
  return { ...c, sizes: [...by.values()] };
}

/** Like cardsOf, but a product sold at several prices gets a separate card for each price, with that price's own sizes. */
export function cardsByPrice(products: Product[]): Card[] {
  return cardsOf(products).flatMap((card) => {
    const prices = pricesOf(card.colour);
    if (prices.length < 2) return [card];
    return prices.map((at) => {
      const colour = atPrice(card.colour, at);
      return { ...card, key: `${card.key}:${at}`, colour, price: at, mrp: Math.max(...colour.sizes.map((s) => s.mrp)), anyInStock: colour.sizes.some((s) => s.in_stock), at };
    });
  });
}

export const offPct = (mrp: number, price: number) => (mrp > price && mrp > 0 ? Math.round(((mrp - price) / mrp) * 100) : 0);

export function addLine(cart: CartLine[], line: CartLine): CartLine[] {
  const i = cart.findIndex((l) => l.variant_id === line.variant_id);
  if (i < 0) return [...cart, { ...line, qty: Math.min(20, line.qty) }];
  return cart.map((l, j) => (j === i ? { ...l, qty: Math.min(20, l.qty + line.qty) } : l));
}
export const setQty = (cart: CartLine[], id: string, qty: number) =>
  qty <= 0 ? cart.filter((l) => l.variant_id !== id) : cart.map((l) => (l.variant_id === id ? { ...l, qty: Math.min(20, qty) } : l));
export const itemsTotal = (cart: CartLine[]) => cart.reduce((s, l) => s + l.price * l.qty, 0);
export const itemsCount = (cart: CartLine[]) => cart.reduce((s, l) => s + l.qty, 0);

/** Same matching the server uses: Tamil Nadu = pincodes 60xxxx–64xxxx, Puducherry 605/609, IN = anywhere. */
export function areaFor(pincode: string, areas: Area[]): Area | null {
  const p = pincode.replace(/\D/g, '');
  if (!/^[1-9]\d{5}$/.test(p)) return null;
  const hit = areas.filter((a) => (a.code === 'TN' && /^6[0-4]/.test(p)) || (a.code === 'PY' && /^60[59]/.test(p)) || a.code === 'IN');
  return hit.sort((a, b) => (a.code === 'IN' ? 1 : 0) - (b.code === 'IN' ? 1 : 0))[0] ?? null;
}
export function deliveryFee(items: number, area: Area | null, pickup: boolean): number {
  if (pickup || !area) return 0;
  return area.free_above != null && items >= area.free_above ? 0 : area.fee;
}

/** WhatsApp message the customer sends to the shop after ordering. */
export function orderMessage(o: { order_no: string; total: number; payment: string; track: string }, cart: CartLine[], name: string): string {
  const r = (p: number) => `₹${(p / 100).toLocaleString('en-IN')}`;
  return [
    `Hello, I placed order *${o.order_no}* on your website.`,
    ...cart.map((l) => `• ${l.name} ${[l.colour, l.size].filter(Boolean).join(' / ')} × ${l.qty} = ${r(l.price * l.qty)}`),
    `Total: *${r(o.total)}* (${o.payment === 'upi' ? 'UPI' : o.payment === 'bank' ? 'Bank transfer' : 'Cash on delivery'})`,
    `Name: ${name}`,
    `Track: ${o.track}`,
  ].join('\n');
}

export function countdownParts(endsAt: string, now = Date.now()) {
  const ms = Math.max(0, new Date(endsAt).getTime() - now);
  const s = Math.floor(ms / 1000);
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60, done: ms === 0 };
}
