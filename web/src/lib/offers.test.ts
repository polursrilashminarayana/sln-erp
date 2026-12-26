import { describe, expect, it } from 'vitest';
import { applyOffer, bestOffer, offerAmount, type CounterOffer } from './offers';
import { calcBill, type CartLine } from './billing';

const L = (v: string, price: number, qty: number): CartLine => ({ key: v, variant_id: v, sku: v, name: v, size: '', colour: null, hsn: null, mrp: 200000, list_price: price, unit_price: price, qty, rule: null });
const O = (o: Partial<CounterOffer>): CounterOffer => ({ id: 'o', title: 'x', kind: 'percent', value: 0, buy_qty: 0, get_qty: 0, min_amount: 0, category_ids: [], starts_on: null, ends_on: null, is_active: true, ...o });
const cat = (v: string) => (v.startsWith('s') ? 'saree' : 'leg');

describe('counter offers', () => {
  it('percent, flat, buy-get (cheapest free) and bundle', () => {
    expect(offerAmount(O({ value: 10 }), [L('a', 22000, 3)], cat)).toBe(6600);
    expect(offerAmount(O({ kind: 'flat', value: 20000, min_amount: 200000 }), [L('a', 22000, 3)], cat)).toBe(0);
    expect(offerAmount(O({ kind: 'buy_get', buy_qty: 2, get_qty: 1 }), [L('a', 22000, 2), L('b', 15000, 2)], cat)).toBe(15000);
    expect(offerAmount(O({ kind: 'bundle', buy_qty: 3, value: 60000 }), [L('a', 22000, 4), L('b', 15000, 1)], cat)).toBe(6000);
    expect(offerAmount(O({ kind: 'bundle', buy_qty: 2, value: 99900 }), [L('a', 22000, 2)], cat)).toBe(0);
  });
  it('only touches its category and never returned pieces', () => {
    expect(offerAmount(O({ value: 10, category_ids: ['saree'] }), [L('s1', 100000, 1), L('a', 22000, 1), L('s2', 50000, -1)], cat)).toBe(10000);
  });
  it('picks the best running offer', () => {
    const b = bestOffer([O({ id: '1', value: 10 }), O({ id: '2', value: 20 }), O({ id: '3', value: 50, ends_on: '2026-12-01' })], [L('a', 10000, 1)], cat, '2026-12-26');
    expect(b).toMatchObject({ offer: { id: '2' }, amount: 2000 });
  });
  it('shares every paisa and leaves the cashier limit free', () => {
    const cart = [L('a', 22000, 3), L('b', 15100, 2), L('s', 99900, 1)];
    for (const amount of [1, 7, 15100, 33333, 66600]) {
      const out = applyOffer(cart, O({ kind: 'flat', value: amount }), amount, cat);
      expect(out.reduce((a, l) => a + l.qty * (l.offer_disc ?? 0), 0)).toBe(amount);
      expect(out.reduce((a, l) => a + l.qty, 0)).toBe(6);
      expect(out.every((l) => l.unit_price >= 0)).toBe(true);
      expect(calcBill(out, 0).extra_discount_pct).toBe(0);
    }
  });
});
