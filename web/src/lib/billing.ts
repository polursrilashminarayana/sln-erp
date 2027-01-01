// Bill maths — the same rules as create_sale() in the database (0006_billing.sql).
// The screen uses this to show totals; the database recalculates and is the final word.
import type { TaxRule } from './gst';

export interface CartLine {
  key: string;                 // unique in the cart
  variant_id: string;
  sku: string;
  name: string;                // brand + product
  size: string;
  colour: string | null;
  hsn: string | null;
  mrp: number;                 // paise per piece
  list_price: number;          // catalogue selling price per piece
  unit_price: number;          // charged per piece (after line discount)
  qty: number;                 // negative = returned for exchange
  rule: TaxRule | null;
  return_of_bill?: string;
  max_back?: number;           // returned against a bill: pieces that can still come back
  max_price?: number;          // … and the price the customer really paid
  manual?: { category_id: string };   // typed in, not in the product list; price = mrp
  ret_gstin?: string | null;   // … and that bill's business GSTIN
}

export interface LineCalc extends CartLine {
  bill_disc: number; line_total: number; gst_rate: number; taxable: number; cgst: number; sgst: number;
}

export interface BillCalc {
  lines: LineCalc[];
  items_qty: number;
  mrp_total: number;          // MRP of pieces sold
  gross: number;              // before bill discount (returns negative)
  bill_discount: number;
  total: number;              // after discounts, before round-off
  round_off: number;
  net: number;                // to pay (negative = credit note to issue)
  taxable: number; cgst: number; sgst: number;
  saved: number;              // MRP of sold pieces minus what they cost after discounts
  extra_discount_pct: number; // below catalogue price, % of catalogue value (cashier limit)
  gst_summary: { rate: number; hsn: string | null; taxable: number; cgst: number; sgst: number }[];
}

function rateFor(inclPerPiece: number, rule: TaxRule | null): number {
  if (!rule) return 0;
  if (rule.rate_high == null || rule.threshold_paise == null) return rule.rate_low;
  return Math.round((Math.abs(inclPerPiece) * 100) / (100 + rule.rate_low)) > rule.threshold_paise ? rule.rate_high : rule.rate_low;
}

/** Round half away from zero, like Postgres round(). */
const pgRound = (x: number) => Math.sign(x) * Math.round(Math.abs(x));

export function calcBill(cart: CartLine[], billDiscount: number): BillCalc {
  const sold = cart.filter((l) => l.qty > 0);
  const saleGross = sold.reduce((a, l) => a + l.unit_price * l.qty, 0);
  const listValue = sold.reduce((a, l) => a + l.list_price * l.qty, 0);
  const disc = Math.max(0, Math.min(billDiscount, saleGross));
  const lastSale = cart.reduce((idx, l, i) => (l.qty > 0 ? i : idx), -1);

  let allocLeft = disc;
  const lines: LineCalc[] = cart.map((l, i) => {
    let alloc = 0;
    if (l.qty > 0 && disc > 0) {
      alloc = i === lastSale ? allocLeft : Math.floor((disc * l.unit_price * l.qty) / saleGross);
      alloc = Math.min(alloc, allocLeft, l.unit_price * l.qty);
      allocLeft -= alloc;
    }
    const line_total = l.unit_price * l.qty - alloc;
    const gst_rate = rateFor(line_total / Math.abs(l.qty), l.rule);
    const taxable = pgRound((line_total * 100) / (100 + gst_rate));
    const gst = line_total - taxable;
    const cgst = Math.sign(gst) * Math.floor(Math.abs(gst) / 2);
    return { ...l, bill_disc: alloc, line_total, gst_rate, taxable, cgst, sgst: gst - cgst };
  });

  const total = lines.reduce((a, l) => a + l.line_total, 0);
  const net = pgRound(total / 100) * 100;
  const mrp_total = sold.reduce((a, l) => a + l.mrp * l.qty, 0);
  const soldNet = lines.filter((l) => l.qty > 0).reduce((a, l) => a + l.line_total, 0);

  const sum = new Map<string, { rate: number; hsn: string | null; taxable: number; cgst: number; sgst: number }>();
  for (const l of lines) {
    const k = `${l.gst_rate}|${l.hsn ?? ''}`;
    const s = sum.get(k) ?? { rate: l.gst_rate, hsn: l.hsn, taxable: 0, cgst: 0, sgst: 0 };
    s.taxable += l.taxable; s.cgst += l.cgst; s.sgst += l.sgst; sum.set(k, s);
  }

  return {
    lines,
    items_qty: cart.reduce((a, l) => a + l.qty, 0),
    mrp_total,
    gross: cart.reduce((a, l) => a + l.unit_price * l.qty, 0),
    bill_discount: disc,
    total, round_off: net - total, net,
    taxable: lines.reduce((a, l) => a + l.taxable, 0),
    cgst: lines.reduce((a, l) => a + l.cgst, 0),
    sgst: lines.reduce((a, l) => a + l.sgst, 0),
    saved: mrp_total - soldNet,
    extra_discount_pct: listValue > 0 ? ((listValue - (saleGross - disc)) * 100) / listValue : 0,
    gst_summary: [...sum.values()].sort((a, b) => a.rate - b.rate),
  };
}

export type PayMode = 'cash' | 'upi' | 'card' | 'credit' | 'staff_credit' | 'credit_note' | 'points' | 'advance';
export interface Payment { mode: PayMode; amount: number; ref?: string; staff_id?: string }

/** Cash change to give back when the customer hands over more than the cash part. */
export function changeDue(cashPart: number, tendered: number): number {
  return tendered > cashPart ? tendered - cashPart : 0;
}

/** What is still to be paid. */
export function balanceDue(net: number, payments: Payment[]): number {
  return net - payments.reduce((a, p) => a + p.amount, 0);
}

/** UPI payment link for a QR code (any UPI app can scan it). */
export function upiLink(upiId: string, name: string, amountPaise: number, note: string): string {
  // UPI IDs only use letters, digits, . - _ @ so they go in as typed; the rest is %-encoded (spaces as %20)
  const e = encodeURIComponent;
  return `upi://pay?pa=${upiId.trim()}&pn=${e(name)}&am=${(amountPaise / 100).toFixed(2)}&cu=INR&tn=${e(note)}`;
}

/** Next bill number from the device's copy of the counter series. */
export function nextLocalNumber(prefix: string, next: number, pad = 4): string {
  return prefix + String(next).padStart(pad, '0');
}
