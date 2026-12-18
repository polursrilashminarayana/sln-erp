import { describe, expect, it } from 'vitest';
import { addLine, areaFor, cardsOf, countdownParts, deliveryFee, itemsTotal, offPct, orderMessage, setQty, type CartLine, type Product } from './cart';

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
