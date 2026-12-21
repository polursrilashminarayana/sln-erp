import { describe, expect, it } from 'vitest';
import { applyRules, arrange, fillSkus, guessCategory, parseRule, ruleText, ruleValue, skuByPrice, multiRows, nextSkuNumber, parseMulti } from './multiAdd';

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

describe('brand, product, SKU, size', () => {
  it('reads brand, product, size-pieces-SKU', () => {
    const p = parseMulti('brand fly feel product open top price 215 size m-10-101, l-20-0102 xl 5 sku 103', [], ['Fly Feel']);
    expect(p.map((x) => [x.brand, x.name, x.sizes.map((s) => `${s.sku}:${s.size}-${s.qty}`).join(' ')])).toEqual([['Fly Feel', 'Open Top', '101:M-10 0102:L-20 103:XL-5']]);
  });
  it('finds a brand you already have at the start of the name; no brand stays empty', () => {
    const p = parseMulti('fly feel leggings price 220 l-5\njeen pant price 325 size 28-1\nbrand zara kurti price 400 m 2', [], ['Fly Feel']);
    expect(p.map((x) => [x.brand, x.name])).toEqual([['Fly Feel', 'Leggings'], ['', 'Jeen Pant'], ['Zara', 'Kurti']]);
  });
  it('AI result keeps the SKU per size and the shop\'s brand spelling', () => {
    const r = arrange([], [{ brand: 'FLY FEEL', name: 'open top', price: 215, sizes: [{ size: 'm', qty: 10, sku: '0101' }, { size: 'l', qty: 2, sku: '' }] }], [], ['Fly Feel']);
    expect(r[0].brand).toBe('Fly Feel');
    expect(r[0].sizes).toEqual([{ size: 'M', qty: '10', sku: '0101' }, { size: 'L', qty: '2', sku: '' }]);
  });
});

describe('one size, several SKUs', () => {
  it('L 335-1, 445-2 = two items in size L', () => {
    const p = parseMulti('open top price 215 L 335-1, 445-2 xl 501-3 xxl-2\njeen pant price 325 size 28-1, 30-2 36: 710-4, 711-1\nkurti price 400 m sku 0901-2');
    expect(p.map((x) => [x.name, x.sizes.map((s) => `${s.size}:${s.sku || '-'}:${s.qty}`).join(' ')])).toEqual([
      ['Open Top', 'L:335:1 L:445:2 XL:501:3 XXL:-:2'],
      ['Jeen Pant', '28:-:1 30:-:2 36:710:4 36:711:1'],
      ['Kurti', 'M:0901:2'],
    ]);
  });
  it('AI result keeps two SKUs of the same size apart', () => {
    const r = arrange([], [{ name: 'top', price: 215, sizes: [{ size: 'L', qty: 1, sku: '335' }, { size: 'L', qty: 2, sku: '445' }, { size: 'L', qty: 1, sku: '335' }] }], []);
    expect(r[0].sizes).toEqual([{ size: 'L', qty: '2', sku: '335' }, { size: 'L', qty: '2', sku: '445' }]);
  });
});

describe('price rules', () => {
  const sizes = ['S', 'M', 'L', 'XL', 'XXL', '28', '30', '36'];
  it('reads rules typed in plain words', () => {
    expect(parseRule('fix 215 price is mrp 265, cost is 125 for all size', sizes)).toEqual({ price: '215', mrp: '265', cost: '125', sizes: [], product: '' });
    expect(parseRule('215 → mrp 285 cost 140 for xl, xxl', sizes)).toEqual({ price: '215', mrp: '285', cost: '140', sizes: ['XL', 'XXL'], product: '' });
    expect(parseRule('jeen pant price 325 mrp 399 cost 240 size 36', sizes)).toEqual({ price: '325', mrp: '399', cost: '240', sizes: ['36'], product: 'jeen pant' });
    expect(parseRule('price 215', sizes)).toBeNull();
  });
  it('applies by selling price; size rules win; other prices untouched', () => {
    const list = parseMulti('open top price 215 m-10 l-20 xxl-2\nkurti price 215 m 1\njeen pant price 325 size 28-1 36-7', sizes);
    const r = applyRules(list, [parseRule('215 price mrp 265 cost 125', sizes)!, parseRule('215 mrp 285 cost 140 for xxl', sizes)!, parseRule('jeen pant 325 mrp 399 cost 240', sizes)!]);
    expect(r.map((p) => [p.name, p.mrp, p.cost, p.sizes.map((s) => `${s.size}${s.mrp ? `/${s.mrp}/${s.cost}` : ''}`).join(' ')])).toEqual([
      ['Open Top', '265', '125', 'M L XXL/285/140'], ['Kurti', '265', '125', 'M'], ['Jeen Pant', '399', '240', '28 36']]);
    const rows = multiRows(r.map((p) => ({ ...p, sizes: p.sizes.map((s) => ({ ...s, sku: '1' })) })));
    expect(rows.filter((x) => x.name === 'Open Top').map((x) => [x.size, x.mrp, x.price, x.cost])).toEqual([
      ['M', '265', '215', '125'], ['L', '265', '215', '125'], ['XXL', '285', '215', '140']]);
  });
});

describe('percentage rules', () => {
  it('reads 215*15% and 215/55% as markup and back-calculated cost', () => {
    const r = parseRule('215 mrp is 215*15% , cost is 215/55%')!;
    expect(r).toEqual({ price: '215', mrp: '*15%', cost: '/55%', sizes: [], product: '' });
    expect([ruleValue(r.mrp, 215), ruleValue(r.cost, 215)]).toEqual(['247', '139']);
    expect(ruleText(r)).toBe('₹215 → MRP +15% = 247, cost ÷1.55 = 139 · all sizes');
  });
  it('55% of, less 40%, and any-price rules; an exact price rule wins', () => {
    expect(ruleValue('55%', 200)).toBe('110');
    expect(ruleValue('-40%', 200)).toBe('120');
    const any = parseRule('all prices mrp +15% cost /55%')!;
    expect(any.price).toBe('');
    const list = parseMulti('top price 215 m 1\nkurti price 400 m 1');
    const out = applyRules(list, [any, parseRule('215 mrp 265 cost 125')!]);
    expect(out.map((p) => [p.name, p.mrp, p.cost])).toEqual([['Top', '265', '125'], ['Kurti', '460', '258']]);
  });
});

describe('round off', () => {
  it('rounds % amounts to ₹1, ₹5, ₹10 or up to …9', () => {
    expect(['1', '5', '10', '9'].map((m) => ruleValue('+15%', 215, m as never))).toEqual(['247', '245', '250', '249']);
    expect(ruleValue('/55%', 215, '5')).toBe('140');
    expect(ruleValue('265', 215, '10')).toBe('265');   // typed rupees stay as typed
    expect(ruleValue('+10%', 200, '9')).toBe('229');  // 220 → 229
  });
});

describe('one size, several prices', () => {
  it('"sku optl for L size 335-1, 445-2" = L ₹335 ×1, L ₹445 ×2, each its own item', () => {
    const p = skuByPrice(parseMulti('open tops sku optl for L size 335-1, 445-2 sku optm m 335-3'));
    expect(p.map((x) => [x.name, x.price, x.sizes.map((s) => `${s.sku}:${s.size}:₹${s.price}:${s.qty}`).join(' ')])).toEqual([
      ['Open Tops', '', 'OPTL335:L:₹335:1 OPTL445:L:₹445:2 OPTM:M:₹335:3']]);
    const rows = multiRows(p);
    expect(rows.map((r) => [r.sku, r.size, r.price, r.mrp, r.qty])).toEqual([['OPTL335', 'L', '335', '335', '1'], ['OPTL445', 'L', '445', '445', '2'], ['OPTM', 'M', '335', '335', '3']]);
  });
  it('no product price, no code: L 335-1 = price too; with a product price it stays an SKU', () => {
    expect(parseMulti('tops L 335-1, 445-2')[0].sizes.map((s) => [s.price, s.sku, s.qty])).toEqual([['335', '', '1'], ['445', '', '2']]);
    expect(parseMulti('top price 215 L 335-1')[0].sizes.map((s) => [s.price, s.sku])).toEqual([[undefined, '335']]);
  });
  it('AI lines with different prices are never added together; rules use each line\'s price', () => {
    const r = arrange([], [{ name: 'open tops', sizes: [{ size: 'L', sku: 'OPTL', price: 335, qty: 1 }, { size: 'L', sku: 'OPTL', price: 445, qty: 2 }, { size: 'L', sku: 'OPTL', price: 335, qty: 1 }] }], []);
    const out = skuByPrice(applyRules(r, [parseRule('all prices mrp +10% cost /50%')!]));
    expect(out[0].sizes.map((s) => [s.sku, s.price, s.qty, s.mrp, s.cost])).toEqual([['OPTL335', '335', '2', '369', '223'], ['OPTL445', '445', '2', '490', '297']]);
  });
});
