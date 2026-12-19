import { describe, expect, it } from 'vitest';
import type { Card } from '../shop/cart';
import { forYou } from './forYou';

const card = (id: string, cat: string, group: string, colour: string, price: number, stock = true): Card => ({
  key: `${id}:${colour}`, photo: null, price, mrp: price, anyInStock: stock,
  product: { id, name: id, brand: null, category: cat, category_id: cat, group, description: null, featured: false, mrp: price, price, photos: [], colours: [] },
  colour: { colour_id: colour, name: colour, hex: null, photos: [], sizes: [] },
});

describe('picked for you', () => {
  const cards = [card('a', 'Silk Sarees', 'Sarees', 'Green', 900000), card('b', 'Silk Sarees', 'Sarees', 'Maroon', 1000000), card('c', 'Leggings', 'Women', 'Black', 22000),
    card('d', 'Silk Sarees', 'Sarees', 'Green', 950000, false), card('e', 'Cotton Sarees', 'Sarees', 'Green', 120000)];
  it('is empty with no history', () => expect(forYou(cards, [], [])).toEqual([]));
  it('prefers same category, colour and price; never the viewed item; in stock first', () => {
    const r = forYou(cards, ['a'], []).map((c) => c.product.id);
    expect(r[0]).toBe('b'); expect(r).not.toContain('a'); expect(r.indexOf('d')).toBeGreaterThan(r.indexOf('c'));
  });
});
