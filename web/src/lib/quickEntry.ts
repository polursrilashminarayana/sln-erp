// Quick stock entry for Bulk import: rows typed, read from a photo, or spoken — then checked like a spreadsheet.
import { TEMPLATE_HEADERS } from './importParse';
import { parseSpeech } from './voice';
import { titleCase } from './colourNames';

export interface QRow { brand: string; name: string; category: string; size: string; card: string; colour: string; sku: string; mrp: string; price: string; cost: string; qty: string }
export const QCOLS: (keyof QRow)[] = ['brand', 'name', 'category', 'size', 'card', 'colour', 'sku', 'mrp', 'price', 'cost', 'qty'];
export const emptyRow = (): QRow => ({ brand: '', name: '', category: '', size: '', card: '', colour: '', sku: '', mrp: '', price: '', cost: '', qty: '' });

const code = (s: string, n: number) => s.toUpperCase().replace(/[^A-Z0-9 ]/g, '').split(/\s+/).filter(Boolean).map((w) => w.slice(0, n)).join('').slice(0, 6);
/** A readable SKU like LEGFUL-BLA-XL that is not used yet. */
export function makeSku(r: QRow, used: Set<string>): string {
  const base = [code(r.name, 3) || 'ITEM', code(r.colour, 3), code(r.size, 4)].filter(Boolean).join('-').slice(0, 28);
  let s = base; let i = 2;
  while (used.has(s)) s = `${base}-${i++}`;
  used.add(s);
  return s;
}

/** Spoken line → row without AI: "Fly Feel leggings black XL 10 pieces MRP 280 cost 130". */
export function rowFromSpeech(said: string): QRow {
  let s = said;
  const take = (re: RegExp) => { const m = s.match(re); if (m) s = s.replace(m[0], ' '); return m ? m[1] : ''; };
  // "SKU 1045", "code 1045", "கோடு 1045" — the number you say becomes the SKU
  const sku = take(/(?:\bsku\b|\bs\s?k\s?u\b|\bskew\b|\bcode\b|item (?:no|number)|எஸ் ?கே ?யூ|கோடு|கோட்)\s*(?:number|no\.?|நம்பர்)?\s*([0-9A-Za-z/_-]+)/i).toUpperCase();
  const card = take(/(?:\bcard\b|\bkaard\b|கார்டு|கார்ட்|ஷேட்|\bshade\b)\s*(?:number|no\.?|நம்பர்)?\s*([0-9A-Za-z]+)/i).toUpperCase();
  const mrp = take(/(?:mrp|எம்ஆர்பி|எம் ஆர் பி)\s*(?:rs\.?|₹|ரூபாய்)?\s*(\d+(?:\.\d+)?)/i);
  const price = take(/(?:selling|sale|விற்பனை)\s*(?:price|விலை)?\s*(?:rs\.?|₹)?\s*(\d+(?:\.\d+)?)/i);
  const cost = take(/(?:cost|வாங்கிய விலை|அடக்க விலை|purchase)\s*(?:price)?\s*(?:rs\.?|₹)?\s*(\d+(?:\.\d+)?)/i);
  const p = parseSpeech(s);
  const rest = p.colour ? ` ${p.text} `.replace(` ${p.colour} `, ' ') : p.text;
  const words = rest.split(' ').filter(Boolean);
  return { ...emptyRow(), name: words.map((w) => w[0].toUpperCase() + w.slice(1)).join(' '), colour: p.colour ? titleCase(p.colour) : '',
    size: p.size ?? '', qty: String(p.qty), mrp, price, cost, sku, card };
}

/** Rows → the spreadsheet shape parseRows() reads. */
export function toSheet(rows: QRow[]): (string | number)[][] {
  const H = [...TEMPLATE_HEADERS];
  const at = (h: (typeof TEMPLATE_HEADERS)[number]) => H.indexOf(h);
  return [H, ...rows.map((r) => {
    const out: (string | number)[] = H.map(() => '');
    out[at('Brand')] = r.brand; out[at('Product name')] = r.name; out[at('Category')] = r.category; out[at('Size')] = r.size;
    out[at('Colour')] = r.colour; out[at('SKU')] = r.sku; out[at('MRP')] = r.mrp; out[at('Selling price')] = r.price;
    out[at('Cost')] = r.cost; out[at('Opening stock')] = r.qty || '0';
    return out;
  })];
}

// ── Tidy and check (no AI: same input → same result) ──
import { colourHex, titleCase as tc } from './colourNames';
const SIZE_SEQ = ['NB', 'XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', '4XL', '5XL', '6XL', 'FREE'];
export function normSize(s: string): string {
  const x = s.trim().toUpperCase().replace(/\s+/g, '').replace(/^FREESIZE$|^FS$/, 'FREE').replace(/^2XL$/, 'XXL').replace(/^3XL$/, 'XXXL').replace(/^XXXXL$/, '4XL');
  // lengths (blouse lining / bits): "80 cm" → 80CM, "1 mtr" / "1 meter" → 1M
  const len = x.match(/^(\d+(?:\.\d+)?)(CM|CMS|M|MT|MTR|MTRS|METER|METERS|METRE|METRES)$/);
  if (len) return `${len[1]}${len[2].startsWith('C') ? 'CM' : 'M'}`;
  return x.replace(/(\d+)-(\d+)(Y|YRS|YEARS)$/, '$1-$2Y').replace(/^(\d+)(Y|YRS|YEARS)$/, '$1Y');
}
export const sizeRank = (s: string) => {
  const i = SIZE_SEQ.indexOf(s); if (i >= 0) return 1000 + i;
  const len = s.match(/^(\d+(?:\.\d+)?)(CM|M)$/); if (len) return 9000 + parseFloat(len[1]) / (len[2] === 'CM' ? 100 : 1); // 80CM before 1M
  const n = parseFloat(s); return Number.isNaN(n) ? 5000 : n;
};
const num = (s: string) => { const v = s.replace(/[₹,\s]|rs\.?/gi, ''); return v === '' || Number.isNaN(Number(v)) ? '' : String(Number(v)); };

/** Fix spelling of sizes, colours, numbers and categories, then sort: product → colour → size. */
export function tidyRows(rows: QRow[], categories: string[], colours: string[]): QRow[] {
  const cat = (c: string) => {
    const x = c.trim().toLowerCase(); if (!x) return '';
    return categories.find((k) => k.toLowerCase() === x) ?? categories.find((k) => k.toLowerCase().split(' › ').pop() === x)
      ?? categories.find((k) => k.toLowerCase().split(' › ').pop() === x.replace(/s$/, '') || k.toLowerCase().split(' › ').pop() === `${x}s`) ?? c.trim();
  };
  const col = (c: string) => { const x = c.trim(); if (!x) return ''; return colours.find((k) => k.toLowerCase() === x.toLowerCase()) ?? tc(x); };
  const out = rows.map((r) => ({ ...r, brand: r.brand.trim(), name: tc(r.name).replace(/\bT Shirt\b/i, 'T-Shirt'), category: cat(r.category), size: normSize(r.size),
    colour: col(r.colour), sku: r.sku.trim().toUpperCase(), mrp: num(r.mrp), price: num(r.price), cost: num(r.cost), qty: String(Math.max(0, Math.round(Number(num(r.qty)) || 0))) }));
  return out.sort((a, b) => (a.brand + a.name).localeCompare(b.brand + b.name) || a.colour.localeCompare(b.colour) || sizeRank(a.size) - sizeRank(b.size) || a.size.localeCompare(b.size));
}

export type Issue = 'noSku' | 'noName' | 'noCategory' | 'noMrp' | 'priceOverMrp' | 'costOverPrice' | 'noQty' | 'newColour';
/** What looks wrong in a row, so nothing goes in by mistake. */
export function rowIssues(r: QRow, categories: string[], colours: string[]): Issue[] {
  const out: Issue[] = [];
  if (!r.sku.trim()) out.push('noSku');
  if (!r.name.trim()) out.push('noName');
  if (!categories.includes(r.category)) out.push('noCategory');
  const mrp = Number(r.mrp) || 0, price = Number(r.price) || mrp, cost = Number(r.cost) || 0;
  if (!mrp) out.push('noMrp');
  if (mrp && price > mrp) out.push('priceOverMrp');
  if (cost && price && cost >= price) out.push('costOverPrice');
  if (!(Number(r.qty) > 0)) out.push('noQty');
  if (r.colour && !colours.some((c) => c.toLowerCase() === r.colour.toLowerCase()) && !colourHex(r.colour)) out.push('newColour');
  return out;
}
