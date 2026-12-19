import { describe, expect, it } from 'vitest';
import { matchesItem, searchItems, sizeOptions, colourOptions } from './itemSearch';

const r = (sku: string, size: string, colour: string | null, name = 'Full Length Leggings', brand: string | null = 'Fly Feel', category = 'Leggings') =>
  ({ sku, barcode: sku, size, colour, product_name: name, brand, category });

const rows = [
  r('011', 'L', 'Black'), r('0011', 'XL', 'Black'), r('054', 'L', 'Red'),
  r('5001', 'Free', 'Red', 'Kanchi Silk Saree', 'SLN', 'Sarees'),
  r('801', '80', 'White', 'Cotton Bra', 'Jockey', 'Innerwear'),
];

describe('item search', () => {
  it('matches every word across name, colour and size', () => {
    expect(searchItems(rows, 'leggings black xl').map((x) => x.sku)).toEqual(['0011']);
    expect(searchItems(rows, 'red').map((x) => x.sku)).toEqual(['054', '5001']);
    expect(searchItems(rows, 'saree red').map((x) => x.sku)).toEqual(['5001']);
  });
  it('size L does not match XL', () => {
    expect(searchItems(rows, 'black l').map((x) => x.sku)).toEqual(['011']);
    expect(searchItems(rows, '80').map((x) => x.sku)).toEqual(['801']);
  });
  it('puts exact SKU first', () => {
    expect(searchItems(rows, '011')[0].sku).toBe('011');
    expect(matchesItem(rows[1], '0011')).toBe(true);
  });
  it('lists sizes in shop order and colours a-z', () => {
    expect(sizeOptions(rows)).toEqual(['Free', 'L', 'XL', '80']);
    expect(colourOptions(rows)).toEqual(['Black', 'Red', 'White']);
  });
});
