import { describe, expect, it } from 'vitest';
import { emptyRow, makeSku, rowFromSpeech, toSheet } from './quickEntry';
import { TEMPLATE_HEADERS } from './importParse';

describe('quick stock entry', () => {
  it('reads a spoken line', () => {
    expect(rowFromSpeech('Fly Feel leggings black XL 10 pieces MRP 280 cost 130')).toMatchObject({ name: 'Fly Feel Leggings', colour: 'Black', size: 'XL', qty: '10', mrp: '280', cost: '130' });
    expect(rowFromSpeech('பட்டு சேலை சிவப்பு மூணு எம்ஆர்பி 2500')).toMatchObject({ name: 'Silk Saree', colour: 'Red', qty: '3', mrp: '2500' });
  });
  it('makes unique SKUs', () => {
    const used = new Set<string>(['LEGFUL-BLA-XL']);
    expect(makeSku({ ...emptyRow(), name: 'Leggings Full', colour: 'Black', size: 'XL' }, used)).toBe('LEGFUL-BLA-XL-2');
    expect(makeSku({ ...emptyRow(), name: 'Cotton Kurti' }, used)).toBe('COTKUR');
  });
  it('builds a sheet with the template headers', () => {
    const s = toSheet([{ ...emptyRow(), name: 'A', sku: 'A1', mrp: '100', qty: '' }]);
    expect(s[0]).toEqual([...TEMPLATE_HEADERS]);
    expect(s[1][TEMPLATE_HEADERS.indexOf('Opening stock')]).toBe('0');
  });
});
