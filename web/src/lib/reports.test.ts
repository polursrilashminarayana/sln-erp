import { describe, expect, it } from 'vitest';
import { COL_LABEL, REPORTS, excelValue, presetRange, sortRows, totals } from './reports';
import { change, summaryText, type Dash } from './summary';

describe('report catalogue', () => {
  it('has a label for every column and unique keys', () => {
    const keys = new Set<string>();
    for (const r of REPORTS) {
      expect(keys.has(r.key)).toBe(false); keys.add(r.key);
      for (const c of r.cols) expect(COL_LABEL[c.k], `${r.key}.${c.k}`).toBeTruthy();
      if (r.chart) expect(r.cols.map((c) => c.k)).toContain(r.chart.y);
    }
    expect(REPORTS.length).toBeGreaterThanOrEqual(38);
  });
  it('totals, sorts and formats for Excel', () => {
    const cols = [{ k: 'a', type: 'text' as const }, { k: 'b', type: 'money' as const, total: true }];
    expect(totals([{ a: 'x', b: 100 }, { a: 'y', b: 250 }], cols)).toEqual({ b: 350 });
    expect(sortRows([{ b: 2 }, { b: null }, { b: 10 }], 'b', -1).map((r) => r.b)).toEqual([10, 2, null]);
    expect(sortRows([{ a: 'SLN/A/2' }, { a: 'SLN/A/10' }], 'a', 1).map((r) => r.a)).toEqual(['SLN/A/2', 'SLN/A/10']);
    expect(excelValue(123456, 'money')).toBe(1234.56);
    expect(excelValue('2026-12-18', 'date')).toBe('18-12-2026');
    expect(excelValue(null, 'money')).toBe(null);
  });
  it('makes date ranges in shop time', () => {
    const now = Date.UTC(2026, 11, 18, 10, 0); // 18 Dec 2026, 15:30 IST
    expect(presetRange('today', now)).toEqual({ from: '2026-12-18', to: '2026-12-18' });
    expect(presetRange('month', now)).toEqual({ from: '2026-12-01', to: '2026-12-18' });
    expect(presetRange('last_month', now)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(presetRange('fy', now)).toEqual({ from: '2026-04-01', to: '2026-12-18' });
    expect(presetRange('last_month', Date.UTC(2027, 0, 5))).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(presetRange('fy', Date.UTC(2027, 1, 5))).toEqual({ from: '2026-04-01', to: '2027-02-05' });
  });
});

describe('daily summary', () => {
  it('compares and writes the message', () => {
    expect(change(110, 100)).toBe(10);
    expect(change(50, 0)).toBe(null);
    const d: Dash = {
      day: '2026-12-18', today: { sales: 300000, bills: 1, items: 3, profit: 105714, taxable: 285714 }, yesterday: 0, last_week: 250000,
      mtd: { sales: 300000, bills: 1, profit: 105714, taxable: 285714, last_month_same: 0 }, trend: [], hours: [],
      payments: [{ mode: 'cash', amount: 300000 }], staff: [{ name: 'Kavitha', sales: 300000, bills: 1 }], top_items: [],
      cash_today: { cash_sales: 300000, cash_out: 50000, cash_in_other: 0 }, stock: { value: 0, pieces: 0, low: 2, out: 1, dead_value: 0 },
      customer_dues: 0, supplier_dues: 0, expenses_mtd: 50000, new_customers_mtd: 1, points_out: 0, rating_30: null, ratings_30: 0,
      open_credit_notes: 0, present_today: 3, staff_count: 4,
    };
    const s = summaryText(d, 'SLN');
    expect(s).toContain('*Today: ₹3,000* (▲20%) vs last week');
    expect(s).toContain('Profit ₹1,057 (37%)');
    expect(s).toContain('Cash in drawer should be about ₹2,500');
    expect(s).toContain('⚠ Reorder: 2 low, 1 sold out');
    expect(s).toContain('Attendance today: 3/4');
    expect(s).not.toContain('\n\n\n');
  });
});
