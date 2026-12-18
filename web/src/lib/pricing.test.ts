import { describe, expect, it } from 'vitest';
import { discountOf, offLabel, priceFromFlat, priceFromPercent } from './pricing';

describe('discount', () => {
  it('% off MRP, rounded to the rupee', () => {
    expect(priceFromPercent(28000, 21.43)).toBe(22000);
    expect(priceFromPercent(99900, 10)).toBe(89900);
    expect(priceFromPercent(1450000, 13.8)).toBe(1249900);
    expect(priceFromPercent(28000, 0)).toBe(28000);
    expect(Number.isNaN(priceFromPercent(28000, 120))).toBe(true);
  });
  it('flat ₹ off MRP', () => {
    expect(priceFromFlat(28000, 6000)).toBe(22000);
    expect(Number.isNaN(priceFromFlat(28000, 30000))).toBe(true);
  });
  it('shows the discount for MRP and price', () => {
    expect(discountOf(28000, 22000)).toEqual({ flat: 6000, pct: 21.4 });
    expect(discountOf(28000, 28000)).toEqual({ flat: 0, pct: 0 });
    expect(offLabel(28000, 22000)).toBe('21% OFF');
    expect(offLabel(28000, 27900)).toBe('');
  });
});
