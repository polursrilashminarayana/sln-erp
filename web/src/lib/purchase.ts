// Purchase maths — the same rules as create_purchase() in the database (0007_purchases.sql).
// Cost is per piece BEFORE GST (input GST is claimed back, so it is not part of stock cost).

export interface PLineIn { qty: number; cost: number; gst_rate: number }
export interface PLineCalc extends PLineIn {
  taxable: number; cgst: number; sgst: number; igst: number; other_alloc: number; landed: number;
}
export interface PurchaseCalc {
  lines: PLineCalc[]; qty: number; taxable: number; cgst: number; sgst: number; igst: number;
  other_charges: number; total: number; round_off: number; net: number;
}

/** Round half away from zero (Postgres round). */
const pgRound = (x: number) => Math.sign(x) * Math.round(Math.abs(x));

export function calcPurchase(lines: PLineIn[], otherCharges: number, interState: boolean): PurchaseCalc {
  const taxables = lines.map((l) => l.cost * l.qty);
  const base = taxables.reduce((a, b) => a + b, 0);
  const other = Math.max(0, otherCharges);
  let left = other;
  const out = lines.map((l, i) => {
    const taxable = taxables[i];
    const gst = pgRound((taxable * l.gst_rate) / 100);
    let alloc = 0;
    if (other > 0 && base > 0) {
      alloc = i === lines.length - 1 ? left : Math.floor((other * taxable) / base);
      alloc = Math.min(alloc, left); left -= alloc;
    }
    const cgst = interState ? 0 : Math.floor(gst / 2);
    return {
      ...l, taxable, igst: interState ? gst : 0, cgst, sgst: interState ? 0 : gst - cgst,
      other_alloc: alloc, landed: l.qty > 0 ? pgRound((taxable + alloc) / l.qty) : 0,
    };
  });
  const sum = (f: (l: PLineCalc) => number) => out.reduce((a, l) => a + f(l), 0);
  const total = sum((l) => l.taxable + l.cgst + l.sgst + l.igst) + other;
  const net = pgRound(total / 100) * 100;
  return {
    lines: out, qty: sum((l) => l.qty), taxable: sum((l) => l.taxable), cgst: sum((l) => l.cgst), sgst: sum((l) => l.sgst),
    igst: sum((l) => l.igst), other_charges: other, total, round_off: net - total, net,
  };
}

/** Running average cost after receiving qty pieces at landed cost. */
export function averageCost(stockBefore: number, oldCost: number | null, qty: number, landed: number): number {
  if (oldCost == null || stockBefore <= 0) return landed;
  return pgRound((stockBefore * oldCost + qty * landed) / (stockBefore + qty));
}

/** Supplier price that includes GST -> cost before GST. */
export function costExGst(inclusive: number, rate: number): number {
  return pgRound((inclusive * 100) / (100 + rate));
}

/** First two digits of a GSTIN are the state code (Tamil Nadu = 33). */
export function stateOfGstin(gstin: string | null | undefined): string | null {
  const m = (gstin ?? '').trim().match(/^(\d{2})/);
  return m ? m[1] : null;
}
