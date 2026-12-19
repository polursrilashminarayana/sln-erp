// MRP ↔ discount ↔ selling price (all money in paise). Selling prices are rounded to whole rupees.

const toRupee = (paise: number) => Math.round(paise / 100) * 100;

/** Selling price after a % discount on MRP, rounded to the nearest rupee. */
export function priceFromPercent(mrpPaise: number, pct: number): number {
  if (!(pct >= 0 && pct <= 100)) return NaN;
  return toRupee((mrpPaise * (100 - pct)) / 100);
}

/** Selling price after a flat ₹ discount. */
export function priceFromFlat(mrpPaise: number, flatPaise: number): number {
  if (!(flatPaise >= 0 && flatPaise <= mrpPaise)) return NaN;
  return mrpPaise - flatPaise;
}

/** Discount shown for an MRP and selling price: flat paise and % (one decimal). */
export function discountOf(mrpPaise: number, pricePaise: number): { flat: number; pct: number } {
  if (!(mrpPaise > 0) || !(pricePaise >= 0) || pricePaise > mrpPaise) return { flat: 0, pct: 0 };
  const flat = mrpPaise - pricePaise;
  return { flat, pct: Math.round((flat * 1000) / mrpPaise) / 10 };
}

/** Text like "21% OFF" for tags, or '' when there is no real discount. */
export function offLabel(mrpPaise: number, pricePaise: number): string {
  const { pct } = discountOf(mrpPaise, pricePaise);
  return pct >= 1 ? `${Math.floor(pct)}% OFF` : '';
}

/**
 * Owner's price change for one value (all in paise, rounded to the rupee). Returns null when the box is empty (keep as it is).
 *  "300" → ₹300 · "+20" / "-20" → ₹20 more / less · "+10%" / "-10%" → 10% more / less
 *  For the selling price only: "20% off" (or "off 20%") → 20% below the MRP.
 */
export function priceChange(cur: number, input: string, mrp?: number): number | null | 'bad' {
  const s = input.trim().toLowerCase().replace(/₹|rs\.?|\s+/g, '');
  if (!s) return null;
  const r = (p: number) => Math.max(0, Math.round(p / 100) * 100);
  let m = s.match(/^(?:off)?(\d+(?:\.\d+)?)%off$|^off(\d+(?:\.\d+)?)%$/);
  if (m) { const pc = Number(m[1] ?? m[2]); return mrp == null || pc > 100 ? 'bad' : r(mrp * (1 - pc / 100)); }
  m = s.match(/^([+-])(\d+(?:\.\d+)?)%$/);
  if (m) return r(cur * (1 + (m[1] === '-' ? -1 : 1) * Number(m[2]) / 100));
  m = s.match(/^([+-])(\d+(?:\.\d+)?)$/);
  if (m) return r(cur + (m[1] === '-' ? -1 : 1) * Number(m[2]) * 100);
  m = s.match(/^(\d+(?:\.\d+)?)$/);
  if (m) return r(Number(m[1]) * 100);
  return 'bad';
}
