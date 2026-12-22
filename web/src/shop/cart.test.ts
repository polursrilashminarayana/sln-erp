import { describe, expect, it } from 'vitest';
import { addLine, areaFor, cardsByPrice, forWebsite, photosOf, cardsOf, countdownParts, deliveryFee, itemsTotal, offPct, orderMessage, setQty, type CartLine, type Product } from './cart';

const line = (o: Partial<CartLine>): CartLine => ({ variant_id: 'v1', product_id: 'p1', colour_id: 'c1', name: 'Leggings', colour: 'Black', size: 'L', price: 22000, mrp: 28000, photo: null, qty: 1, ...o });

describe('cart', () => {
  it('adds, merges and limits quantity', () => {
    let c = addLine([], line({}));
    c = addLine(c, line({ qty: 2 }));
    expect(c).toHaveLength(1); expect(c[0].qty).toBe(3);
    c = addLine(c, line({ variant_id: 'v2', qty: 30 }));
    expect(c[1].qty).toBe(20);
    expect(itemsTotal(c)).toBe(22000 * 23);
    expect(setQty(c, 'v1', 0)).toHaveLength(1);
  });
  it('matches delivery areas like the server', () => {
    const areas = [{ code: 'TN', name: 'Tamil Nadu', fee: 6000, free_above: 99900 }];
    expect(areaFor('606803', areas)?.code).toBe('TN');
    expect(areaFor('560001', areas)).toBe(null);
    expect(areaFor('560001', [...areas, { code: 'IN', name: 'India', fee: 10000, free_above: null }])?.code).toBe('IN');
    expect(areaFor('632 301', [...areas, { code: 'IN', name: 'India', fee: 10000, free_above: null }])?.code).toBe('TN');
    expect(deliveryFee(50000, areas[0], false)).toBe(6000);
    expect(deliveryFee(99900, areas[0], false)).toBe(0);
    expect(deliveryFee(50000, areas[0], true)).toBe(0);
  });
  it('makes one card per colour', () => {
    const p: Product = { id: 'p', name: 'Leggings', brand: 'Fly Feel', category: 'Leggings', category_id: 'c', group: 'Women', description: null, featured: false,
      mrp: 28000, price: 22000, photos: ['p.jpg'], colours: [
        { colour_id: 'a', name: 'Black', hex: '#000', photos: ['b.jpg'], sizes: [{ variant_id: '1', size: 'L', sku: '01', mrp: 28000, price: 22000, in_stock: false }] },
        { colour_id: 'b', name: 'White', hex: '#fff', photos: [], sizes: [{ variant_id: '2', size: 'XL', sku: '001', mrp: 28000, price: 22000, in_stock: true }] }] };
    const cards = cardsOf([p]);
    expect(cards.map((c) => [c.colour.name, c.photo, c.anyInStock])).toEqual([['Black', 'b.jpg', false], ['White', 'p.jpg', true]]);
    expect(offPct(28000, 22000)).toBe(21);
  });
  it('writes the WhatsApp message and counts down', () => {
    const m = orderMessage({ order_no: 'ON/26-27/0001', total: 50000, payment: 'upi', track: 'https://x/#/track/k' }, [line({ qty: 2 })], 'Priya');
    expect(m).toContain('*ON/26-27/0001*'); expect(m).toContain('Leggings Black / L × 2 = ₹440'); expect(m).toContain('*₹500* (UPI)');
    expect(countdownParts('2026-12-20T00:00:00Z', Date.UTC(2026, 11, 18, 22, 30, 15))).toEqual({ d: 1, h: 1, m: 29, s: 45, done: false });
  });
});

describe('cardsByPrice', () => {
  const size = (variant_id: string, sz: string, price: number, in_stock = true) => ({ variant_id, size: sz, sku: variant_id, mrp: price + 5000, price, in_stock });
  const top = (sizes: ReturnType<typeof size>[]) => ({ id: 'p', name: 'Open Tops', brand: 'SLN', category: 'Tops', category_id: 'c', group: 'Women', description: null, featured: false, mrp: 0, price: 0, photos: [],
    colours: [{ colour_id: null, name: '', hex: null, photos: [], sizes }] }) as Product;
  it('gives every price its own card with only its sizes', () => {
    const cards = cardsByPrice([top([size('a', 'S', 15500), size('b', 'L', 33500), size('c', 'L', 44500, false), size('d', 'M', 33500)])]);
    expect(cards.map((c) => [c.price, c.mrp, c.colour.sizes.map((z) => z.size).join(), c.anyInStock])).toEqual([[15500, 20500, 'S', true], [33500, 38500, 'L,M', true], [44500, 49500, 'L', false]]);
    expect(new Set(cards.map((c) => c.key)).size).toBe(3);
  });
  it('shows each design at the same price separately, with its own photo and sizes', () => {
    const p = top([size('a', 'L', 33500), size('b', 'XL', 33500), size('c', 'S', 33500), size('d', 'S', 15500)]); p.photos = ['all.jpg'];
    p.colours[0].item_photos = [{ path: '1.jpg', ids: ['a', 'b'], design: 1 }, { path: '2.jpg', ids: ['b'], design: 2 }];
    const show = () => cardsByPrice([p]).map((c) => [c.price, c.design, c.photo, c.colour.sizes.map((z) => z.size).join(), photosOf(c.colour, c.product).length]);
    expect(show()).toEqual([[15500, undefined, 'all.jpg', 'S', 1], [33500, 1, '1.jpg', 'L,XL', 1], [33500, 2, '2.jpg', 'XL', 1], [33500, 0, 'all.jpg', 'S', 1]]);
    p.colours[0].sizes[0].price = p.colours[0].sizes[1].price = 34500;   // price changed later: the photos stay with the items
    expect(show().slice(1)).toEqual([[33500, undefined, 'all.jpg', 'S', 1], [34500, 1, '1.jpg', 'L,XL', 1], [34500, 2, '2.jpg', 'XL', 1]]);
    expect(new Set(cardsByPrice([p]).map((c) => c.key)).size).toBe(4);
  });
  it('shows only the designs with photo, or everything with a common item, as the owner chose', () => {
    const p = top([size('a', 'L', 34500), size('b', 'XL', 34500), size('c', 'S', 34500), size('d', 'S', 15500)]);
    p.colours[0].item_photos = [{ path: 'all.jpg', ids: ['a', 'b', 'c'], design: -1 }, { path: '1.jpg', ids: ['a'], design: 1 }];
    const show = () => cardsByPrice(forWebsite([p])).map((c) => [c.price, c.design, c.photo, c.colour.sizes.map((z) => z.size).join()]);
    expect(show()).toEqual([[15500, undefined, null, 'S'], [34500, 1, '1.jpg', 'L'], [34500, 0, 'all.jpg', 'L,XL,S']]);
    for (const z of p.colours[0].sizes) if (z.price === 34500) z.only = true;
    expect(show()).toEqual([[15500, undefined, null, 'S'], [34500, 1, '1.jpg', 'L']]);
    p.colours[0].item_photos = [];                       // no design photo yet: that price is hidden
    expect(show()).toEqual([[15500, undefined, null, 'S']]);
    p.colours[0].sizes = p.colours[0].sizes.slice(0, 3);
    expect(show()).toEqual([]);
    for (const z of p.colours[0].sizes) z.only = false;  // one price, common photos only
    p.colours[0].item_photos = [{ path: 'all.jpg', ids: ['a', 'b', 'c'], design: -1 }];
    expect(show()).toEqual([[34500, 0, 'all.jpg', 'L,XL,S']]);
  });
  it('keeps two designs of one size as two lines in the bag', () => {
    const l = { variant_id: 'b', product_id: 'p', colour_id: null, name: 'Open Tops', colour: '', size: 'XL', price: 33500, mrp: 0, photo: null, qty: 1 };
    const cart = [{ ...l, design: 1 }, { ...l, design: 2 }, { ...l, design: 1 }].reduce(addLine, [] as CartLine[]);
    expect(cart.map((x) => [x.design, x.qty])).toEqual([[1, 2], [2, 1]]);
    expect(setQty(cart, 'b#2', 0).map((x) => x.design)).toEqual([1]);
  });
  it('keeps one card when there is one price, and shows a repeated size once, in stock first', () => {
    expect(cardsByPrice([top([size('a', 'S', 15500), size('b', 'M', 15500)])]).map((c) => c.key)).toEqual(['p:']);
    expect(cardsByPrice([top([size('a', 'S', 15500, false), size('b', 'S', 15500), size('c', 'S', 20000)])])[0].colour.sizes.map((z) => z.variant_id)).toEqual(['b']);
  });
});
