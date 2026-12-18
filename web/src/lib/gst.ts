// GST on a GST-inclusive selling price, per piece.
// Garments (from 22 Sep 2025): 5% when the value per piece BEFORE GST is up to ₹2,500, else 18%.
// Fabric / sarees: one fixed rate.

export interface TaxRule {
  rate_low: number;               // e.g. 5
  rate_high: number | null;       // e.g. 18, or null for a fixed rate
  threshold_paise: number | null; // e.g. 250000, or null
}

export interface GstResult {
  rate: number;
  taxable_paise: number;
  gst_paise: number;
  cgst_paise: number;
  sgst_paise: number;
  /** Price where neither rate is self-consistent (e.g. ₹2,626–₹2,950 for garments). */
  greyZone: boolean;
}

function split(inclusive: number, rate: number) {
  const taxable = Math.round((inclusive * 100) / (100 + rate));
  return { taxable, gst: inclusive - taxable };
}

/** GST inside one piece's GST-inclusive price (after any discount on that piece). */
export function gstForPiece(inclusivePaise: number, rule: TaxRule): GstResult {
  let rate = rule.rate_low;
  let greyZone = false;
  if (rule.rate_high != null && rule.threshold_paise != null) {
    const atLow = split(inclusivePaise, rule.rate_low).taxable;
    if (atLow > rule.threshold_paise) {
      rate = rule.rate_high;
      // at the high rate the value drops back under the limit -> grey zone
      greyZone = split(inclusivePaise, rule.rate_high).taxable <= rule.threshold_paise;
    }
  }
  const { taxable, gst } = split(inclusivePaise, rate);
  const cgst = Math.floor(gst / 2);
  return { rate, taxable_paise: taxable, gst_paise: gst, cgst_paise: cgst, sgst_paise: gst - cgst, greyZone };
}

/** Inclusive price range (paise) that falls in the grey zone for a threshold rule, or null. */
export function greyZoneRange(rule: TaxRule): [number, number] | null {
  if (rule.rate_high == null || rule.threshold_paise == null) return null;
  const from = Math.floor((rule.threshold_paise * (100 + rule.rate_low)) / 100) + 1;
  const to = Math.floor((rule.threshold_paise * (100 + rule.rate_high)) / 100);
  return [from, to];
}

/** "₹1,234" style rupees from paise, no decimals when whole. */
export function rs(paise: number): string {
  const r = paise / 100;
  return '₹' + r.toLocaleString('en-IN', { minimumFractionDigits: r % 1 ? 2 : 0, maximumFractionDigits: 2 });
}

/** Parse a rupee amount typed by a person ("220", "2,500.50", "₹ 99") into paise. NaN if not a number. */
export function toPaise(text: string): number {
  const clean = String(text).replace(/[₹,\s]/g, '');
  if (clean === '' || !/^\d+(\.\d{1,2})?$/.test(clean)) return NaN;
  return Math.round(parseFloat(clean) * 100);
}
