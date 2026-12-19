// Catalogue of ready-made reports. The server function report(name, from, to) returns the rows;
// this file says what each column is, how to show it and which ones to total.

export type ColType = 'text' | 'money' | 'num' | 'pct' | 'date' | 'stars';
export interface Col { k: string; type: ColType; total?: boolean }
export interface ReportDef {
  key: string; section: Section; en: string; ta: string; help?: string;
  cols: Col[]; usesDates?: boolean; chart?: { x: string; y: string };
}
export type Section = 'sales' | 'items' | 'stock' | 'purchases' | 'customers' | 'money' | 'staff' | 'control';

export const SECTIONS: { key: Section; en: string; ta: string }[] = [
  { key: 'sales', en: 'Sales', ta: 'விற்பனை' }, { key: 'items', en: 'What sells', ta: 'எது விற்கிறது' },
  { key: 'stock', en: 'Stock', ta: 'இருப்பு' }, { key: 'purchases', en: 'Purchases', ta: 'கொள்முதல்' },
  { key: 'customers', en: 'Customers', ta: 'வாடிக்கையாளர்' }, { key: 'money', en: 'Money', ta: 'பணம்' },
  { key: 'staff', en: 'Staff', ta: 'ஊழியர்' }, { key: 'control', en: 'Checks', ta: 'சரிபார்ப்பு' },
];

const t = (k: string): Col => ({ k, type: 'text' });
const m = (k: string): Col => ({ k, type: 'money', total: true });
const mn = (k: string): Col => ({ k, type: 'money' });
const n = (k: string): Col => ({ k, type: 'num', total: true });
const nn = (k: string): Col => ({ k, type: 'num' });
const p = (k: string): Col => ({ k, type: 'pct' });
const d = (k: string): Col => ({ k, type: 'date' });

export const REPORTS: ReportDef[] = [
  // Sales
  { key: 'sales_day', section: 'sales', en: 'Sales by day', ta: 'நாள்வாரி விற்பனை', cols: [d('day'), n('bills'), n('items'), m('sales'), m('taxable'), m('gst'), m('bill_discount'), mn('avg_bill')], chart: { x: 'day', y: 'sales' } },
  { key: 'sales_month', section: 'sales', en: 'Sales by month', ta: 'மாதவாரி விற்பனை', cols: [t('month'), n('bills'), n('items'), m('sales'), m('taxable'), m('gst'), mn('avg_bill')], chart: { x: 'month', y: 'sales' } },
  { key: 'sales_hour', section: 'sales', en: 'Busy hours', ta: 'பரபரப்பான நேரம்', help: 'Plan staff and breaks around the busiest hours.', cols: [t('hour'), n('bills'), m('sales'), mn('avg_bill')], chart: { x: 'hour', y: 'bills' } },
  { key: 'sales_weekday', section: 'sales', en: 'Sales by day of week', ta: 'வாரநாள் விற்பனை', cols: [t('weekday'), nn('days'), n('bills'), m('sales'), mn('per_day')], chart: { x: 'weekday', y: 'per_day' } },
  { key: 'sales_payment', section: 'sales', en: 'Payment types', ta: 'பணம் செலுத்தும் முறை', cols: [t('mode'), n('payments'), m('amount')] },
  { key: 'branch_sales', section: 'sales', en: 'Sales by branch', ta: 'கிளைவாரி விற்பனை', cols: [t('branch'), n('bills'), n('items'), m('sales'), mn('avg_bill')], chart: { x: 'branch', y: 'sales' } },
  { key: 'mp_sales', section: 'sales', en: 'Marketplace sales', ta: 'ஆன்லைன் சந்தை விற்பனை', help: 'Meesho, Amazon and Flipkart bills; returns reduce the sales.', cols: [t('channel'), n('bills'), n('returns'), n('items'), m('sales'), m('taxable'), m('igst'), m('cgst_sgst')] },
  { key: 'sales_counter', section: 'sales', en: 'Sales by counter', ta: 'கவுண்டர்வாரி விற்பனை', cols: [t('counter'), n('bills'), m('sales'), mn('avg_bill')] },
  { key: 'bill_register', section: 'sales', en: 'Bill register', ta: 'பில் பதிவேடு', cols: [t('bill_no'), d('date'), t('time'), t('staff'), t('customer'), n('items'), m('taxable'), m('gst'), m('total'), t('status')] },
  { key: 'discounts', section: 'sales', en: 'Discounts given', ta: 'கொடுத்த தள்ளுபடி', help: 'Discount = MRP value − price sold, by the staff member who served.', cols: [t('staff'), n('bills'), m('mrp_value'), m('sold_value'), m('discount'), p('discount_pct'), m('bill_discount')] },
  { key: 'returns', section: 'sales', en: 'Exchanges and returns', ta: 'மாற்றம் / திரும்பப் பெற்றவை', cols: [d('date'), t('bill_no'), t('sku'), t('description'), n('qty'), m('amount'), t('original_bill'), t('staff')] },
  { key: 'void_bills', section: 'sales', en: 'Cancelled bills', ta: 'ரத்தான பில்கள்', cols: [t('bill_no'), d('date'), m('total'), t('reason'), t('voided_at'), t('voided_by')] },
  { key: 'credit_notes', section: 'sales', en: 'Credit notes', ta: 'கிரெடிட் நோட்டுகள்', cols: [t('cn_no'), d('date'), m('amount'), m('balance'), t('status'), t('customer')] },
  { key: 'sales_gst', section: 'sales', en: 'Sales by HSN and GST rate', ta: 'HSN / GST வாரி விற்பனை', cols: [t('hsn'), nn('rate'), n('qty'), m('value'), m('taxable'), m('igst'), m('cgst'), m('sgst')] },
  // What sells
  { key: 'sales_category', section: 'items', en: 'Category sales and profit', ta: 'வகைவாரி விற்பனை & லாபம்', cols: [t('category'), n('qty'), m('sales'), m('taxable'), m('cost'), m('profit'), p('margin_pct')], chart: { x: 'category', y: 'sales' } },
  { key: 'sales_brand', section: 'items', en: 'Brand sales and profit', ta: 'பிராண்ட்வாரி விற்பனை', cols: [t('brand'), n('qty'), m('sales'), m('profit'), p('margin_pct')] },
  { key: 'sales_product', section: 'items', en: 'Product sales (best sellers)', ta: 'பொருள்வாரி விற்பனை', cols: [t('product'), t('brand'), t('category'), n('qty'), m('sales'), m('profit'), p('margin_pct'), nn('stock')] },
  { key: 'sales_size', section: 'items', en: 'Sizes sold', ta: 'விற்ற அளவுகள்', help: 'Use this to decide the size ratio when you buy.', cols: [t('size'), n('qty'), m('sales')], chart: { x: 'size', y: 'qty' } },
  { key: 'sales_colour', section: 'items', en: 'Colours sold', ta: 'விற்ற நிறங்கள்', cols: [t('colour'), n('qty'), m('sales')] },
  { key: 'sell_through', section: 'items', en: 'Sell-through', ta: 'விற்பனை விகிதம்', help: 'Sold ÷ (sold + still in stock) for the period. Low % = slow movers.', cols: [t('product'), t('brand'), n('sold'), n('stock'), p('sell_through_pct')] },
  // Stock
  { key: 'stock_product', section: 'stock', en: 'Product-wise stock', ta: 'பொருள்வாரி இருப்பு', usesDates: false, help: 'Every product: items, pieces by size, low and out-of-stock items, and stock value.', cols: [t('brand'), t('product'), t('category'), n('items'), n('pieces'), t('by_size'), n('low'), n('out_of_stock'), m('value_cost'), m('value_selling')] },
  { key: 'stock_items', section: 'stock', en: 'Stock of every item', ta: 'ஒவ்வொரு பொருளின் இருப்பு', usesDates: false, help: 'Each size and colour with its colour card number, SKU, stock and status (Low = at or below the reorder level).', cols: [t('brand'), t('product'), t('size'), t('colour'), t('card_no'), t('sku'), n('stock'), t('status'), mn('price'), mn('cost'), m('value_cost')] },
  { key: 'stock_category', section: 'stock', en: 'Stock value by category', ta: 'வகைவாரி இருப்பு மதிப்பு', usesDates: false, cols: [t('category'), n('items'), n('pieces'), m('value_cost'), m('value_selling'), m('value_mrp')] },
  { key: 'low_stock', section: 'stock', en: 'Reorder list (low and out of stock)', ta: 'மறு ஆர்டர் பட்டியல்', usesDates: false, help: 'Items at or below their reorder level, and items sold in the last 60 days that are now out of stock.', cols: [t('sku'), t('product'), t('size'), t('colour'), nn('stock'), nn('reorder_level'), nn('sold_30d'), t('last_supplier')] },
  { key: 'dead_stock', section: 'stock', en: 'Dead stock (no sale in 90 days)', ta: '90 நாள் விற்காத இருப்பு', help: 'Bought more than 90 days before the end date and not sold since. Consider a sale or return to supplier.', cols: [t('sku'), t('product'), t('size'), t('colour'), n('stock'), m('value_cost'), d('last_in'), d('last_sold')] },
  { key: 'stock_ageing', section: 'stock', en: 'Stock age', ta: 'இருப்பின் வயது', usesDates: false, cols: [t('age_band'), n('items'), n('pieces'), m('value_cost')] },
  { key: 'transfers', section: 'stock', en: 'Stock transfers', ta: 'இருப்பு இடமாற்றம்', help: 'Stock sent between branches, and any pieces that did not arrive.', cols: [t('doc_no'), d('sent_on'), t('from_branch'), t('to_branch'), t('status'), n('sent'), n('received'), n('short')] },
  { key: 'stock_moves', section: 'stock', en: 'Stock adjustments', ta: 'இருப்பு திருத்தங்கள்', help: 'Opening stock, counts and corrections — check these for mistakes or loss.', cols: [t('at'), t('kind'), t('sku'), t('product'), t('size'), n('qty'), t('note'), t('by_user')] },
  // Purchases
  { key: 'purchase_supplier', section: 'purchases', en: 'Purchases by supplier', ta: 'சப்ளையர்வாரி கொள்முதல்', cols: [t('supplier'), n('bills'), n('qty'), m('taxable'), m('gst'), m('net'), m('returns')] },
  { key: 'purchase_register', section: 'purchases', en: 'Purchase register', ta: 'கொள்முதல் பதிவேடு', cols: [t('doc_no'), t('kind'), d('date'), t('supplier'), t('supplier_bill_no'), n('qty'), m('taxable'), m('gst'), m('net'), t('status')] },
  { key: 'supplier_dues', section: 'purchases', en: 'Supplier balances', ta: 'சப்ளையர் நிலுவை', usesDates: false, cols: [t('supplier'), m('balance'), t('phone'), d('last_purchase')] },
  // Customers
  { key: 'top_customers', section: 'customers', en: 'Top customers', ta: 'சிறந்த வாடிக்கையாளர்கள்', cols: [t('customer'), t('mobile'), n('bills'), m('sales'), mn('avg_bill'), d('last_visit')] },
  { key: 'customer_month', section: 'customers', en: 'Customers by month', ta: 'மாதவாரி வாடிக்கையாளர்', help: '"With mobile %" shows how often cashiers take the number — aim for 80%+.', cols: [t('month'), n('customers'), n('new_customers'), n('bills_without_mobile'), p('pct_with_mobile')] },
  { key: 'customer_dues', section: 'customers', en: 'Customer credit dues', ta: 'வாடிக்கையாளர் கடன் நிலுவை', usesDates: false, cols: [t('customer'), t('mobile'), m('due')] },
  { key: 'points', section: 'customers', en: 'Points balances', ta: 'புள்ளி இருப்பு', usesDates: false, help: 'Unused points are a promise to customers; total × point value is what they are worth.', cols: [t('customer'), t('mobile'), n('points'), n('earned'), n('used')] },
  { key: 'feedback', section: 'customers', en: 'Feedback', ta: 'கருத்துகள்', cols: [d('date'), { k: 'rating', type: 'stars' }, t('comment'), t('bill_no'), t('staff'), t('customer')] },
  // Money
  { key: 'profit_month', section: 'money', en: 'Profit by month', ta: 'மாதவாரி லாபம்', help: 'Sales before GST − cost of goods sold (average cost) − shop expenses. An estimate; your auditor makes the final accounts.', cols: [t('month'), m('sales_ex_gst'), m('cost_of_goods'), m('gross_profit'), p('margin_pct'), m('expenses'), m('net_profit')], chart: { x: 'month', y: 'net_profit' } },
  { key: 'expenses', section: 'money', en: 'Expenses by head', ta: 'செலவு வகைவாரி', cols: [t('expense'), n('entries'), m('amount')], chart: { x: 'expense', y: 'amount' } },
  { key: 'cash_daily', section: 'money', en: 'Cash in and out by day', ta: 'நாள்வாரி ரொக்கம்', cols: [d('day'), m('cash_in'), m('cash_out'), m('net')] },
  // Staff
  { key: 'sales_staff', section: 'staff', en: 'Staff sales performance', ta: 'ஊழியர் விற்பனை செயல்திறன்', cols: [t('staff'), n('bills'), n('items'), m('sales'), mn('avg_bill'), nn('items_per_bill'), n('returns'), nn('rating')], chart: { x: 'staff', y: 'sales' } },
  { key: 'staff_daily', section: 'staff', en: 'Staff sales by day (incentive sheet)', ta: 'ஊழியர் நாள்வாரி விற்பனை', cols: [d('day'), t('staff'), n('bills'), n('items'), m('sales')] },
  { key: 'attendance', section: 'staff', en: 'Attendance summary', ta: 'வருகை சுருக்கம்', cols: [t('staff'), n('present'), n('half_day'), n('absent'), n('leave'), n('off'), n('late'), nn('not_marked')] },
  { key: 'salary', section: 'staff', en: 'Salary register', ta: 'சம்பளப் பதிவேடு', cols: [d('paid_on'), t('salary_month'), t('staff'), nn('paid_days'), m('gross'), m('late_cut'), m('bonus'), m('recovered'), m('net'), t('paid_from')] },
  // Checks
  { key: 'price_changes', section: 'control', en: 'Price changes', ta: 'விலை மாற்றங்கள்', help: 'Every change to MRP or selling price, with who changed it.', cols: [t('at'), t('by_user'), t('item'), mn('old_mrp'), mn('new_mrp'), mn('old_price'), mn('new_price')] },
];

/** Column headings (English / Tamil). */
export const COL_LABEL: Record<string, [string, string]> = {
  branch: ['Branch', 'கிளை'], channel: ['Marketplace', 'சந்தை'], igst: ['IGST ₹', 'IGST ₹'], cgst_sgst: ['CGST + SGST ₹', 'CGST + SGST ₹'],
  sent_on: ['Sent on', 'அனுப்பிய நாள்'], from_branch: ['From', 'இருந்து'], to_branch: ['To', 'க்கு'], sent: ['Sent', 'அனுப்பியது'], received: ['Received', 'வந்தது'],
  short: ['Short', 'குறைவு'],
  day: ['Day', 'நாள்'], month: ['Month', 'மாதம்'], hour: ['Hour', 'நேரம்'], weekday: ['Weekday', 'வாரநாள்'], days: ['Days', 'நாட்கள்'],
  bills: ['Bills', 'பில்கள்'], items: ['Items', 'பொருட்கள்'], sales: ['Sales ₹', 'விற்பனை ₹'], taxable: ['Before GST ₹', 'GST முன் ₹'], gst: ['GST ₹', 'GST ₹'],
  bill_discount: ['Bill discount ₹', 'பில் தள்ளுபடி ₹'], avg_bill: ['Avg bill ₹', 'சராசரி பில் ₹'], per_day: ['Per day ₹', 'நாளுக்கு ₹'], mode: ['Paid by', 'முறை'],
  payments: ['Payments', 'கொடுப்புகள்'], amount: ['Amount ₹', 'தொகை ₹'], counter: ['Counter', 'கவுண்டர்'], bill_no: ['Bill no.', 'பில் எண்'], date: ['Date', 'தேதி'],
  time: ['Time', 'நேரம்'], staff: ['Staff', 'ஊழியர்'], customer: ['Customer', 'வாடிக்கையாளர்'], total: ['Total ₹', 'மொத்தம் ₹'], status: ['Status', 'நிலை'],
  mrp_value: ['MRP value ₹', 'MRP மதிப்பு ₹'], sold_value: ['Sold for ₹', 'விற்றது ₹'], discount: ['Discount ₹', 'தள்ளுபடி ₹'], discount_pct: ['Discount %', 'தள்ளுபடி %'],
  sku: ['SKU', 'SKU'], description: ['Item', 'பொருள்'], qty: ['Qty', 'அளவு'], original_bill: ['Original bill', 'மூல பில்'], reason: ['Reason', 'காரணம்'],
  voided_at: ['Cancelled at', 'ரத்து நேரம்'], voided_by: ['Cancelled by', 'ரத்து செய்தவர்'], cn_no: ['Credit note', 'கிரெடிட் நோட்'], balance: ['Balance ₹', 'நிலுவை ₹'],
  hsn: ['HSN', 'HSN'], rate: ['GST %', 'GST %'], value: ['Value ₹', 'மதிப்பு ₹'], cgst: ['CGST ₹', 'CGST ₹'], sgst: ['SGST ₹', 'SGST ₹'],
  category: ['Category', 'வகை'], cost: ['Cost ₹', 'அடக்கம் ₹'], profit: ['Profit ₹', 'லாபம் ₹'], margin_pct: ['Margin %', 'லாப %'], brand: ['Brand', 'பிராண்ட்'],
  product: ['Product', 'பொருள்'], stock: ['In stock', 'இருப்பு'], size: ['Size', 'அளவு'], colour: ['Colour', 'நிறம்'], sold: ['Sold', 'விற்றது'],
  sell_through_pct: ['Sell-through %', 'விற்பனை %'], pieces: ['Pieces', 'துண்டுகள்'], value_cost: ['Value at cost ₹', 'அடக்க மதிப்பு ₹'],
  value_selling: ['Value at selling ₹', 'விற்பனை மதிப்பு ₹'], value_mrp: ['Value at MRP ₹', 'MRP மதிப்பு ₹'], reorder_level: ['Reorder at', 'மறு ஆர்டர்'],
  sold_30d: ['Sold 30 days', '30 நாள் விற்பனை'], last_supplier: ['Last supplier', 'கடைசி சப்ளையர்'], last_in: ['Last bought', 'கடைசி கொள்முதல்'],
  last_sold: ['Last sold', 'கடைசி விற்பனை'], age_band: ['Age', 'வயது'], at: ['When', 'எப்போது'], kind: ['Type', 'வகை'], note: ['Note', 'குறிப்பு'],
  by_user: ['By', 'யார்'], supplier: ['Supplier', 'சப்ளையர்'], net: ['Net ₹', 'நிகர ₹'], returns: ['Returns', 'திரும்பியவை'], doc_no: ['Doc no.', 'ஆவண எண்'],
  supplier_bill_no: ['Supplier bill', 'சப்ளையர் பில்'], phone: ['Phone', 'போன்'], last_purchase: ['Last purchase', 'கடைசி கொள்முதல்'], mobile: ['Mobile', 'மொபைல்'],
  last_visit: ['Last visit', 'கடைசி வருகை'], customers: ['Customers', 'வாடிக்கையாளர்'], new_customers: ['New', 'புதியவர்'],
  bills_without_mobile: ['Bills without mobile', 'மொபைல் இல்லா பில்'], pct_with_mobile: ['With mobile %', 'மொபைலுடன் %'], due: ['Due ₹', 'நிலுவை ₹'],
  points: ['Points', 'புள்ளிகள்'], earned: ['Earned', 'பெற்றது'], used: ['Used', 'பயன்படுத்தியது'], rating: ['Rating', 'மதிப்பீடு'], comment: ['Comment', 'கருத்து'],
  sales_ex_gst: ['Sales before GST ₹', 'GST முன் விற்பனை ₹'], cost_of_goods: ['Cost of goods ₹', 'பொருள் அடக்கம் ₹'], gross_profit: ['Gross profit ₹', 'மொத்த லாபம் ₹'],
  expenses: ['Expenses ₹', 'செலவுகள் ₹'], net_profit: ['Net profit ₹', 'நிகர லாபம் ₹'], expense: ['Expense', 'செலவு'], entries: ['Entries', 'பதிவுகள்'],
  cash_in: ['Cash in ₹', 'ரொக்கம் வரவு ₹'], cash_out: ['Cash out ₹', 'ரொக்கம் செலவு ₹'], items_per_bill: ['Items / bill', 'பொருள் / பில்'],
  present: ['Present', 'வந்தார்'], half_day: ['Half day', 'அரை நாள்'], absent: ['Absent', 'வரவில்லை'], leave: ['Leave', 'விடுப்பு'], off: ['Off', 'விடுமுறை'],
  late: ['Late', 'தாமதம்'], not_marked: ['Not marked', 'குறிக்கவில்லை'], paid_on: ['Paid on', 'கொடுத்த தேதி'], salary_month: ['Salary month', 'சம்பள மாதம்'],
  paid_days: ['Days paid', 'சம்பள நாட்கள்'], gross: ['Salary for days ₹', 'நாள் சம்பளம் ₹'], late_cut: ['Late cut ₹', 'தாமதக் கழிவு ₹'], bonus: ['Bonus ₹', 'போனஸ் ₹'],
  recovered: ['Taken back ₹', 'பிடித்தம் ₹'], paid_from: ['Paid from', 'எதிலிருந்து'], item: ['Item', 'பொருள்'], old_mrp: ['Old MRP ₹', 'பழைய MRP ₹'],
  by_size: ['Stock by size', 'அளவுவாரி இருப்பு'], low: ['Low items', 'குறைவு'], out_of_stock: ['Out of stock', 'இருப்பு இல்லை'],
  card_no: ['Card no.', 'கார்டு எண்'], price: ['Price ₹', 'விலை ₹'],
  new_mrp: ['New MRP ₹', 'புதிய MRP ₹'], old_price: ['Old price ₹', 'பழைய விலை ₹'], new_price: ['New price ₹', 'புதிய விலை ₹'],
};

export const colLabel = (k: string, lang: 'en' | 'ta') => COL_LABEL[k]?.[lang === 'ta' ? 1 : 0] ?? k;

type Row = Record<string, unknown>;

/** Totals for the columns marked total. */
export function totals(rows: Row[], cols: Col[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of cols) if (c.total) out[c.k] = rows.reduce((s, r) => s + (Number(r[c.k]) || 0), 0);
  return out;
}

export function sortRows(rows: Row[], key: string, dir: 1 | -1): Row[] {
  return [...rows].sort((a, b) => {
    const x = a[key], y = b[key];
    if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
    return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true })) * dir;
  });
}

/** Value as it goes into Excel: money in rupees, dates as text dd-mm-yyyy. */
export function excelValue(v: unknown, type: ColType): string | number | null {
  if (v == null || v === '') return null;
  if (type === 'money') return Math.round(Number(v)) / 100;
  if (type === 'num' || type === 'pct' || type === 'stars') return Number(v);
  if (type === 'date') return String(v).slice(0, 10).split('-').reverse().join('-');
  return String(v);
}

const ist = (ms: number) => new Date(ms + 5.5 * 3600e3).toISOString().slice(0, 10);
/** Date ranges for the quick buttons, in shop time. Financial year starts 1 April. */
export function presetRange(name: 'today' | 'yesterday' | 'week' | 'month' | 'last_month' | 'fy' | 'last30', now = Date.now()): { from: string; to: string } {
  const today = ist(now);
  const [y, mo] = [+today.slice(0, 4), +today.slice(5, 7)];
  const pad = (x: number) => String(x).padStart(2, '0');
  switch (name) {
    case 'today': return { from: today, to: today };
    case 'yesterday': { const d = ist(now - 86400e3); return { from: d, to: d }; }
    case 'week': return { from: ist(now - 6 * 86400e3), to: today };
    case 'last30': return { from: ist(now - 29 * 86400e3), to: today };
    case 'month': return { from: `${y}-${pad(mo)}-01`, to: today };
    case 'last_month': {
      const ly = mo === 1 ? y - 1 : y, lm = mo === 1 ? 12 : mo - 1;
      const last = new Date(Date.UTC(ly, lm, 0)).getUTCDate();
      return { from: `${ly}-${pad(lm)}-01`, to: `${ly}-${pad(lm)}-${pad(last)}` };
    }
    case 'fy': return { from: `${mo >= 4 ? y : y - 1}-04-01`, to: today };
  }
}
