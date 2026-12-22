import { describe, expect, it } from 'vitest';
import { addLine, areaFor, cardsByPrice, cardsOf, countdownParts, deliveryFee, itemsTotal, offPct, orderMessage, setQty, type CartLine, type Product } from './cart';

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
  it('keeps one card when there is one price, and shows a repeated size once, in stock first', () => {
    expect(cardsByPrice([top([size('a', 'S', 15500), size('b', 'M', 15500)])]).map((c) => c.key)).toEqual(['p:']);
    expect(cardsByPrice([top([size('a', 'S', 15500, false), size('b', 'S', 15500), size('c', 'S', 20000)])])[0].colour.sizes.map((z) => z.variant_id)).toEqual(['b']);
  });
});
