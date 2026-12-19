import { describe, expect, it } from 'vitest';
import { buildCards, daysLeft, level, sortSizes, type HubRow } from './stockHub';

const row = (p: Partial<HubRow>): HubRow => ({
  variant_id: p.sku ?? 'v', sku: '1', size: 'L', colour: 'Black', colour_hex: null, product_id: 'p1', product_name: 'Leggings',
  brand: 'Fly Feel', category: 'Leggings', price_paise: 22000, reorder_level: 2, stock_qty: 5, cost_paise: 13000, ...p,
});

describe('stock hub', () => {
  it('orders sizes like a garment shop', () => {
    expect(sortSizes(['XXL', 'L', 'XL', 'M'])).toEqual(['M', 'L', 'XL', 'XXL']);
    expect(sortSizes(['32', '28', '30'])).toEqual(['28', '30', '32']);
    expect(sortSizes(['L', 'XL', 'FREE'], ['XL', 'L'])).toEqual(['XL', 'L', 'FREE']);
  });
  it('gives each item a stock level', () => {
    expect(level(0, 2)).toBe('out');
    expect(level(2, 2)).toBe('low');
    expect(level(5, 2)).toBe('ok');
    expect(level(9, 2, 6)).toBe('over');
  });
  it('builds one card per product with a size × colour grid', () => {
    const cards = buildCards([
      row({ sku: '01', size: 'L', colour: 'Black', stock_qty: 3 }),
      row({ sku: '001', size: 'XL', colour: 'Black', stock_qty: 0 }),
      row({ sku: '02', size: 'L', colour: 'White', stock_qty: 1 }),
    ], new Map([['01', 4]]), new Map(), new Map());
    expect(cards).toHaveLength(1);
    const c = cards[0];
    expect(c.sizes).toEqual(['L', 'XL']);
    expect(c.colours.map((x) => x.name).sort()).toEqual(['Black', 'White']);
    expect(c.pieces).toBe(4);
    expect(c.value).toBe(4 * 13000);
    expect(c.out).toBe(1);
    expect(c.low).toBe(1);
    expect(c.sold).toBe(4);
    expect(c.cells.get('L|Black')?.row.stock_qty).toBe(3);
  });
  it('works out days of stock left', () => {
    expect(daysLeft(30, 30)).toBe(30);
    expect(daysLeft(10, 0)).toBeNull();
  });
});
