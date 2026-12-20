import { describe, expect, it } from 'vitest';
import { parseRows, TEMPLATE_HEADERS } from './importParse';
import type { Masters } from './catalogue';

const masters: Masters = {
  brands: [], rules: [],
  sizeSets: [{ id: 'ss-leg', name: 'Leggings', sizes: ['L', 'XL', 'XXL'] }],
  colours: [{ id: 'c-b', name: 'Black', hex: '#111111', is_active: true }, { id: 'c-w', name: 'White', hex: '#ffffff', is_active: true }],
  categories: [
    { id: 'top', parent_id: null, name: 'Women Readymades', hsn_code: null, tax_rule_id: null, size_set_id: null, sort_order: 1, is_active: true },
    { id: 'leg', parent_id: 'top', name: 'Leggings', hsn_code: '6104', tax_rule_id: null, size_set_id: 'ss-leg', sort_order: 1, is_active: true },
  ],
};
const H = [...TEMPLATE_HEADERS];
const row = (o: Partial<Record<string, string | number>>) => H.map((h) => o[h] ?? '');

describe('bulk import', () => {
  it('groups rows into one product with its sizes and colours', () => {
    const r = parseRows([
      H,
      row({ Brand: 'Fly Feel', 'Product name': 'Full Length Leggings', Category: 'Leggings', Size: 'L', Colour: 'Black', SKU: '01', MRP: 280, 'Selling price': 220, Cost: 130, 'Opening stock': 5 }),
      row({ Brand: 'fly feel', 'Product name': 'full length leggings', Category: 'Women Readymades › Leggings', Size: 'XL', Colour: 'Black', SKU: '001', MRP: '280', 'Selling price': '220', 'Opening stock': 3 }),
      row({}),
    ], masters, new Set(), []);
    expect(r.problems).toEqual([]);
    expect(r.rowCount).toBe(2);
    expect(r.products).toHaveLength(1);
    expect(r.products[0].variants.map((v) => v.sku)).toEqual(['01', '001']);
    expect(r.products[0].mrp_paise).toBe(28000);
    expect(r.products[0].variants[0].cost_paise).toBe(13000);
  });

  it('reports problems by row number', () => {
    const r = parseRows([
      H,
      row({ 'Product name': 'A', Category: 'Leggings', SKU: '5', MRP: 100, 'Selling price': 150 }),
      row({ 'Product name': 'B', Category: 'Shoes', SKU: '6', MRP: 100, 'Selling price': 90 }),
      row({ 'Product name': 'C', Category: 'Leggings', SKU: '7', MRP: 100, 'Selling price': 90 }),
      row({ 'Product name': 'D', Category: 'Leggings', SKU: '7', MRP: 100, 'Selling price': 90 }),
      row({ 'Product name': 'E', Category: 'Leggings', SKU: '99', MRP: 100, 'Selling price': 90 }),
    ], masters, new Set(['99']), []);
    expect(r.problems).toEqual([
      { row: 2, message: 'Selling price is more than MRP' },
      { row: 3, message: 'Category "Shoes" not found' },
      { row: 5, message: 'SKU 7 repeats row 4' },
      { row: 6, message: 'SKU 99 already exists' },
    ]);
    expect(r.products.map((p) => p.name)).toEqual(['C']);
  });

  it('collects new colours, counts number SKUs, adds to an existing product', () => {
    const r = parseRows([
      H,
      row({ Brand: 'Fly Feel', 'Product name': 'Full Length Leggings', Category: 'Leggings', Size: 'L', Colour: 'Rani Pink', SKU: 54, MRP: 280, 'Selling price': 220 }),
    ], masters, new Set(), [{ product_id: 'p1', brand: 'Fly Feel', product_name: 'Full Length Leggings', category_id: 'leg' }]);
    expect(r.newColours).toEqual(['Rani Pink']);
    expect(r.numericSkus).toBe(1);
    expect(r.products[0].id).toBe('p1');
  });

  it('works out selling price from Discount % or Discount ₹', () => {
    const r = parseRows([
      H,
      row({ 'Product name': 'P1', Category: 'Leggings', SKU: 'A1', MRP: 280, 'Discount %': '21.43%' }),
      row({ 'Product name': 'P2', Category: 'Leggings', SKU: 'A2', MRP: 280, 'Discount ₹': 60 }),
      row({ 'Product name': 'P3', Category: 'Leggings', SKU: 'A3', MRP: 280 }),
      row({ 'Product name': 'P4', Category: 'Leggings', SKU: 'A4', MRP: 280, 'Discount %': 10, 'Selling price': 220 }),
      row({ 'Product name': 'P5', Category: 'Leggings', SKU: 'A5', MRP: 280, 'Discount ₹': 300 }),
      row({ 'Product name': 'P6', Category: 'Leggings', SKU: 'A6', MRP: 280, 'Discount %': 150 }),
    ], masters, new Set(), []);
    expect(r.products.map((p) => [p.name, p.price_paise])).toEqual([['P1', 22000], ['P2', 22000], ['P3', 28000]]);
    expect(r.problems).toEqual([
      { row: 5, message: 'Selling price ₹220 does not match the discount (₹252)' },
      { row: 6, message: 'Discount ₹ is more than MRP' },
      { row: 7, message: 'Discount % must be 0 to 100' },
    ]);
  });

  it('needs the key columns', () => {
    const r = parseRows([['Brand', 'SKU']], masters, new Set(), []);
    expect(r.problems.map((p) => p.message)).toContain('Column "Product name" is missing');
  });
});

describe('stock limits in bulk import', () => {
  it('reads Reorder at and Max stock, and checks max is not below min', () => {
    const r = parseRows([
      H,
      row({ 'Product name': 'A', Category: 'Leggings', Size: 'L', SKU: 'A1', MRP: 100, 'Reorder at': 3, 'Max stock': 15 }),
      row({ 'Product name': 'A', Category: 'Leggings', Size: 'XL', SKU: 'A2', MRP: 100, 'Reorder at': 3 }),
      row({ 'Product name': 'B', Category: 'Leggings', SKU: 'B1', MRP: 100, 'Reorder at': 5, 'Max stock': 2 }),
    ], masters, new Set(), []);
    expect(r.products[0].variants.map((v) => [v.reorder_level, v.max_stock])).toEqual([[3, 15], [3, null]]);
    expect(r.problems).toEqual([{ row: 4, message: 'Max stock is below Reorder at' }]);
  });

  it('keeps a different price per size in one product (XXL dearer)', () => {
    const leg = { Brand: 'Fly Feel', 'Product name': 'Full Length Leggings', Category: 'Leggings', Colour: 'Black' };
    const r = parseRows([
      H,
      row({ ...leg, Size: 'L', SKU: '01', MRP: 280, 'Selling price': 220, Cost: 130, 'Opening stock': 5 }),
      row({ ...leg, Size: 'XL', SKU: '001', MRP: 280, 'Selling price': 220, Cost: 130, 'Opening stock': 4 }),
      row({ ...leg, Size: 'XXL', SKU: '0001', MRP: 320, 'Selling price': 260, Cost: 150, 'Opening stock': 2 }),
    ], masters, new Set(), []);
    expect(r.problems).toEqual([]);
    const p = r.products[0];
    expect([p.mrp_paise, p.price_paise]).toEqual([28000, 22000]);
    expect(p.variants.map((v) => [v.sku, v.mrp_paise, v.price_paise, v.cost_paise])).toEqual([
      ['01', null, null, 13000], ['001', null, null, 13000], ['0001', 32000, 26000, 15000]]);
  });

  it('new size on an existing product keeps the product price; only a different price is stored on the item', () => {
    const leg = { Brand: 'Fly Feel', 'Product name': 'Full Length Leggings', Category: 'Leggings', Colour: 'White' };
    const r = parseRows([
      H,
      row({ ...leg, Size: 'XXL', SKU: '00002', MRP: 320, 'Selling price': 260 }),
      row({ ...leg, Size: 'L', SKU: '02', MRP: 280, 'Selling price': 220 }),
    ], masters, new Set(), [{ product_id: 'p1', brand: 'Fly Feel', product_name: 'Full Length Leggings', category_id: 'leg', base_mrp: 28000, base_price: 22000 }]);
    const p = r.products[0];
    expect([p.id, p.mrp_paise, p.price_paise]).toEqual(['p1', 28000, 22000]);
    expect(p.variants.map((v) => [v.sku, v.mrp_paise, v.price_paise])).toEqual([['00002', 32000, 26000], ['02', null, null]]);
  });
});
