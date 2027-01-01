import { describe, expect, it } from 'vitest';
import { noStockAllowed, shortItems, shortText } from './stockGuard';

const line = (variant_id: string, qty: number) => ({ variant_id, sku: variant_id.toUpperCase(), qty });
describe('bill without stock', () => {
  it('is on until the owner switches it off', () => {
    expect(noStockAllowed(undefined)).toBe(true);
    expect(noStockAllowed({})).toBe(true);
    expect(noStockAllowed({ bill_without_stock: true })).toBe(true);
    expect(noStockAllowed({ bill_without_stock: false })).toBe(false);
  });
  it('finds items short of stock, adding up lines of the same item', () => {
    const stock = new Map([['a', 2], ['b', 0], ['c', -1]]);
    expect(shortItems([line('a', 2)], stock)).toEqual([]);
    expect(shortItems([line('a', 2), line('a', 1)], stock).map((s) => s.sku)).toEqual(['A']);
    expect(shortText(shortItems([line('b', 1), line('c', 1)], stock), 'left')).toBe('B (0 left), C (0 left)');
  });
  it('typed items are not checked', () => {
    expect(shortItems([{ ...line('x', 5), manual: { category_id: 'k' } }], new Map())).toEqual([]);
  });
  it('returns never need stock', () => {
    expect(shortItems([line('b', -1)], new Map())).toEqual([]);
    expect(shortItems([line('b', -1), line('b', 1)], new Map())).toEqual([]);
  });
});
