import { describe, expect, it } from 'vitest';
import { greyZoneRange, gstForPiece, rs, toPaise, type TaxRule } from './gst';

const garments: TaxRule = { rate_low: 5, rate_high: 18, threshold_paise: 250000 };
const fabric: TaxRule = { rate_low: 5, rate_high: null, threshold_paise: null };

describe('garments 5% / 18% at ₹2,500 per piece (value before GST)', () => {
  it('₹220 leggings -> 5%', () => {
    const g = gstForPiece(22000, garments);
    expect(g.rate).toBe(5);
    expect(g.taxable_paise).toBe(20952);
    expect(g.gst_paise).toBe(1048);
    expect(g.cgst_paise + g.sgst_paise).toBe(1048);
    expect(g.greyZone).toBe(false);
  });
  it('₹2,625 inclusive = ₹2,500 before GST -> still 5%', () => {
    const g = gstForPiece(262500, garments);
    expect(g.rate).toBe(5);
    expect(g.taxable_paise).toBe(250000);
  });
  it('₹2,626 to ₹2,950 is the grey zone (charged at 18% and flagged)', () => {
    expect(gstForPiece(262600, garments)).toMatchObject({ rate: 18, greyZone: true });
    expect(gstForPiece(295000, garments)).toMatchObject({ rate: 18, greyZone: true });
    expect(greyZoneRange(garments)).toEqual([262501, 295000]);
  });
  it('₹3,000 -> 18%, not grey', () => {
    const g = gstForPiece(300000, garments);
    expect(g).toMatchObject({ rate: 18, greyZone: false, taxable_paise: 254237, gst_paise: 45763 });
  });
});

describe('fabric & sarees fixed 5%', () => {
  it('₹12,000 silk saree stays 5%', () => {
    const g = gstForPiece(1200000, fabric);
    expect(g.rate).toBe(5);
    expect(g.gst_paise).toBe(57143);
    expect(greyZoneRange(fabric)).toBeNull();
  });
});

describe('money helpers', () => {
  it('reads typed rupees', () => {
    expect(toPaise('220')).toBe(22000);
    expect(toPaise('₹ 2,500.50')).toBe(250050);
    expect(Number.isNaN(toPaise('abc'))).toBe(true);
    expect(Number.isNaN(toPaise(''))).toBe(true);
  });
  it('shows rupees', () => {
    expect(rs(22000)).toBe('₹220');
    expect(rs(250050)).toBe('₹2,500.50');
    expect(rs(12345600)).toBe('₹1,23,456');
  });
});
