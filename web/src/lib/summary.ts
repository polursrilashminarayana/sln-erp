// The owner's daily summary: the dashboard numbers as a WhatsApp message.

export interface Dash {
  day: string;
  today: { sales: number; bills: number; items: number; profit: number; taxable: number };
  yesterday: number; last_week: number;
  mtd: { sales: number; bills: number; profit: number; taxable: number; last_month_same: number };
  trend: { day: string; sales: number; bills: number }[];
  hours: { hour: number; sales: number }[];
  payments: { mode: string; amount: number }[];
  staff: { name: string; sales: number; bills: number }[];
  top_items: { name: string; qty: number; sales: number }[];
  cash_today: { cash_sales: number; cash_out: number; cash_in_other: number };
  stock: { value: number; pieces: number; low: number; out: number; dead_value: number };
  customer_dues: number; supplier_dues: number; expenses_mtd: number; new_customers_mtd: number;
  points_out: number; rating_30: number | null; ratings_30: number; open_credit_notes: number;
  present_today: number; staff_count: number;
}

export interface SplitPart { shop: number; website: number; meesho: number; amazon: number; flipkart: number; online: number; total: number; shop_bills: number; online_bills: number }
export interface Split {
  day: string; today: SplitPart; mtd: SplitPart;
  orders: { new: number; placed_today: number; placed_today_value: number; to_bill: number; to_bill_value: number };
}

const r = (p: number) => `₹${Math.round(p / 100).toLocaleString('en-IN')}`;

/** Percentage change, or null when there is nothing to compare with. */
export function change(now: number, before: number): number | null {
  if (!before) return null;
  return Math.round(((now - before) / Math.abs(before)) * 1000) / 10;
}
const arrow = (c: number | null) => (c == null ? '' : c >= 0 ? ` (▲${c}%)` : ` (▼${Math.abs(c)}%)`);

const MODE: Record<string, string> = { cash: 'Cash', upi: 'UPI', card: 'Card', credit: 'Credit', staff_credit: 'Staff credit', credit_note: 'Credit note', points: 'Points' };

export function summaryText(d: Dash, shop: string, sp?: Split | null): string {
  const dd = d.day.split('-').reverse().join('-');
  const margin = d.today.taxable ? Math.round((d.today.profit / d.today.taxable) * 1000) / 10 : 0;
  const cashDrawer = d.cash_today.cash_sales + d.cash_today.cash_in_other - d.cash_today.cash_out;
  const lines = [
    `*${shop}* · ${dd}`,
    '',
    `*Today: ${r(d.today.sales)}*${arrow(change(d.today.sales, d.last_week))} vs last week`,
    `Bills ${d.today.bills} · Items ${d.today.items} · Avg bill ${r(d.today.bills ? d.today.sales / d.today.bills : 0)}`,
    `Profit ${r(d.today.profit)} (${margin}%)`,
    sp ? `Shop ${r(sp.today.shop)} · Online ${r(sp.today.online)} · Total ${r(sp.today.total)}` : '',
    sp && sp.orders.to_bill ? `Online orders not billed yet: ${sp.orders.to_bill} (${r(sp.orders.to_bill_value)})` : '',
    d.payments.length ? `Paid: ${d.payments.map((p) => `${MODE[p.mode] ?? p.mode} ${r(p.amount)}`).join(', ')}` : '',
    `Cash in drawer should be about ${r(cashDrawer)} (cash sales ${r(d.cash_today.cash_sales)} − paid out ${r(d.cash_today.cash_out)})`,
    d.staff.length ? `Staff: ${d.staff.map((s) => `${s.name} ${r(s.sales)}`).join(', ')}` : '',
    '',
    `*Month so far: ${r(d.mtd.sales)}*${arrow(change(d.mtd.sales, d.mtd.last_month_same))} vs last month`,
    sp ? `Shop ${r(sp.mtd.shop)} · Online ${r(sp.mtd.online)} · Total ${r(sp.mtd.total)}` : '',
    `Profit ${r(d.mtd.profit)} · Expenses ${r(d.expenses_mtd)} · New customers ${d.new_customers_mtd}`,
    '',
    d.stock.low + d.stock.out ? `⚠ Reorder: ${d.stock.low} low, ${d.stock.out} sold out` : '',
    d.customer_dues ? `Customer credit due: ${r(d.customer_dues)}` : '',
    d.supplier_dues ? `To pay suppliers: ${r(d.supplier_dues)}` : '',
    d.rating_30 != null ? `Feedback (30 days): ${d.rating_30}★ from ${d.ratings_30}` : '',
    `Attendance today: ${d.present_today}/${d.staff_count}`,
  ];
  return lines.filter((x, i, a) => x !== '' || (a[i - 1] ?? '') !== '').join('\n').trim();
}
