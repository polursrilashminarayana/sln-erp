import { describe, expect, it } from 'vitest';
import { discountOf, offLabel, priceChange, priceFromFlat, priceFromPercent } from './pricing';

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

describe('owner price change', () => {
  it('sets, adds, takes away, by % and % off MRP', () => {
    expect(priceChange(22000, '')).toBeNull();
    expect(priceChange(22000, '250')).toBe(25000);
    expect(priceChange(22000, '₹ 249.60')).toBe(25000);
    expect(priceChange(22000, '+20')).toBe(24000);
    expect(priceChange(22000, '-20')).toBe(20000);
    expect(priceChange(22000, '+10%')).toBe(24200);
    expect(priceChange(22000, '-10 %')).toBe(19800);
    expect(priceChange(22000, '20% off', 28000)).toBe(22400);
    expect(priceChange(22000, 'off 25%', 28000)).toBe(21000);
    expect(priceChange(22000, '20% off')).toBe('bad');
    expect(priceChange(22000, 'abc')).toBe('bad');
    expect(priceChange(1000, '-50')).toBe(0);
  });
});
