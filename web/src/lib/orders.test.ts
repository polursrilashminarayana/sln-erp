import { describe, expect, it } from 'vitest';
import { countCash, daysTo, fullBillNo, gstinOk, withAdvance } from './orders';
import { gstr1B2b, gstr1B2cs, gstr3b, type SaleLineG } from './accounts';

describe('advanced billing helpers', () => {
  it('checks the GSTIN check character', () => {
    expect(gstinOk('27AAPFU0939F1ZV')).toBe(true);
    expect(gstinOk(' 27aapfu0939f1zv ')).toBe(true);
    expect(gstinOk('27AAPFU0939F1ZW')).toBe(false);
    expect(gstinOk('27AAPFU0993F1ZV')).toBe(false);   // two digits swapped
  });
  it('completes a short bill number', () => {
    expect(fullBillNo('12', 'SLN/A/26-27/0045')).toBe('SLN/A/26-27/0012');
    expect(fullBillNo('sln/b/26-27/0003', 'SLN/A/26-27/0045')).toBe('SLN/B/26-27/0003');
    expect(fullBillNo('12', null)).toBe('12');
  });
  it('uses the advance first', () => {
    expect(withAdvance(200000, 70000, 'BK/1', 'cash')).toEqual([{ mode: 'advance', amount: 70000, ref: 'BK/1' }, { mode: 'cash', amount: 130000 }]);
    expect(withAdvance(50000, 70000, 'BK/1', 'cash')).toEqual([{ mode: 'advance', amount: 50000, ref: 'BK/1' }]);
    expect(withAdvance(50000, 0, null, 'upi')).toEqual([{ mode: 'upi', amount: 50000 }]);
  });
  it('counts notes and coins', () => {
    expect(countCash({ '500': 8, '100': 4, coins: 50 })).toBe(445000);
    expect(daysTo('2027-01-05', '2026-12-26')).toBe(10);
  });
  it('keeps business bills out of table 7 but inside 3B', () => {
    const l = (o: Partial<SaleLineG>): SaleLineG => ({ bill_no: 'A1', bill_status: 'final', counter: 'c', hsn_code: '5007', qty: 1, gst_rate: 5, taxable: 1000, cgst: 25, sgst: 25, line_total: 1050, ...o });
    const lines = [l({}), l({ bill_no: 'A2', buyer_gstin: '27AAPFU0939F1ZV', bill_total: 1050 }), l({ bill_no: 'A3', buyer_gstin: '27AAPFU0939F1ZV', qty: -1, taxable: -400, cgst: -10, sgst: -10, bill_total: -420, cn_no: 'CN/1' })];
    expect(gstr1B2cs(lines)[0].taxable).toBe(1000);
    const b = gstr1B2b(lines);
    expect(b.sales).toMatchObject([{ doc_no: 'A2', taxable: 1000, value: 1050 }]);
    expect(b.returns).toMatchObject([{ doc_no: 'CN/1', taxable: 400, cgst: 10, value: 420 }]);
    expect(gstr3b(lines, []).outward.taxable).toBe(1600);
  });
});
