import { describe, expect, it } from 'vitest';
import { arrange, fillSkus, guessCategory, multiRows, nextSkuNumber, parseMulti } from './multiAdd';

describe('many products at once', () => {
  it('reads the owner\'s example, both products on one line', () => {
    const p = parseMulti('open top price 215 , size : m -10 , l -20,xl-5, xxl - 2 , jeen pant price 325 size : 28 -1 , 30-2,36-7, 40-1');
    expect(p.map((x) => [x.name, x.price, x.sizes.map((s) => `${s.size}-${s.qty}`).join(' ')])).toEqual([
      ['Open Top', '215', 'M-10 L-20 XL-5 XXL-2'],
      ['Jeen Pant', '325', '28-1 30-2 36-7 40-1'],
    ]);
  });
  it('one product per line, with MRP and cost', () => {
    const p = parseMulti('Kurti mrp 499 price 450 cost 300 size S-2 M-3\nNighty ₹250 rate 250 free 6pcs');
    expect(p.map((x) => [x.name, x.mrp, x.price, x.cost, x.sizes.length])).toEqual([['Kurti', '499', '450', '300', 2], ['Nighty', '', '250', '', 1]]);
    expect(p[1].sizes[0]).toEqual({ size: 'FREE', qty: '6', sku: '' });
  });
  it('guesses the category from the garment word', () => {
    const cats = ['Women › Tops', 'Men › Jeans', 'Men › Pants', 'Women › Leggings'];
    expect(guessCategory('Open Top', cats)).toBe('Women › Tops');
    expect(guessCategory('Jeen Pant', cats)).toBe('Men › Pants');
    expect(guessCategory('Saree', cats)).toBe('');
  });
  it('fills free number SKUs and makes rows with each product\'s own price', () => {
    const used = new Set(['01', '0054', '1001', '1003']);
    expect(nextSkuNumber(used)).toBe(1004);
    const filled = fillSkus(parseMulti('top price 215 m 1 l 2 pant price 325 size 30 1'), 1001, used);
    const rows = multiRows(filled);
    expect(rows.map((r) => [r.name, r.size, r.sku, r.mrp, r.price, r.qty])).toEqual([
      ['Top', 'M', '1002', '215', '215', '1'], ['Top', 'L', '1004', '215', '215', '2'], ['Pant', '30', '1005', '325', '325', '1']]);
  });
});

describe('AI read → arranged', () => {
  it('cleans names, sizes and prices, merges repeats, sorts sizes, picks a category from the list', () => {
    const cats = ['Women › Tops', 'Men › Pants'];
    const r = arrange([], [
      { name: 'OPEN  TOP', price: '₹215', sizes: [{ size: 'xl', qty: 5 }, { size: 'm', qty: '10' }, { size: '2xl', qty: 2 }] },
      { name: 'jeen pant', category: 'pants', price: 325, sizes: [{ size: '36', qty: 7 }, { size: '28', qty: 1 }] },
      { name: 'Open Top', price: 215, sizes: [{ size: 'L', qty: 20 }, { size: 'M', qty: 1 }] },
      { name: '', sizes: [{ size: 'M', qty: 3 }] },
    ], cats);
    expect(r.map((p) => [p.name, p.category, p.price, p.sizes.map((s) => `${s.size}-${s.qty}`).join(' ')])).toEqual([
      ['Open Top', 'Women › Tops', '215', 'M-11 L-20 XL-5 XXL-2'],
      ['Jeen Pant', 'Men › Pants', '325', '28-1 36-7'],
    ]);
  });
});
