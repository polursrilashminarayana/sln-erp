// Accounts helpers: Dr/Cr display, profit & loss, GSTR-1 / GSTR-3B summaries, Tally XML, bank statement matching.
// Money is in paise; + debit, − credit.
import { rs } from './gst';

export interface LedgerTotal {
  ledger_id: string; name: string; group_name: string; nature: 'asset' | 'liability' | 'income' | 'expense' | 'equity';
  opening: number; debit: number; credit: number; closing: number;
}
export interface Entry {
  entry_date: string; source_type: string; source_id: string; doc_no: string; ledger_id: string; amount: number; narration: string;
}

/** "₹1,234 Dr" / "₹1,234 Cr" */
export function drcr(amount: number): string {
  if (amount === 0) return '₹0';
  return `${rs(Math.abs(amount))} ${amount > 0 ? 'Dr' : 'Cr'}`;
}

/** Group book entries into documents (one per bill / purchase / voucher), in date order. */
export function groupDocs(entries: Entry[]): { key: string; date: string; doc_no: string; source_type: string; narration: string; lines: Entry[] }[] {
  const m = new Map<string, { key: string; date: string; doc_no: string; source_type: string; narration: string; lines: Entry[] }>();
  for (const e of entries) {
    const k = `${e.source_type}:${e.source_id}`;
    const d = m.get(k) ?? { key: k, date: e.entry_date, doc_no: e.doc_no, source_type: e.source_type, narration: e.narration, lines: [] };
    d.lines.push(e); m.set(k, d);
  }
  return [...m.values()].sort((a, b) => a.date.localeCompare(b.date) || a.doc_no.localeCompare(b.doc_no));
}

/** Running balance for one ledger's statement. */
export function runningBalance(opening: number, entries: Entry[]): (Entry & { balance: number })[] {
  let bal = opening;
  return [...entries].sort((a, b) => a.entry_date.localeCompare(b.entry_date) || a.doc_no.localeCompare(b.doc_no))
    .map((e) => { bal += e.amount; return { ...e, balance: bal }; });
}

export interface ProfitLoss {
  sales: number; otherIncome: number; purchases: number; directExpenses: number; openingStock: number; closingStock: number;
  grossProfit: number; indirectExpenses: number; netProfit: number;
  incomeLines: { name: string; amount: number }[]; expenseLines: { name: string; amount: number }[];
}

/** Trading + P&L account for a period, from ledger totals of that period. */
export function profitLoss(rows: LedgerTotal[], openingStock: number, closingStock: number): ProfitLoss {
  const period = (r: LedgerTotal) => r.debit - r.credit; // movement in the period (+ debit)
  const sum = (g: string) => rows.filter((r) => r.group_name === g).reduce((a, r) => a + period(r), 0);
  const sales = -sum('Sales Accounts');
  const otherIncome = -sum('Indirect Incomes');
  const purchases = sum('Purchase Accounts');
  const directExpenses = sum('Direct Expenses');
  const indirectExpenses = sum('Indirect Expenses');
  const grossProfit = sales + closingStock - openingStock - purchases - directExpenses;
  return {
    sales, otherIncome, purchases, directExpenses, openingStock, closingStock, grossProfit, indirectExpenses,
    netProfit: grossProfit + otherIncome - indirectExpenses,
    incomeLines: rows.filter((r) => r.nature === 'income' && period(r) !== 0).map((r) => ({ name: r.name, amount: -period(r) })),
    expenseLines: rows.filter((r) => r.nature === 'expense' && period(r) !== 0).map((r) => ({ name: r.name, amount: period(r) })),
  };
}

// ---------------- GST ----------------
export interface SaleLineG {
  bill_no: string; bill_status: string; counter: string; hsn_code: string | null; qty: number; gst_rate: number; taxable: number;
  cgst: number; sgst: number; igst?: number; line_total: number; pos_state?: string; channel?: string | null;
  buyer_gstin?: string | null; buyer_name?: string | null; bill_date?: string; bill_total?: number; cn_no?: string;
}
export interface PurchaseG { kind: 'purchase' | 'return'; status: string; taxable_total: number; cgst_total: number; sgst_total: number; igst_total: number }
export type EcoGstins = Partial<Record<string, string>>;

const STATE_LABEL: Record<string, string> = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi',
  '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur',
  '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh', '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa',
  '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman and Nicobar Islands', '36': 'Telangana',
  '37': 'Andhra Pradesh', '38': 'Ladakh',
};
export const posLabel = (code = '33') => `${code}-${STATE_LABEL[code] ?? ''}`;

/** GSTR-1 Table 7 (B2C others), by place of supply and rate. Sales through a marketplace that collects TCS are type E with its GSTIN.
 *  Returns reduce the figures; cancelled bills are left out. */
export function gstr1B2cs(lines: SaleLineG[], eco: EcoGstins = {}) {
  const m = new Map<string, { rate: number; pos: string; type: 'OE' | 'E'; eco_gstin: string; taxable: number; igst: number; cgst: number; sgst: number }>();
  for (const l of lines.filter((x) => x.bill_status === 'final' && !x.buyer_gstin)) {
    const g = (l.channel && eco[l.channel]) || '';
    const k = `${l.pos_state ?? '33'}|${l.gst_rate}|${g}`;
    const r = m.get(k) ?? { rate: l.gst_rate, pos: posLabel(l.pos_state ?? '33'), type: g ? 'E' as const : 'OE' as const, eco_gstin: g, taxable: 0, igst: 0, cgst: 0, sgst: 0 };
    r.taxable += l.taxable; r.igst += l.igst ?? 0; r.cgst += l.cgst; r.sgst += l.sgst; m.set(k, r);
  }
  return [...m.values()].sort((a, b) => a.pos.localeCompare(b.pos) || a.rate - b.rate || a.eco_gstin.localeCompare(b.eco_gstin));
}

export interface B2bRow { gstin: string; name: string; doc_no: string; date: string; value: number; pos: string; rate: number; taxable: number; igst: number; cgst: number; sgst: number }
/** GSTR-1 bills to businesses (buyer GSTIN on the bill), one row per bill and rate.
 *  sales = Table 4A invoices; returns = Table 9B credit notes (amounts shown as plus figures). */
export function gstr1B2b(lines: SaleLineG[]): { sales: B2bRow[]; returns: B2bRow[] } {
  const m = new Map<string, B2bRow>();
  for (const l of lines.filter((x) => x.bill_status === 'final' && x.buyer_gstin)) {
    const back = l.qty < 0, s = back ? -1 : 1, k = `${back ? 'R' : 'S'}|${l.bill_no}|${l.gst_rate}`;
    const r = m.get(k) ?? { gstin: l.buyer_gstin!, name: l.buyer_name ?? '', doc_no: back ? l.cn_no ?? l.bill_no : l.bill_no, date: l.bill_date ?? '', value: Math.abs(l.bill_total ?? 0),
      pos: posLabel(l.pos_state ?? '33'), rate: l.gst_rate, taxable: 0, igst: 0, cgst: 0, sgst: 0 };
    r.taxable += s * l.taxable; r.igst += s * (l.igst ?? 0); r.cgst += s * l.cgst; r.sgst += s * l.sgst; m.set(k, r);
  }
  const pick = (p: string) => [...m.entries()].filter(([k]) => k.startsWith(p)).map(([, r]) => r).sort((a, b) => a.doc_no.localeCompare(b.doc_no) || a.rate - b.rate);
  return { sales: pick('S'), returns: pick('R') };
}

/** GSTR-1 Table 12 (HSN summary), unit PCS. */
export function gstr1Hsn(lines: SaleLineG[]) {
  const m = new Map<string, { hsn: string; rate: number; uqc: string; qty: number; value: number; taxable: number; igst: number; cgst: number; sgst: number }>();
  for (const l of lines.filter((x) => x.bill_status === 'final')) {
    const k = `${l.hsn_code ?? ''}|${l.gst_rate}`;
    const r = m.get(k) ?? { hsn: l.hsn_code ?? '', rate: l.gst_rate, uqc: 'PCS-PIECES', qty: 0, value: 0, taxable: 0, igst: 0, cgst: 0, sgst: 0 };
    r.qty += l.qty; r.value += l.line_total; r.taxable += l.taxable; r.igst += l.igst ?? 0; r.cgst += l.cgst; r.sgst += l.sgst; m.set(k, r);
  }
  return [...m.values()].sort((a, b) => a.hsn.localeCompare(b.hsn) || a.rate - b.rate);
}

/** GSTR-1 Table 14: sales made through each marketplace (e-commerce operator). */
export function gstr1Eco(lines: SaleLineG[], eco: EcoGstins = {}) {
  const m = new Map<string, { channel: string; eco_gstin: string; taxable: number; igst: number; cgst: number; sgst: number }>();
  for (const l of lines.filter((x) => x.bill_status === 'final' && x.channel)) {
    const r = m.get(l.channel!) ?? { channel: l.channel!, eco_gstin: eco[l.channel!] ?? '', taxable: 0, igst: 0, cgst: 0, sgst: 0 };
    r.taxable += l.taxable; r.igst += l.igst ?? 0; r.cgst += l.cgst; r.sgst += l.sgst; m.set(l.channel!, r);
  }
  return [...m.values()].sort((a, b) => a.channel.localeCompare(b.channel));
}

/** GSTR-1 Table 13 (documents issued): per bill series, first and last number, total, cancelled. */
export function gstr1Docs(bills: { bill_no: string; status: string }[]) {
  const m = new Map<string, { series: string; from: string; to: string; total: number; cancelled: number }>();
  for (const b of bills) {
    const series = b.bill_no.replace(/\d+$/, '');
    const r = m.get(series) ?? { series, from: b.bill_no, to: b.bill_no, total: 0, cancelled: 0 };
    if (b.bill_no < r.from) r.from = b.bill_no;
    if (b.bill_no > r.to) r.to = b.bill_no;
    r.total++; if (b.status === 'void') r.cancelled++;
    m.set(series, r);
  }
  return [...m.values()].map((r) => ({ ...r, net: r.total - r.cancelled })).sort((a, b) => a.series.localeCompare(b.series));
}

/** GSTR-3B: 3.1(a) outward taxable supplies and 4(A)(5) input tax credit; net tax to pay.
 *  Set-off order: IGST credit → IGST, CGST, SGST; then CGST credit → CGST, IGST; SGST credit → SGST, IGST (the portal does the final set-off). */
export function gstr3b(lines: SaleLineG[], purchases: PurchaseG[]) {
  const out = gstr1B2cs(lines.map((l) => ({ ...l, buyer_gstin: null }))).reduce((a, r) => ({ taxable: a.taxable + r.taxable, igst: a.igst + r.igst, cgst: a.cgst + r.cgst, sgst: a.sgst + r.sgst }),
    { taxable: 0, igst: 0, cgst: 0, sgst: 0 });
  const itc = purchases.filter((p) => p.status === 'final').reduce((a, p) => {
    const s = p.kind === 'purchase' ? 1 : -1;
    return { igst: a.igst + s * p.igst_total, cgst: a.cgst + s * p.cgst_total, sgst: a.sgst + s * p.sgst_total };
  }, { igst: 0, cgst: 0, sgst: 0 });
  let payI = Math.max(0, out.igst), payC = Math.max(0, out.cgst), payS = Math.max(0, out.sgst);
  let i = Math.max(0, itc.igst), c = Math.max(0, itc.cgst), s = Math.max(0, itc.sgst);
  const use = (credit: number, due: number) => Math.min(credit, due);
  let u = use(i, payI); payI -= u; i -= u;
  u = use(i, payC); payC -= u; i -= u;
  u = use(i, payS); payS -= u; i -= u;
  u = use(c, payC); payC -= u; c -= u;
  u = use(c, payI); payI -= u; c -= u;
  u = use(s, payS); payS -= u; s -= u;
  u = use(s, payI); payI -= u; s -= u;
  return { outward: out, itc, payable: { igst: payI, cgst: payC, sgst: payS, total: payI + payC + payS }, carryForward: { igst: i, cgst: c, sgst: s } };
}

// ---------------- Tally ----------------
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const amt = (paise: number) => (paise / 100).toFixed(2);

export interface TallyVoucher { date: string; type: string; number: string; narration: string; lines: { ledger: string; amount: number }[] }

/** Tally XML: ledger masters + vouchers. In Tally, a debit is ISDEEMEDPOSITIVE=Yes with a negative AMOUNT. */
export function tallyXml(ledgers: { name: string; group: string; opening: number }[], vouchers: TallyVoucher[], company = ''): string {
  const msgs: string[] = [];
  for (const l of ledgers) {
    msgs.push(`<TALLYMESSAGE xmlns:UDF="TallyUDF"><LEDGER NAME="${esc(l.name)}" ACTION="Create"><NAME.LIST><NAME>${esc(l.name)}</NAME></NAME.LIST>` +
      `<PARENT>${esc(l.group)}</PARENT><OPENINGBALANCE>${amt(-l.opening)}</OPENINGBALANCE></LEDGER></TALLYMESSAGE>`);
  }
  for (const v of vouchers) {
    const lines = v.lines.filter((x) => x.amount !== 0).map((x) =>
      `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${esc(x.ledger)}</LEDGERNAME><ISDEEMEDPOSITIVE>${x.amount > 0 ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>` +
      `<AMOUNT>${amt(-x.amount)}</AMOUNT></ALLLEDGERENTRIES.LIST>`).join('');
    msgs.push(`<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="${esc(v.type)}" ACTION="Create" OBJVIEW="Accounting Voucher View">` +
      `<DATE>${v.date.replace(/-/g, '')}</DATE><VOUCHERTYPENAME>${esc(v.type)}</VOUCHERTYPENAME><VOUCHERNUMBER>${esc(v.number)}</VOUCHERNUMBER>` +
      `<PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW><NARRATION>${esc(v.narration)}</NARRATION>${lines}</VOUCHER></TALLYMESSAGE>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA>` +
    `<REQUESTDESC><REPORTNAME>All Masters</REPORTNAME>${company ? `<STATICVARIABLES><SVCURRENTCOMPANY>${esc(company)}</SVCURRENTCOMPANY></STATICVARIABLES>` : ''}</REQUESTDESC>` +
    `<REQUESTDATA>\n${msgs.join('\n')}\n</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>\n`;
}

/** Book entries -> Tally vouchers. Sales are combined into one voucher per day (as most CAs prefer for B2C). */
export function toTallyVouchers(entries: Entry[], ledgerName: (id: string) => string, dailySales = true): TallyVoucher[] {
  const typeOf = (e: Entry) => e.source_type === 'sale' ? 'Sales' : e.source_type === 'purchase'
    ? (e.narration.startsWith('Return') ? 'Debit Note' : 'Purchase') : e.source_type === 'supplier_payment' ? 'Payment'
    : /^PV\//.test(e.doc_no) ? 'Payment' : /^RV\//.test(e.doc_no) ? 'Receipt' : /^CV\//.test(e.doc_no) ? 'Contra' : 'Journal';
  const groups = new Map<string, { date: string; type: string; number: string; narration: string; sums: Map<string, number> }>();
  for (const e of entries) {
    const daily = dailySales && e.source_type === 'sale';
    const k = daily ? `sale-day:${e.entry_date}` : `${e.source_type}:${e.source_id}`;
    const g = groups.get(k) ?? { date: e.entry_date, type: typeOf(e), number: daily ? `SALES-${e.entry_date}` : e.doc_no,
      narration: daily ? `Retail sales ${e.entry_date}` : e.narration, sums: new Map<string, number>() };
    const name = ledgerName(e.ledger_id);
    g.sums.set(name, (g.sums.get(name) ?? 0) + e.amount);
    groups.set(k, g);
  }
  return [...groups.values()].sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number))
    .map((g) => ({ date: g.date, type: g.type, number: g.number, narration: g.narration, lines: [...g.sums.entries()].map(([ledger, amount]) => ({ ledger, amount })) }));
}

// ---------------- Bank statement ----------------
export interface BankLine { line_date: string; description: string; amount: number; ref: string }

/** Read a bank statement CSV with Date / Description / Debit (withdrawal) / Credit (deposit) columns, or a single Amount column. */
export function parseBankCsv(text: string): { lines: BankLine[]; problems: string[] } {
  const rows = text.split(/\r?\n/).map((r) => splitCsv(r)).filter((r) => r.some((c) => c.trim()));
  const hi = rows.findIndex((r) => r.some((c) => /date/i.test(c)) && r.some((c) => /(debit|withdraw|credit|deposit|amount)/i.test(c)));
  if (hi < 0) return { lines: [], problems: ['Header row with Date and Debit/Credit (or Amount) not found'] };
  const h = rows[hi].map((c) => c.trim().toLowerCase());
  const ci = (re: RegExp) => h.findIndex((c) => re.test(c));
  const iDate = ci(/date/), iDesc = ci(/(narration|description|particular|details|remarks)/), iRef = ci(/(ref|cheque|chq|utr)/);
  const iDr = ci(/(debit|withdraw)/), iCr = ci(/(credit|deposit)/), iAmt = ci(/^amount/);
  const lines: BankLine[] = []; const problems: string[] = [];
  for (let i = hi + 1; i < rows.length; i++) {
    const r = rows[i];
    const d = toIsoDate(r[iDate] ?? '');
    if (!d) continue;                                // skip totals / blank lines
    const num = (s: string | undefined) => { const v = (s ?? '').replace(/[₹,\s]/g, ''); return v ? Math.round(parseFloat(v) * 100) : 0; };
    const amount = iAmt >= 0 && iDr < 0 ? num(r[iAmt]) : num(r[iCr]) - num(r[iDr]);
    if (Number.isNaN(amount)) { problems.push(`Row ${i + 1}: amount not readable`); continue; }
    if (amount === 0) continue;
    lines.push({ line_date: d, description: (r[iDesc] ?? '').trim(), amount, ref: iRef >= 0 ? (r[iRef] ?? '').trim() : '' });
  }
  return { lines, problems };
}

function splitCsv(line: string): string[] {
  const out: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur); return out;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** 18/12/2026, 18-12-2026, 18-Dec-2026, 18 Dec 26, 2026-12-18 -> 2026-12-18 (Indian banks put the day first). */
export function toIsoDate(s: string): string | null {
  const t = s.trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{1,2})[/\-. ](\d{1,2}|[A-Za-z]{3})[A-Za-z]*[/\-. ](\d{2,4})$/);
  if (!m) return null;
  const mon = /^\d+$/.test(m[2]) ? parseInt(m[2], 10) : MONTHS.indexOf(m[2].toLowerCase()) + 1;
  const yr = m[3].length === 2 ? 2000 + parseInt(m[3], 10) : parseInt(m[3], 10);
  const day = parseInt(m[1], 10);
  if (!(mon >= 1 && mon <= 12 && day >= 1 && day <= 31)) return null;
  return `${yr}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export interface BankEntry { key: string; entry_date: string; amount: number; doc_no: string; narration: string }

/** Match statement lines to bank book entries: same amount, dates within maxDays, closest date first, each used once. */
export function autoMatch(lines: { id: number; line_date: string; amount: number }[], entries: BankEntry[], maxDays = 3): Map<number, string> {
  const used = new Set<string>(); const out = new Map<number, string>();
  const dd = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
  for (const l of [...lines].sort((a, b) => a.line_date.localeCompare(b.line_date))) {
    const best = entries.filter((e) => !used.has(e.key) && e.amount === l.amount && dd(e.entry_date, l.line_date) <= maxDays)
      .sort((a, b) => dd(a.entry_date, l.line_date) - dd(b.entry_date, l.line_date))[0];
    if (best) { used.add(best.key); out.set(l.id, best.key); }
  }
  return out;
}
