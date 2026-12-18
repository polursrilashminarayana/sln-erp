import { describe, expect, it } from 'vitest';
import { formatDocNumber, fyLabel, inDate, looksLikeGstin, rupees } from './format';
import { en, ta } from './i18n';

describe('bill numbers', () => {
  it('pads like the database', () => {
    expect(formatDocNumber('SLN/A/26-27/', 1)).toBe('SLN/A/26-27/0001');
    expect(formatDocNumber('SLN/B/26-27/', 12345)).toBe('SLN/B/26-27/12345');
  });
});

describe('financial year', () => {
  it('runs April to March', () => {
    expect(fyLabel(new Date(2026, 11, 18))).toBe('26-27');
    expect(fyLabel(new Date(2027, 2, 31))).toBe('26-27');
    expect(fyLabel(new Date(2027, 3, 1))).toBe('27-28');
    expect(fyLabel(new Date(2099, 5, 1))).toBe('99-00');
  });
});

describe('formats', () => {
  it('shows Indian date and money', () => {
    expect(inDate('2026-12-18')).toBe('18-12-2026');
    expect(rupees(123456789)).toBe('₹12,34,567.89');
    expect(rupees(22000)).toBe('₹220.00');
  });
  it('checks GSTIN shape', () => {
    expect(looksLikeGstin('33ABCDE1234F1Z5')).toBe(true);
    expect(looksLikeGstin('33ABCDE1234F1X5')).toBe(false);
  });
});

describe('translations', () => {
  it('Tamil has every English label, non-empty', () => {
    for (const k of Object.keys(en) as (keyof typeof en)[]) expect(ta[k]?.length).toBeGreaterThan(0);
  });
  it('shop name stays English in Tamil mode', () => {
    expect(ta.shopName).toBe(en.shopName);
    expect(ta.shopTag).toBe(en.shopTag);
  });
});
