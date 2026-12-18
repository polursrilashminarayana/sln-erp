import { describe, expect, it } from 'vitest';
import { balanceDue, calcBill, changeDue, upiLink, type CartLine } from './billing';
import type { TaxRule } from './gst';

const garments: TaxRule = { rate_low: 5, rate_high: 18, threshold_paise: 250000 };
const fabric: TaxRule = { rate_low: 5, rate_high: null, threshold_paise: null };
const line = (o: Partial<CartLine>): CartLine => ({
  key: Math.random().toString(), variant_id: 'v', sku: 'T01', name: 'Fly Feel TEST Leggings', size: 'L', colour: 'Black', hsn: '6104',
  mrp: 28000, list_price: 22000, unit_price: 22000, qty: 1, rule: garments, ...o,
});

describe('bill maths matches the database', () => {
  it('2 leggings + silk saree, ₹100 bill discount (same numbers as create_sale test)', () => {
    const b = calcBill([
      line({ qty: 2 }),
      line({ sku: 'T5001', hsn: '5007', mrp: 1450000, list_price: 1250000, unit_price: 1250000, qty: 1, rule: fabric }),
    ], 10000);
    expect(b.lines.map((l) => [l.bill_disc, l.line_total, l.gst_rate, l.taxable, l.cgst, l.sgst])).toEqual([
      [340, 43660, 5, 41581, 1039, 1040],
      [9660, 1240340, 5, 1181276, 29532, 29532],
    ]);
    expect(b).toMatchObject({ net: 1284000, round_off: 0, taxable: 1222857, cgst: 30571, sgst: 30572, items_qty: 3 });
    expect(b.saved).toBe(28000 * 2 + 1450000 - 1284000);
  });

  it('exchange: return worth more than new items -> negative (credit note)', () => {
    const b = calcBill([line({ qty: -1 })], 0);
    expect(b.net).toBe(-22000);
    expect(b.lines[0]).toMatchObject({ taxable: -20952, cgst: -524, sgst: -524 });
  });

  it('exchange with a dearer item: pay only the difference', () => {
    const b = calcBill([line({ qty: -1 }), line({ sku: 'K1', mrp: 99900, list_price: 89900, unit_price: 89900, qty: 1 })], 0);
    expect(b.net).toBe(67900);
  });

  it('round-off to the rupee', () => {
    const b = calcBill([line({ unit_price: 21950, list_price: 21950 })], 0);
    expect(b).toMatchObject({ total: 21950, net: 22000, round_off: 50 });
  });

  it('a big bill discount can move a ₹2,700 piece from 18% down to 5%', () => {
    const b = calcBill([line({ mrp: 300000, list_price: 270000, unit_price: 270000 })], 30000);
    expect(b.lines[0].gst_rate).toBe(5);
    expect(calcBill([line({ mrp: 300000, list_price: 300000, unit_price: 300000 })], 0).lines[0].gst_rate).toBe(18);
  });

  it('cashier discount % below catalogue price', () => {
    expect(calcBill([line({ unit_price: 18000 })], 0).extra_discount_pct).toBeCloseTo(18.18, 1);
    expect(calcBill([line({ qty: 2 })], 2200).extra_discount_pct).toBeCloseTo(5, 5);
  });
});

describe('payments', () => {
  it('balance and change', () => {
    expect(balanceDue(1284000, [{ mode: 'cash', amount: 284000 }])).toBe(1000000);
    expect(changeDue(22000, 50000)).toBe(28000);
    expect(changeDue(22000, 20000)).toBe(0);
  });
  it('UPI QR link', () => {
    expect(upiLink('sln@okaxis', 'Sri Lashmi Narayana', 22000, 'SLN/A/26-27/0001'))
      .toBe('upi://pay?pa=sln@okaxis&pn=Sri%20Lashmi%20Narayana&am=220.00&cu=INR&tn=SLN%2FA%2F26-27%2F0001');
  });
});
