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

import { tidyRows, rowIssues, normSize } from './quickEntry';
describe('tidy and check', () => {
  const cats = ['Women › Kurtis', 'Leggings'];
  it('normalises and sorts', () => {
    const r = tidyRows([
      { ...emptyRow(), name: 'rayon kurti', category: 'kurti', size: '2xl', colour: 'rama green', mrp: '₹1,299', qty: '3' },
      { ...emptyRow(), name: 'Rayon Kurti', category: 'Kurtis', size: 'm', colour: 'Rama Green', mrp: '1299', qty: '2' },
      { ...emptyRow(), name: 'leggings', category: 'leggings', size: 'free size', mrp: '280', qty: '4.0' },
    ], cats, ['Rama Green']);
    expect(r.map((x) => `${x.name}/${x.size}`)).toEqual(['Leggings/FREE', 'Rayon Kurti/M', 'Rayon Kurti/XXL']);
    expect(r[2]).toMatchObject({ category: 'Women › Kurtis', colour: 'Rama Green', mrp: '1299' });
    expect(r[0].qty).toBe('4');
    expect(normSize('5 yrs')).toBe('5Y');
  });
  it('flags problems', () => {
    expect(rowIssues({ ...emptyRow(), name: 'A', category: 'Leggings', mrp: '200', price: '250', cost: '260', qty: '0' }, cats, []))
      .toEqual(['noSku', 'priceOverMrp', 'costOverPrice', 'noQty']);
    expect(rowIssues({ ...emptyRow(), sku: '7', name: 'A', category: 'x', qty: '1' }, cats, [])).toEqual(['noCategory', 'noMrp']);
    expect(rowFromSpeech('SKU 1045 cotton nighty red XL 5 pieces MRP 350')).toMatchObject({ sku: '1045', name: 'Cotton Nighty', size: 'XL', qty: '5', mrp: '350' });
    expect(rowFromSpeech('கோடு 220 பட்டு சேலை').sku).toBe('220');
    expect(rowFromSpeech('card 54 leggings XL 3')).toMatchObject({ card: '54', size: 'XL', qty: '3' });
  });
  it('reads blouse lining lengths', () => {
    expect(['80 cm', '1 mtr', '1 Meter', '80cms', '1m'].map(normSize)).toEqual(['80CM', '1M', '1M', '80CM', '1M']);
  });
});
