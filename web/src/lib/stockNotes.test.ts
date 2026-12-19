import { describe, expect, it } from 'vitest';
import { parseStockNotes, missingToZero } from './stockNotes';

let n = 0;
const r = (product_id: string, name: string, size: string, colour: string, sku: string) =>
  ({ variant_id: `v${n++}`, sku, size, colour, product_id, product_name: name, brand: 'Fly Feel', category: 'Leggings', stock_qty: 7 });
const rows = ['Black', 'Ice Green', 'Red'].flatMap((c, ci) => ['L', 'XL', 'XXL'].map((s, si) =>
  r('ank', 'Ankle Length Leggings', s, c, `${'1'.repeat(si + 1)}${ci}`)))
  .concat([r('full', 'Full Length Leggings', 'L', 'Black', '01'), r('full', 'Full Length Leggings', 'XL', 'Black', '001')]);
const out = (text: string) => parseStockNotes(text, rows).hits.map((h) => `${h.row.product_id} ${h.row.colour} ${h.row.size}=${h.qty}`);

describe('stock notes', () => {
  it('reads "21 is L, 22 is XL, 0 is XXL"', () => {
    expect(out('Ankle length black colour 21 is l , 22 is xl , 0 is xxl')).toEqual(['ank Black L=21', 'ank Black XL=22', 'ank Black XXL=0']);
  });
  it('reads size-number pairs and plain numbers in size order', () => {
    expect(out('ankle length red L 5 XL-3')).toEqual(['ank Red L=5', 'ank Red XL=3']);
    expect(out('ankle length\nblack 21 22 0\nice green 1 2 3')).toEqual(
      ['ank Black L=21', 'ank Black XL=22', 'ank Black XXL=0', 'ank Ice Green L=1', 'ank Ice Green XL=2', 'ank Ice Green XXL=3']);
  });
  it('leaves colours that are not written alone', () => {
    expect(out('ankle length black 21 22 0').some((x) => x.includes('Ice Green'))).toBe(false);
  });
  it('says when a line is unclear', () => {
    const p = parseStockNotes('black 5 6\nsaree pink 3', rows).problems.map((x) => x.why);
    expect(p).toEqual(['manyItems', 'noItem']);
  });
  it('fills 0 for sizes and colours of that product not written', () => {
    const { hits } = parseStockNotes('ankle length black 21 is L, 22 is XL', rows);
    expect(missingToZero(hits, rows).map((x) => `${x.colour} ${x.size}`)).toEqual(
      ['Black XXL', 'Ice Green L', 'Ice Green XL', 'Ice Green XXL', 'Red L', 'Red XL', 'Red XXL']);
  });
});
