// Bookings, estimates, business GSTIN check and day-close cash count (pure helpers, tested in orders.test.ts).
import { rs } from './gst';
import { inDate, looksLikeGstin } from './format';

export interface OrderLine { id: number; variant_id: string; sku: string; description: string; qty: number; mrp: number; unit_price: number }
export interface SaleOrder {
  id: string; order_no: string; kind: 'booking' | 'estimate'; status: 'open' | 'billed' | 'cancelled'; need_by: string | null; discount: number; total: number;
  note: string | null; cancel_reason: string | null; created_at: string; staff_id: string | null; staff: string | null; bill_no: string | null; advance_left: number;
  customer: { name: string | null; mobile: string } | null; lines: OrderLine[];
}
export interface ReturnLine { variant_id: string; sku: string; description: string; sold: number; paid: number; left: number }
export interface ReturnBill {
  bill_no: string; bill_date: string; days: number; buyer_gstin: string | null; buyer_name: string | null; buyer_address: string | null;
  customer: { mobile: string; name: string | null } | null; lines: ReturnLine[];
}

const B36 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
/** GSTIN shape and its last (check) character, so a typing mistake is caught at the counter. */
export function gstinOk(v: string): boolean {
  const g = v.trim().toUpperCase();
  if (!looksLikeGstin(g)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const p = B36.indexOf(g[i]) * (i % 2 ? 2 : 1);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return B36[(36 - (sum % 36)) % 36] === g[14];
}

/** "12" → "SLN/A/26-27/0012" using this counter's next number as the pattern; anything else as typed. */
export function fullBillNo(typed: string, nextNo: string | null): string {
  const s = typed.trim().toUpperCase();
  if (!/^\d+$/.test(s) || !nextNo) return s;
  const prefix = nextNo.replace(/\d+$/, '');
  return prefix + s.padStart(nextNo.length - prefix.length, '0');
}

/** How the amount to pay is split when a booking's advance is used first. */
export function withAdvance<M extends string>(net: number, advanceLeft: number, orderNo: string | null, mode: M): { mode: M | 'advance'; amount: number; ref?: string }[] {
  if (net <= 0) return [];
  const adv = orderNo ? Math.min(net, Math.max(0, advanceLeft)) : 0;
  return [...(adv > 0 ? [{ mode: 'advance' as const, amount: adv, ref: orderNo! }] : []), ...(net - adv > 0 ? [{ mode, amount: net - adv }] : [])];
}

export const NOTES = ['500', '200', '100', '50', '20', '10', 'coins'] as const;
export type NoteCount = Partial<Record<(typeof NOTES)[number], number>>;
/** Counted cash in paise. "coins" is the coin total in rupees. */
export function countCash(n: NoteCount): number {
  return NOTES.reduce((a, k) => a + (n[k] ?? 0) * (k === 'coins' ? 1 : Number(k)) * 100, 0);
}

export function daysTo(date: string | null, today: string): number | null {
  return date ? Math.round((Date.parse(date) - Date.parse(today)) / 86400e3) : null;
}

export function orderText(o: SaleOrder, shopName: string): string {
  const booking = o.kind === 'booking';
  return [
    `*${shopName}*`, `${booking ? 'Booking' : 'Estimate'} ${o.order_no} · ${inDate(o.created_at)}`, '',
    ...o.lines.map((l) => `${l.description} × ${l.qty} = ${rs(l.unit_price * l.qty)}`), '',
    o.discount > 0 ? `Discount: −${rs(o.discount)}` : '', `*Total: ${rs(o.total)}*`,
    booking && o.status === 'open' ? `Advance received: ${rs(o.advance_left)}` : '', booking && o.status === 'open' ? `*Balance: ${rs(o.total - o.advance_left)}*` : '',
    o.need_by ? `${booking ? 'Ready on' : 'Price valid until'}: ${inDate(o.need_by)}` : '', '',
    booking ? 'Your items are kept aside for you. Thank you! 🙏' : 'This is an estimate, not a bill.',
  ].filter((x, i, a) => x !== '' || (a[i - 1] ?? '') !== '').join('\n');
}

const HAND = 'sln.makeBill';
export function sendToBilling(o: SaleOrder) { sessionStorage.setItem(HAND, JSON.stringify(o)); location.hash = '#/pos'; }
export function takeForBilling(): SaleOrder | null {
  try { const s = sessionStorage.getItem(HAND); sessionStorage.removeItem(HAND); return s ? JSON.parse(s) as SaleOrder : null; } catch { return null; }
}
