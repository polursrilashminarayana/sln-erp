// Staff attendance and payroll helpers. The server (payroll_preview / run_payroll) is the source of truth;
// calcPay mirrors it so the screen can show the effect of bonus and recovery before paying.

export type Mark = 'P' | 'H' | 'A' | 'L' | 'O';
export const MARKS: Mark[] = ['P', 'H', 'A', 'L', 'O'];

const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (s: string) => new Date(`${s}T00:00:00Z`);

/** Salary month (16th → 15th) that contains the day. */
export function salaryPeriod(day: string): { start: string; end: string } {
  const d = utc(day);
  const y = d.getUTCFullYear(), m = d.getUTCMonth();
  const start = d.getUTCDate() >= 16 ? new Date(Date.UTC(y, m, 16)) : new Date(Date.UTC(y, m - 1, 16));
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 15));
  return { start: iso(start), end: iso(end) };
}

/** The salary month before the one containing the day (the one usually being paid). */
export function previousPeriod(day: string) {
  const { start } = salaryPeriod(day);
  const d = utc(start); d.setUTCDate(d.getUTCDate() - 1);
  return salaryPeriod(iso(d));
}

export function shiftPeriod(start: string, months: number) {
  const d = utc(start);
  return salaryPeriod(iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 16))));
}

export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = utc(from); d <= utc(to); d.setUTCDate(d.getUTCDate() + 1)) out.push(iso(d));
  return out;
}

export const weekday = (day: string) => utc(day).getUTCDay();

/** Next mark when a cell is tapped: P → H → A → L → O → (none) → P */
export function nextMark(m: Mark | null): Mark | null {
  if (m === null) return 'P';
  const i = MARKS.indexOf(m);
  return i === MARKS.length - 1 ? null : MARKS[i + 1];
}

export interface PayRow {
  staff_id: string; name: string; monthly_salary: number; period_days: number; work_days: number;
  half: number; absent: number; leave: number; extra_leave: number; unmarked: number;
  absent_days: number; paid_days: number; lates: number; late_free: number; gross: number; late_cut: number; due: number;
  from: string; to: string;
  // automatic rules (older saved payslips may not have these)
  very_late?: number; perm_min?: number; early_min?: number; perm_free?: number; perm_extra?: number; perm_cut?: number;
  sales?: number; target?: number; inc_pct?: number; incentive?: number;
}

/** Same rounding as Postgres round(): half away from zero. */
const pgRound = (x: number) => Math.sign(x) * Math.round(Math.abs(x));

/** Gross pay for the days paid, as the server works it out. */
export function grossPay(monthly: number, paidDays: number, periodDays: number) {
  return pgRound((monthly * paidDays) / periodDays);
}

/** Pay after the automatic cuts and incentive, bonus and recovery; recovery is capped at what is owed and at the earned pay. */
export function calcPay(r: Pick<PayRow, 'gross' | 'late_cut' | 'due' | 'perm_cut' | 'incentive'>, bonus: number, recover: number, withIncentive = true) {
  const earned = r.gross - r.late_cut - (r.perm_cut ?? 0) + (withIncentive ? r.incentive ?? 0 : 0) + Math.max(0, bonus);
  const recovered = Math.max(0, Math.min(Math.max(0, recover), Math.max(0, r.due), earned));
  return { earned, recovered, net: earned - recovered };
}

const rupee = (p: number) => `₹${(p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const dmy = (s: string) => s.split('-').reverse().join('-');

/** Plain-text payslip for WhatsApp. */
export function payslipText(shop: string, r: PayRow, pay: { bonus: number; recovered: number; net: number; earned: number; incentive?: number; perm_cut?: number }, period: { start: string; end: string }) {
  const lines = [
    `*${shop}*`, `Salary slip · ${dmy(period.start)} to ${dmy(period.end)}`, `${r.name}`, '',
    `Monthly salary: ${rupee(r.monthly_salary)}`,
    `Days paid: ${r.paid_days} of ${r.period_days}` + (r.absent_days ? ` (absent ${r.absent_days})` : ''),
    `Salary for days: ${rupee(r.gross)}`,
  ];
  if (r.very_late) lines.push(`Very late (half day): ${r.very_late} day(s)`);
  if (r.late_cut) lines.push(`Late cut (${r.lates} lates, ${r.late_free} free): −${rupee(r.late_cut)}`);
  const pc = pay.perm_cut ?? r.perm_cut ?? 0;
  if (pc) lines.push(`Permission / early leaving ${(r.perm_min ?? 0) + (r.early_min ?? 0)} min (${r.perm_free ?? 0} free): −${rupee(pc)}`);
  const inc = pay.incentive ?? r.incentive ?? 0;
  if (inc) lines.push(`Incentive (sales ${rupee(r.sales ?? 0)}${r.target ? `, target ${rupee(r.target)}` : ''}): +${rupee(inc)}`);
  if (pay.bonus) lines.push(`Bonus: +${rupee(pay.bonus)}`);
  if (pay.recovered) lines.push(`Advance / staff credit taken: −${rupee(pay.recovered)}`);
  lines.push(`*Paid: ${rupee(pay.net)}*`);
  return lines.join('\n');
}
