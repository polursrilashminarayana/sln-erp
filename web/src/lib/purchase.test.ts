import { describe, expect, it } from 'vitest';
import { averageCost, calcPurchase, costExGst, stateOfGstin } from './purchase';

describe('purchase entry', () => {
  it('Tamil Nadu supplier: CGST + SGST, freight spread into cost', () => {
    const p = calcPurchase([{ qty: 20, cost: 13000, gst_rate: 5 }, { qty: 2, cost: 1000000, gst_rate: 5 }], 30000, false);
    expect(p.lines.map((l) => [l.taxable, l.cgst, l.sgst, l.igst, l.other_alloc, l.landed])).toEqual([
      [260000, 6500, 6500, 0, 3451, 13173],
      [2000000, 50000, 50000, 0, 26549, 1013275],
    ]);
    expect(p).toMatchObject({ qty: 22, taxable: 2260000, cgst: 56500, sgst: 56500, igst: 0, other_charges: 30000, total: 2403000, net: 2403000, round_off: 0 });
  });

  it('other state supplier: IGST, round-off to the rupee', () => {
    const p = calcPurchase([{ qty: 3, cost: 12345, gst_rate: 5 }], 0, true);
    expect(p.lines[0]).toMatchObject({ taxable: 37035, igst: 1852, cgst: 0, sgst: 0, landed: 12345 });
    expect(p).toMatchObject({ total: 38887, net: 38900, round_off: 13 });
  });

  it('running average cost', () => {
    expect(averageCost(10, 13000, 20, 13173)).toBe(13115);
    expect(averageCost(0, 13000, 5, 12500)).toBe(12500);
    expect(averageCost(-2, 13000, 5, 12500)).toBe(12500);
    expect(averageCost(4, null, 5, 12500)).toBe(12500);
  });

  it('helpers', () => {
    expect(costExGst(13650, 5)).toBe(13000);
    expect(stateOfGstin('33ABCDE1234F1Z5')).toBe('33');
    expect(stateOfGstin('')).toBeNull();
  });
});
