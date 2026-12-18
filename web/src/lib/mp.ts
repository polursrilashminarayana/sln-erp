// Marketplaces (Meesho / Amazon / Flipkart): reading order files, GST state codes, listing prices.
export type Channel = 'meesho' | 'amazon' | 'flipkart';
export const CHANNELS: Channel[] = ['meesho', 'amazon', 'flipkart'];
export const CHANNEL_NAME: Record<Channel, string> = { meesho: 'Meesho', amazon: 'Amazon', flipkart: 'Flipkart' };
export const SELLER_LINKS: Record<Channel, string> = {
  meesho: 'https://supplier.meesho.com/',
  amazon: 'https://sellercentral.amazon.in/',
  flipkart: 'https://seller.flipkart.com/',
};

// ---------------- GST state codes ----------------
export const STATES: [string, string][] = [
  ['01', 'Jammu and Kashmir'], ['02', 'Himachal Pradesh'], ['03', 'Punjab'], ['04', 'Chandigarh'], ['05', 'Uttarakhand'],
  ['06', 'Haryana'], ['07', 'Delhi'], ['08', 'Rajasthan'], ['09', 'Uttar Pradesh'], ['10', 'Bihar'], ['11', 'Sikkim'],
  ['12', 'Arunachal Pradesh'], ['13', 'Nagaland'], ['14', 'Manipur'], ['15', 'Mizoram'], ['16', 'Tripura'], ['17', 'Meghalaya'],
  ['18', 'Assam'], ['19', 'West Bengal'], ['20', 'Jharkhand'], ['21', 'Odisha'], ['22', 'Chhattisgarh'], ['23', 'Madhya Pradesh'],
  ['24', 'Gujarat'], ['26', 'Dadra and Nagar Haveli and Daman and Diu'], ['27', 'Maharashtra'], ['29', 'Karnataka'], ['30', 'Goa'],
  ['31', 'Lakshadweep'], ['32', 'Kerala'], ['33', 'Tamil Nadu'], ['34', 'Puducherry'], ['35', 'Andaman and Nicobar Islands'],
  ['36', 'Telangana'], ['37', 'Andhra Pradesh'], ['38', 'Ladakh'],
];
export const STATE_NAME: Record<string, string> = Object.fromEntries(STATES);
const norm = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z]/g, '');
const ALIASES: Record<string, string> = {
  orissa: '21', pondicherry: '34', jammukashmir: '01', jandk: '01', nctofdelhi: '07', newdelhi: '07', delhinct: '07', uttaranchal: '05',
  andaman: '35', andamannicobar: '35', damananddiu: '26', dadraandnagarhaveli: '26', dnhdd: '26', tn: '33', tamilnadu: '33',
  ka: '29', kl: '32', ap: '37', ts: '36', mh: '27', up: '09', mp: '23', wb: '19', dl: '07', gj: '24', rj: '08', hr: '06', pb: '03',
};

/** GST state code from a state name ("Karnataka", "KA", "Orissa"). */
export function stateFromName(name: string | null | undefined): string | null {
  if (!name) return null;
  const n = norm(name);
  if (!n) return null;
  if (/^[0-9]{2}$/.test(name.trim())) return STATE_NAME[name.trim()] ? name.trim() : null;
  if (ALIASES[n]) return ALIASES[n];
  for (const [code, nm] of STATES) if (norm(nm) === n) return code;
  for (const [code, nm] of STATES) { const m = norm(nm); if (n.length >= 4 && (m.startsWith(n) || n.startsWith(m))) return code; }
  return null;
}

const PIN3: Record<string, string> = {
  '160': '04', '194': '38', '246': '05', '248': '05', '249': '05', '263': '05', '403': '30', '605': '34', '682': '32', '737': '11', '744': '35',
  '790': '12', '791': '12', '792': '12', '793': '17', '794': '17', '795': '14', '796': '15', '797': '13', '798': '13', '799': '16',
  '814': '20', '815': '20', '816': '20', '822': '20', '825': '20', '826': '20', '827': '20', '828': '20', '829': '20',
  '831': '20', '832': '20', '833': '20', '834': '20', '835': '20', '396': '24',
};
const PIN2: [number, number, string][] = [
  [11, 11, '07'], [12, 13, '06'], [14, 16, '03'], [17, 17, '02'], [18, 19, '01'], [20, 28, '09'], [30, 34, '08'], [36, 39, '24'],
  [40, 44, '27'], [45, 48, '23'], [49, 49, '22'], [50, 50, '36'], [51, 53, '37'], [56, 59, '29'], [60, 64, '33'], [67, 69, '32'],
  [70, 74, '19'], [75, 77, '21'], [78, 78, '18'], [79, 79, '18'], [80, 85, '10'],
];
/** Best guess of the GST state from a 6-digit pincode (check it when it matters; a few areas share pincode ranges). */
export function stateFromPincode(pin: string | null | undefined): string | null {
  const p = (pin ?? '').replace(/\D/g, '');
  if (p.length !== 6) return null;
  if (PIN3[p.slice(0, 3)]) return PIN3[p.slice(0, 3)];
  const two = Number(p.slice(0, 2));
  for (const [a, b, c] of PIN2) if (two >= a && two <= b) return c;
  return null;
}

// ---------------- reading the order file ----------------
export type Field = 'order_ref' | 'order_date' | 'sku' | 'qty' | 'price' | 'state_name' | 'pincode' | 'mp_status';
export const FIELDS: Field[] = ['order_ref', 'order_date', 'sku', 'qty', 'price', 'state_name', 'pincode', 'mp_status'];
const PATTERNS: Record<Field, RegExp[]> = {
  order_ref: [/sub.?order.?(no|id|number)/i, /order.?item.?id/i, /^order.?(id|no|number)$/i, /order.?(id|no)/i],
  order_date: [/order.?date/i, /ordered.?on/i, /purchase.?date/i, /date/i],
  sku: [/^(seller.?)?sku(.?id|.?code)?$/i, /sku/i],
  qty: [/^quantity(.?purchased)?$/i, /quantity/i, /qty/i],
  price: [/discounted.?price/i, /selling.?price/i, /item.?price/i, /invoice.?amount/i, /final.?price/i, /price/i, /amount/i],
  state_name: [/ship.?state/i, /(customer|delivery|buyer).*state/i, /^state$/i, /state/i],
  pincode: [/ship.?postal/i, /(pin.?code|pincode|postal|zip)/i],
  mp_status: [/order.?status/i, /item.?status/i, /reason.?for.?credit/i, /^status$/i, /status/i],
};

export type Mapping = Record<Field, number>; // column index, -1 when missing

/** Which row is the header, and which column holds each field. */
export function detectColumns(rows: string[][]): { headerRow: number; map: Mapping } {
  let best = { headerRow: 0, map: emptyMap(), score: -1 };
  for (let r = 0; r < Math.min(rows.length, 10); r++) {
    const head = rows[r].map((c) => String(c ?? '').trim());
    const map = emptyMap(); const used = new Set<number>();
    for (const f of FIELDS) {
      for (const re of PATTERNS[f]) {
        const i = head.findIndex((h, k) => h && !used.has(k) && re.test(h));
        if (i >= 0) { map[f] = i; used.add(i); break; }
      }
    }
    const score = FIELDS.filter((f) => map[f] >= 0).length + (map.order_ref >= 0 && map.sku >= 0 ? 5 : 0);
    if (score > best.score) best = { headerRow: r, map, score };
  }
  return { headerRow: best.headerRow, map: best.map };
}
function emptyMap(): Mapping { return Object.fromEntries(FIELDS.map((f) => [f, -1])) as Mapping; }

/** "₹1,234.50" → 123450 paise */
export function moneyToPaise(v: unknown): number {
  if (typeof v === 'number') return Math.round(v * 100);
  const m = String(v ?? '').replace(/,/g, '').match(/-?\d+(\.\d+)?/);
  const n = m ? parseFloat(m[0]) : NaN;
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

const MON: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
/** Dates as marketplaces write them → YYYY-MM-DD (day first for 12/01/2026, as used in India). */
export function toIsoDate(v: unknown): string | null {
  if (v instanceof Date && !isNaN(+v)) return v.toISOString().slice(0, 10);
  const s = String(v ?? '').trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  m = s.match(/^(\d{1,2})[\s-]([A-Za-z]{3})[a-z]*[\s,-]+(\d{4})/);
  if (m && MON[m[2].toLowerCase()]) return `${m[3]}-${String(MON[m[2].toLowerCase()]).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = s.match(/^([A-Za-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{4})/);
  if (m && MON[m[1].toLowerCase()]) return `${m[3]}-${String(MON[m[1].toLowerCase()]).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  return null;
}

export interface MpRow { order_ref: string; order_date: string | null; sku: string; qty: number; price: number; state_name: string; pos_state: string; pincode: string; mp_status: string }

/** Turn the sheet into order rows. priceIsTotal: the price column is for all pieces of the line (Amazon). */
export function readOrders(rows: unknown[][], headerRow: number, map: Mapping, priceIsTotal: boolean): MpRow[] {
  const get = (r: unknown[], f: Field) => (map[f] >= 0 ? r[map[f]] : '');
  const out: MpRow[] = [];
  for (const r of rows.slice(headerRow + 1)) {
    const order_ref = String(get(r, 'order_ref') ?? '').trim().replace(/^'/, '');
    const sku = String(get(r, 'sku') ?? '').trim();
    if (!order_ref || !sku) continue;
    const qty = Math.max(1, parseInt(String(get(r, 'qty') ?? '1'), 10) || 1);
    let price = moneyToPaise(get(r, 'price'));
    if (priceIsTotal) price = Math.round(price / qty);
    const state_name = String(get(r, 'state_name') ?? '').trim();
    const pincode = String(get(r, 'pincode') ?? '').replace(/\D/g, '').slice(0, 6);
    const pos_state = stateFromName(state_name) ?? stateFromPincode(pincode) ?? '33';
    out.push({ order_ref, order_date: toIsoDate(get(r, 'order_date')), sku, qty, price, state_name, pos_state, pincode,
      mp_status: String(get(r, 'mp_status') ?? '').trim() });
  }
  return out;
}

/** CSV / TSV text → rows (quotes handled). Amazon order reports are tab separated. */
export function parseDelimited(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const sep = (first.match(/\t/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? '\t' : ',';
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"' && cell === '') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

// ---------------- listing ----------------
/** Marketplace price: shop price plus markup, ending in 9, never above MRP. */
export function mpPrice(price: number, mrp: number, markupPct: number): number {
  if (!markupPct) return Math.min(price, mrp);
  const raw = Math.ceil((price * (1 + markupPct / 100)) / 100);
  let r = raw - (raw % 10) + 9;
  if (r < raw) r += 10;
  return Math.min(r * 100, mrp);
}
export const listQty = (stock: number, buffer: number) => Math.max(0, stock - Math.max(0, buffer));
