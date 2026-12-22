// Shopping cart for the website. Kept on the phone (localStorage). Prices are checked again by the server when ordering.

export interface Size { variant_id: string; size: string; sku: string; mrp: number; price: number; in_stock: boolean; /** owner's choice: show only in designs that have a photo */ only?: boolean }
export interface Colour { colour_id: string | null; name: string; hex: string | null; photos: string[]; spin?: string[]; sizes: Size[];
  /** photos of some items only: design above 0 = that design, below 0 = the common item */ item_photos?: { path: string; ids: string[]; design: number }[]; /** photos are for exactly these sizes: do not add the product's general photos */ own?: boolean }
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
export interface CartLine { variant_id: string; product_id: string; colour_id: string | null; name: string; colour: string; size: string; price: number; mrp: number; photo: string | null; qty: number; design?: number }

/** One card per colour (each colour of a product shows on its own, with its sizes). */
export interface Card { key: string; product: Product; colour: Colour; photo: string | null; price: number; mrp: number; anyInStock: boolean; at?: number; /** design number; 0 = sizes without a design photo */ design?: number }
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

/** The designs (numbered photos) sold at this price. */
export const designsAt = (c: Colour, price: number): number[] =>
  [...new Set((c.item_photos ?? []).filter((x) => c.sizes.some((s) => s.price === price && x.ids.includes(s.variant_id))).map((x) => x.design))].filter((d) => d > 0).sort((a, b) => a - b);

/** The common item (all designs together) has its own photos at this price. */
export const hasCommon = (c: Colour, price: number): boolean =>
  (c.item_photos ?? []).some((x) => x.design < 0 && c.sizes.some((s) => s.price === price && x.ids.includes(s.variant_id)));

/** What the owner chose to show: "only designs with photo" hides those items until a design has them. */
export function forWebsite(products: Product[]): Product[] {
  return products.flatMap((p) => {
    const colours = p.colours.flatMap((c) => {
      const only = new Set(c.sizes.filter((s) => s.only).map((s) => s.variant_id));
      if (!only.size) return [c];
      const all = c.item_photos ?? [];
      const sizes = c.sizes.filter((s) => !s.only || all.some((x) => x.design > 0 && x.ids.includes(s.variant_id)));
      const item_photos = all.map((x) => (x.design < 0 ? { ...x, ids: x.ids.filter((id) => !only.has(id)) } : x)).filter((x) => x.ids.length);
      return sizes.length ? [{ ...c, sizes, item_photos }] : [];
    });
    return colours.length ? [{ ...p, colours }] : [];
  });
}

/** Only the sizes sold at this price, in this design. 0 = the common item: the sizes ticked for its photos, or without photos the sizes in no design.
 *  A size kept under two SKUs at the same price shows once (the one in stock). */
export function atPrice(c: Colour, price: number, design = 0): Colour {
  const all = c.item_photos ?? [];
  const here = (x: { ids: string[] }) => c.sizes.some((s) => s.price === price && x.ids.includes(s.variant_id));
  const mine = all.filter((x) => (design ? x.design === design : x.design < 0 && here(x)));
  const fits = (id: string) => (mine.length || design ? mine.some((x) => x.ids.includes(id)) : !all.some((x) => x.design > 0 && x.ids.includes(id)));
  const by = new Map<string, Size>();
  for (const s of c.sizes) if (s.price === price && (design || !s.only) && fits(s.variant_id) && (!by.has(s.size) || (!by.get(s.size)!.in_stock && s.in_stock))) by.set(s.size, s);
  return { ...c, sizes: [...by.values()], ...(design || mine.length ? { photos: mine.map((x) => x.path), spin: [], own: true } : {}) };
}

/** Photos to show for a colour: its own, then the product's general ones (not when it has photos for exactly this price). */
export const photosOf = (c: Colour, p: Product): string[] => (c.own ? c.photos : [...c.photos, ...p.photos]);

/** Like cardsOf, but a product sold at several prices, or in several designs, gets a separate card for each, with its own sizes and photos. */
export function cardsByPrice(products: Product[]): Card[] {
  return cardsOf(products).flatMap((card) => {
    const prices = pricesOf(card.colour);
    return prices.flatMap((at) => {
      const designs = designsAt(card.colour, at);
      const common = hasCommon(card.colour, at);
      if (prices.length < 2 && !designs.length && !common) return [card];
      return [...designs, 0].flatMap((design) => {
        const colour = atPrice(card.colour, at, design);
        if (!colour.sizes.length) return [];
        return [{ ...card, key: `${card.key}:${at}${design ? `:d${design}` : ''}`, colour, photo: photosOf(colour, card.product)[0] ?? null, price: at,
          mrp: Math.max(...colour.sizes.map((s) => s.mrp)), anyInStock: colour.sizes.some((s) => s.in_stock), at, ...(designs.length || common ? { design } : {}) }];
      });
    });
  });
}

export const offPct = (mrp: number, price: number) => (mrp > price && mrp > 0 ? Math.round(((mrp - price) / mrp) * 100) : 0);

/** The same size in two designs is two lines. */
export const lineId = (l: { variant_id: string; design?: number }) => (l.design ? `${l.variant_id}#${l.design}` : l.variant_id);

export function addLine(cart: CartLine[], line: CartLine): CartLine[] {
  const i = cart.findIndex((l) => lineId(l) === lineId(line));
  if (i < 0) return [...cart, { ...line, qty: Math.min(20, line.qty) }];
  return cart.map((l, j) => (j === i ? { ...l, qty: Math.min(20, l.qty + line.qty) } : l));
}
export const setQty = (cart: CartLine[], id: string, qty: number) =>
  qty <= 0 ? cart.filter((l) => lineId(l) !== id) : cart.map((l) => (lineId(l) === id ? { ...l, qty: Math.min(20, qty) } : l));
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
    ...cart.map((l) => `• ${l.name} ${[l.colour, l.size, l.design && `Design ${l.design}`].filter(Boolean).join(' / ')} × ${l.qty} = ${r(l.price * l.qty)}`),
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
