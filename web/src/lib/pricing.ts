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
