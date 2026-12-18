import { describe, expect, it } from 'vitest';
import { calcPay, daysBetween, grossPay, nextMark, previousPeriod, salaryPeriod, shiftPeriod, weekday } from './payroll';

describe('salary month', () => {
  it('runs from the 16th to the 15th', () => {
    expect(salaryPeriod('2026-12-18')).toEqual({ start: '2026-12-16', end: '2027-01-15' });
    expect(salaryPeriod('2026-12-15')).toEqual({ start: '2026-11-16', end: '2026-12-15' });
    expect(salaryPeriod('2026-01-05')).toEqual({ start: '2025-12-16', end: '2026-01-15' });
    expect(salaryPeriod('2027-02-20')).toEqual({ start: '2027-02-16', end: '2027-03-15' });
  });
  it('finds the month to pay and moves between months', () => {
    expect(previousPeriod('2026-12-18')).toEqual({ start: '2026-11-16', end: '2026-12-15' });
    expect(shiftPeriod('2026-11-16', 1).start).toBe('2026-12-16');
    expect(shiftPeriod('2026-01-16', -1).start).toBe('2025-12-16');
  });
  it('lists days', () => {
    const d = daysBetween('2026-11-16', '2026-12-15');
    expect(d).toHaveLength(30);
    expect(daysBetween('2027-02-16', '2027-03-15')).toHaveLength(28);
    expect(weekday('2026-12-20')).toBe(0);
  });
});

describe('pay', () => {
  it('matches the server for the test case', () => {
    expect(grossPay(1500000, 26.5, 30)).toBe(1325000);
    expect(grossPay(1200000, 15, 30)).toBe(600000);
    expect(grossPay(1000000, 30, 31)).toBe(967742);
  });
  it('caps recovery at what is owed and at the pay', () => {
    expect(calcPay({ gross: 1325000, late_cut: 10000, due: 200000 }, 0, 999999999)).toEqual({ earned: 1315000, recovered: 200000, net: 1115000 });
    expect(calcPay({ gross: 100000, late_cut: 0, due: 500000 }, 0, 500000)).toEqual({ earned: 100000, recovered: 100000, net: 0 });
    expect(calcPay({ gross: 600000, late_cut: 0, due: 0 }, 50000, 0)).toEqual({ earned: 650000, recovered: 0, net: 650000 });
  });
  it('cycles marks', () => {
    expect(nextMark(null)).toBe('P');
    expect(nextMark('P')).toBe('H');
    expect(nextMark('O')).toBe(null);
  });
});


describe('automatic cuts and incentive', () => {
  it('takes off the permission cut and adds the incentive', () => {
    expect(calcPay({ gross: 975000, late_cut: 0, perm_cut: 4167, incentive: 50000, due: 0 }, 0, 0)).toEqual({ earned: 1020833, recovered: 0, net: 1020833 });
    expect(calcPay({ gross: 975000, late_cut: 0, perm_cut: 4167, incentive: 50000, due: 0 }, 0, 0, false)).toEqual({ earned: 970833, recovered: 0, net: 970833 });
  });
});
