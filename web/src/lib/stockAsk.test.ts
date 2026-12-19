import { describe, expect, it } from 'vitest';
import { findStock, matches, status, type Card, type StockRow } from './stockAsk';

const row = (o: Partial<StockRow>): StockRow => ({
  sku: '01', brand: 'Fly Feel', product_name: 'Full Length', category: 'Leggings', size: 'L', colour: 'White', colour_id: 'c1',
  stock_qty: 10, reorder_level: 5, price_paise: 22000, mrp_paise: 28000, cost_paise: 13000, ...o,
});
const rows: StockRow[] = [
  row({ sku: '01' }),
  row({ sku: '001', size: 'XL', stock_qty: 3 }),
  row({ sku: '0019', size: 'XL', colour: 'Half White', colour_id: 'c19', stock_qty: 0 }),
  row({ sku: '054', colour: 'Black', colour_id: 'c54', stock_qty: 7 }),
  row({ sku: '501', brand: 'VLF', product_name: 'Palazzo', category: 'Pants', size: 'XL', colour: 'Black', colour_id: 'c54', stock_qty: 4, price_paise: 29500, cost_paise: 19500 }),
  row({ sku: '900', brand: 'VLX', product_name: 'Dupatta', category: 'Dupatta', size: '', colour: 'Red', colour_id: 'r', stock_qty: 30, price_paise: 10000 }),
];
const cards: Card[] = [{ brand: 'Fly Feel', card_no: '1', colour_id: 'c1' }, { brand: 'Fly Feel', card_no: '19', colour_id: 'c19' }, { brand: 'Fly Feel', card_no: '54', colour_id: 'c54' }];

describe('stock search', () => {
  it('status uses the reorder level', () => {
    expect(status({ stock_qty: 0, reorder_level: 5 })).toBe('Out of stock');
    expect(status({ stock_qty: 5, reorder_level: 5 })).toBe('Low');
    expect(status({ stock_qty: 6, reorder_level: 5 })).toBe('OK');
  });
  it('size words match the size exactly', () => {
    expect(matches(rows[0], '1', 'full length l')).toBe(true);
    expect(matches(rows[1], '1', 'full length l')).toBe(false);
  });
  it('finds by colour card number, with or without leading zeros', () => {
    expect(findStock(rows, cards, 'full length 019').items.map((i) => i.sku)).toEqual(['0019']);
    expect(findStock(rows, cards, '54').items.map((i) => i.sku)).toEqual(['054']);
  });
  it('finds by SKU and by words', () => {
    expect(findStock(rows, cards, '0019').matched_items).toBe(1);
    expect(findStock(rows, cards, 'palazzo xl').items[0].sku).toBe('501');
    expect(findStock(rows, cards, 'black').matched_items).toBe(2);
  });
  it('gives product-wise totals for the whole shop', () => {
    const r = findStock(rows, cards);
    expect(r.products.map((p) => p.product)).toEqual(['Full Length', 'Palazzo', 'Dupatta']);
    const fl = r.products[0];
    expect(fl).toMatchObject({ items: 4, pieces: 20, by_size: 'L 17 · XL 3', low: 1, out_of_stock: 1, price: 220, value_cost: 2600 });
    expect(r.products[2].by_size).toBe('Free size 30');
    expect(r.total_pieces).toBe(54);
  });
  it('lists only low or out items and hides cost when asked', () => {
    expect(findStock(rows, cards, '', 'out').items.map((i) => i.sku)).toEqual(['0019']);
    expect(findStock(rows, cards, '', 'low').items.map((i) => i.sku)).toEqual(['001', '501']);
    expect(findStock(rows, cards, '', 'all', 60, false).products[0]).not.toHaveProperty('value_cost');
  });
  it('cuts long item lists', () => {
    const r = findStock(rows, cards, '', 'all', 2);
    expect(r.items).toHaveLength(2);
    expect(r.more_items_not_listed).toBe(4);
  });
});
