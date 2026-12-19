import { describe, expect, it } from 'vitest';
import { bestMatches, matchSupplier, score, typicalPrice } from './aiMatch';
import type { CatalogueRow } from './catalogue';

const r = (o: Partial<CatalogueRow>): CatalogueRow => ({
  variant_id: o.sku ?? 'v', sku: 'X', barcode: 'X', size: 'M', colour: null, colour_hex: null, colour_id: null, product_id: 'p', product_name: '',
  brand: null, category_id: 'c', category: '', mrp_paise: 0, price_paise: 0, hsn_code: null, tax_rule_id: null, reorder_level: 0, is_active: true, stock_qty: 0, ...o,
} as CatalogueRow);
const rows = [
  r({ sku: '01', product_name: 'Full Length Leggings', brand: 'Fly Feel', size: 'L', colour: 'Black', category: 'Leggings' }),
  r({ sku: '001', product_name: 'Full Length Leggings', brand: 'Fly Feel', size: 'XL', colour: 'Black', category: 'Leggings' }),
  r({ sku: 'K1', product_name: 'Cotton Kurti', brand: 'Aura', size: 'XL', colour: 'Red', category: 'Kurtis' }),
];

describe('matching what the AI read', () => {
  it('finds by SKU first', () => { expect(score({ text: 'anything', sku: '001' }, rows[1])).toBe(100); });
  it('uses words, size and colour', () => {
    const m = bestMatches({ text: 'Fly feel leggings full length', size: 'XL', colour: 'black' }, rows);
    expect(m.list[0].r.sku).toBe('001');
    expect(m.sure).toBe(true);
  });
  it('is not sure when two items fit equally', () => {
    expect(bestMatches({ text: 'leggings' }, rows).sure).toBe(false);
  });
  it('finds nothing for unrelated words', () => { expect(bestMatches({ text: 'silk saree' }, rows).list).toHaveLength(0); });
  it('suggests a typical price and matches suppliers', () => {
    expect(typicalPrice([r({ product_id: 'a', price_paise: 30000 }), r({ product_id: 'b', price_paise: 50000 }), r({ product_id: 'c', price_paise: 90000 })], 'c')).toBe(50000);
    const sup = [{ id: '1', name: 'Sri Murugan Textiles', gstin: '33ABCDE1234F1Z5' }, { id: '2', name: 'Fly Feel Garments', gstin: null }];
    expect(matchSupplier(sup, 'MURUGAN', '33abcde1234f1z5')?.id).toBe('1');
    expect(matchSupplier(sup, 'Fly Feel Garments Pvt', null)?.id).toBe('2');
    expect(matchSupplier(sup, 'Unknown', null)).toBeNull();
  });
});
