import { describe, expect, it } from 'vitest';
import type { CartLine, Product } from '../shop/cart';
import { checkCart, deliveryDates, rememberAddress, toggleIn } from './extras';

const line = (o: Partial<CartLine>): CartLine => ({ variant_id: 'v1', product_id: 'p', colour_id: null, name: 'Top', colour: '', size: 'L', price: 100, mrp: 150, photo: null, qty: 2, ...o });
const product = (price: number, in_stock: boolean) => [{ id: 'p', colours: [{ sizes: [{ variant_id: 'v1', size: 'L', sku: '1', mrp: 150, price, in_stock }] }] }] as unknown as Product[];

describe('delivery dates', () => {
  it('adds a packing day and skips Sunday', () => {
    const r = deliveryDates('2–4 days', new Date(2026, 11, 26))!;   // Saturday
    expect(r.map((d) => d.getDate())).toEqual([30, 1]);
  });
  it('one number, or none', () => {
    expect(deliveryDates('3 days', new Date(2026, 11, 21))!.map((d) => d.getDate())).toEqual([25, 25]);
    expect(deliveryDates('soon')).toBeNull(); expect(deliveryDates(undefined)).toBeNull();
  });
});
describe('checkCart', () => {
  it('keeps a good line as it is', () => { const c = [line({})]; const r = checkCart(c, product(100, true)); expect(r.cart[0]).toBe(c[0]); expect(r.gone).toEqual([]); });
  it('takes the new price and remembers the old', () => { const r = checkCart([line({})], product(120, true)); expect(r.cart[0].price).toBe(120); expect(r.changed).toEqual({ v1: 100 }); });
  it('finds sold-out and removed items', () => { expect(checkCart([line({})], product(100, false)).gone).toEqual(['v1']); expect(checkCart([line({})], []).gone).toEqual(['v1']); });
});
it('compare holds four', () => { expect(toggleIn(['a', 'b', 'c', 'd'], 'e')).toHaveLength(4); expect(toggleIn(['a', 'b'], 'a')).toEqual(['b']); });
it('the same address is kept once, newest first', () => {
  const a = { name: 'Mala', mobile: '1', address: '1 Main St', city: 'Polur', pincode: '606803' };
  expect(rememberAddress([a], { ...a, address: '1  main st ', mobile: '2' })).toEqual([{ ...a, address: '1  main st ', mobile: '2' }]);
  expect(rememberAddress([a], { ...a, address: ' ' })).toEqual([a]);
});
