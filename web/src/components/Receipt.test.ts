import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { billText, GOOGLE_REVIEW_URL, type ShopInfo } from './Receipt';
import type { LocalBill } from '../lib/offline';
import { calcBill, type CartLine } from '../lib/billing';

(globalThis as { location?: unknown }).location = { origin: 'https://polursrilashminarayana.github.io', pathname: '/sln-erp/' };
const shop: ShopInfo = { name: 'Sri Lashmi Narayana', tagline: 'Silks & Readymades', address: 'No 41 A, Chindhatharipettai St, Polur', district: null, pincode: '606803',
  phone: '8072558985, 9943048759', gstin: '33JSWPS0748Q1ZG', bill_terms: 'Exchange only. No cash refund. Prices include GST.' };
const rule = { rate_low: 5, rate_high: 18, threshold_paise: 250000 } as never;
const line = (name: string, unit: number, mrp: number, qty: number): CartLine => ({ key: name, variant_id: name, sku: name, name, size: 'XL', colour: null, hsn: '6204', mrp, list_price: unit, unit_price: unit, qty, rule });
const bill = (cart: CartLine[], disc = 0, o: Partial<LocalBill> = {}): LocalBill => {
  const calc = calcBill(cart, disc);
  return { client_uuid: '00000000-0000-4000-8000-000000000001', bill_no: 'SLN/A/26-27/0002', local_bill_no: '', status: 'synced', calc, staff_name: 'Priya', counter_name: 'Counter A', cashier_name: '', created_at: '',
    points_earned: 11, points_balance: 18, payload: { client_uuid: '', counter_id: '', bill_no: '', billed_at: '2026-12-27T05:30:00Z', staff_id: '', customer: { mobile: '9000000000', name: 'Meena' }, lines: [], bill_discount_paise: disc, payments: [{ mode: 'upi', amount: calc.net }] }, ...o } as LocalBill;
};
describe('WhatsApp bill', () => {
  it('has straight columns, the card and the Google review link', () => {
    const t = billText(bill([line('Pranjul Churidar Set', 76500, 84500, 1), line('Fly Feel Ankle Length', 22000, 28000, 2)], 5000), shop);
    if (process.env.BILL_OUT) writeFileSync(process.env.BILL_OUT, t);
    const table = t.split('```')[1].split('\n');
    expect(new Set(table.map((x) => x.length))).toEqual(new Set([26]));
    expect(table[table.length - 1]).toBe('TOTAL Rs          1,155.00');
    expect(t).toContain('Before discount   1,205.00');
    expect(t).toContain('#/card/00000000-0000-4000-8000-000000000001');
    expect(t).toContain(GOOGLE_REVIEW_URL);
    expect(t).toContain('*You saved ₹');
    expect(t).not.toContain('\n\n\n');
  });
  it('credit note: no payment line and no review request', () => {
    const t = billText(bill([line('Top', 40000, 45000, -1)], 0, { credit_note_no: 'CN/A/26-27/0001', points_balance: 0 }), shop);
    expect(t).toContain('RETURN: Top'); expect(t).toContain('CREDIT NOTE Rs'); expect(t).toContain('CN/A/26-27/0001');
    expect(t).not.toContain('Payment:'); expect(t).not.toContain(GOOGLE_REVIEW_URL); expect(t).not.toContain('LOYALTY');
  });
});
