// Offline billing: a copy of what the POS needs, plus an outbox of bills waiting to reach the server.
// Every bill goes through the outbox (online too), so there is one path and nothing is lost.
import { createStore, del, get, keys, set } from 'idb-keyval';
import type { BillCalc, Payment } from './billing';

const store = createStore('sln-pos', 'kv');

export interface SalePayload {
  client_uuid: string; counter_id: string; bill_no: string; billed_at: string; staff_id: string;
  customer: { mobile: string; name: string } | null;
  lines: { variant_id: string; qty: number; unit_price: number; return_of_bill?: string; offer_disc?: number;
    manual?: { name: string; price: number; category_id: string } }[];   // manual: an item that is not in the product list
  bill_discount_paise: number; payments: Payment[]; note?: string;
  buyer?: { gstin: string; name: string; address?: string };   // GST bill for a business
  offer?: { id: string; title: string; amount: number };       // counter offer, already taken off the line prices
  stock_check?: boolean;                                       // made with internet: the server may refuse it for stock
  order_id?: string;                                           // booking / estimate this bill completes
}

/** A bill as the device remembers it: for printing straight away, even offline. */
export interface LocalBill {
  client_uuid: string;
  bill_no: string;               // final once synced
  local_bill_no: string;         // number given on this device
  status: 'pending' | 'synced' | 'error';
  error?: string;
  credit_note_no?: string | null;
  points_earned?: number | null;
  points_balance?: number | null;
  payload: SalePayload;
  calc: BillCalc;
  staff_name: string;
  counter_name: string;
  cashier_name: string;
  created_at: string;
}

export async function cacheSet<T>(key: string, value: T) { await set(key, value, store); }
export async function cacheGet<T>(key: string): Promise<T | undefined> { return get<T>(key, store); }

// ---------- counter number series on this device ----------
interface Series { prefix: string; next: number; pad: number }
const seriesKey = (counterId: string) => `series:${counterId}`;

export async function mergeSeries(counterId: string, server: Series) {
  const local = await get<Series>(seriesKey(counterId), store);
  const next = local && local.prefix === server.prefix ? Math.max(local.next, server.next) : server.next;
  await set(seriesKey(counterId), { ...server, next }, store);
}
export async function peekBillNo(counterId: string): Promise<string | null> {
  const s = await get<Series>(seriesKey(counterId), store);
  return s ? s.prefix + String(s.next).padStart(s.pad, '0') : null;
}
export async function takeBillNo(counterId: string): Promise<string | null> {
  const s = await get<Series>(seriesKey(counterId), store);
  if (!s) return null;
  await set(seriesKey(counterId), { ...s, next: s.next + 1 }, store);
  return s.prefix + String(s.next).padStart(s.pad, '0');
}
export async function noteUsedNumber(counterId: string, billNo: string) {
  const s = await get<Series>(seriesKey(counterId), store);
  if (!s || !billNo.startsWith(s.prefix)) return;
  const n = parseInt(billNo.slice(s.prefix.length), 10);
  if (n >= s.next) await set(seriesKey(counterId), { ...s, next: n + 1 }, store);
}

// ---------- bills on this device ----------
const billKey = (id: string) => `bill:${id}`;

export async function saveLocalBill(b: LocalBill) { await set(billKey(b.client_uuid), b, store); }

export async function localBills(): Promise<LocalBill[]> {
  const ks = (await keys(store)).filter((k) => String(k).startsWith('bill:'));
  const bills = await Promise.all(ks.map((k) => get<LocalBill>(k, store)));
  return (bills.filter(Boolean) as LocalBill[]).sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function pendingCount(): Promise<number> {
  return (await localBills()).filter((b) => b.status !== 'synced').length;
}

/** Keep the last 200 synced bills on the device; never drop unsynced ones. */
export async function pruneLocalBills() {
  const all = await localBills();
  const synced = all.filter((b) => b.status === 'synced');
  for (const b of synced.slice(200)) await del(billKey(b.client_uuid), store);
}

type Rpc = (payload: SalePayload) => Promise<{ data: unknown; error: { message: string } | null }>;

export interface SyncResult { sent: number; failed: number; offline: boolean }

/** Send waiting bills in the order they were made. Stops at the first network failure. */
export async function syncOutbox(rpc: Rpc, onChange?: (b: LocalBill) => void): Promise<SyncResult> {
  const waiting = (await localBills()).filter((b) => b.status !== 'synced').reverse();
  let sent = 0, failed = 0;
  for (const b of waiting) {
    let res;
    try { res = await rpc(b.payload); } catch { return { sent, failed, offline: true }; }
    if (res.error) {
      const msg = res.error.message || '';
      if (/fetch|network|Failed to fetch|timeout|NetworkError/i.test(msg)) return { sent, failed, offline: true };
      const upd = { ...b, status: 'error' as const, error: msg };
      await saveLocalBill(upd); onChange?.(upd); failed++;
      continue;
    }
    const d = res.data as { bill_no: string; credit_note_no?: string | null; points_earned?: number | null; points_balance?: number | null };
    const upd: LocalBill = { ...b, status: 'synced', error: undefined, bill_no: d.bill_no, credit_note_no: d.credit_note_no ?? null,
      points_earned: d.points_earned ?? null, points_balance: d.points_balance ?? null };
    await saveLocalBill(upd);
    await noteUsedNumber(b.payload.counter_id, d.bill_no);
    onChange?.(upd); sent++;
  }
  await pruneLocalBills();
  return { sent, failed, offline: false };
}

/** A bill the server refused goes back to the counter to be corrected: forget this copy and reuse its number when it was the last one. */
export async function discardRefused(b: LocalBill): Promise<boolean> {
  const cur = await get<LocalBill>(billKey(b.client_uuid), store);
  if (cur?.status !== 'error') return false;
  await del(billKey(b.client_uuid), store);
  const s = await get<Series>(seriesKey(b.payload.counter_id), store);
  if (s && s.prefix + String(s.next - 1).padStart(s.pad, '0') === b.local_bill_no) await set(seriesKey(b.payload.counter_id), { ...s, next: s.next - 1 }, store);
  return true;
}

/** Retry a bill that the server refused, after it was fixed (e.g. staff made active again). */
export async function retryBill(b: LocalBill) { await saveLocalBill({ ...b, status: 'pending', error: undefined }); }
