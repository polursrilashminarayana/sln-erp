// Turns spreadsheet rows into save_product() payloads, with a list of problems per row.
import { categoryOptions, SKU_RE, type Masters } from './catalogue';
import { priceFromFlat, priceFromPercent } from './pricing';

export const TEMPLATE_HEADERS = [
  'Brand', 'Product name', 'Category', 'Size', 'Colour', 'SKU', 'MRP', 'Discount %', 'Discount ₹', 'Selling price', 'Cost', 'Opening stock', 'HSN', 'Reorder at', 'Max stock',
] as const;

/** base_mrp / base_price: the product's own price (what its items use when they have none of their own) */
export interface ExistingProduct { product_id: string; brand: string | null; product_name: string; category_id: string; base_mrp?: number | null; base_price?: number | null }
export interface Problem { row: number; message: string }
/** mrp_paise / price_paise: null = same as the product's price; a number = this item's own price (e.g. XXL dearer) */
export interface ImportVariant { size: string; colour: string; sku: string; opening_qty: number; cost_paise: number | null; reorder_level: number; max_stock: number | null; mrp_paise: number | null; price_paise: number | null }
export interface ImportProduct {
  key: string; id: string | null; brand_name: string; name: string; category_id: string; category_label: string;
  mrp_paise: number; price_paise: number; hsn_code: string | null; size_set_id: string | null;
  variants: ImportVariant[]; rows: number[];
}
export interface ParseResult { products: ImportProduct[]; problems: Problem[]; newColours: string[]; numericSkus: number; rowCount: number }

type Cell = string | number | boolean | Date | null | undefined;
const norm = (v: Cell) => (v == null ? '' : String(v).trim());
const lower = (v: string) => v.toLowerCase().replace(/\s+/g, ' ').replace(/[›>]/g, '>').replace(/\s*>\s*/g, '>');

function money(v: Cell): number {
  if (typeof v === 'number') return Math.round(v * 100);
  const s = norm(v).replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return NaN;
  return Math.round(parseFloat(s) * 100);
}
function int(v: Cell, dflt = 0): number {
  const s = norm(v);
  if (s === '') return dflt;
  const n = Number(s);
  return Number.isInteger(n) ? n : NaN;
}

export function parseRows(sheet: Cell[][], masters: Masters, existingSkus: Set<string>, existing: ExistingProduct[]): ParseResult {
  const problems: Problem[] = [];
  const products = new Map<string, ImportProduct>();
  const newColours = new Set<string>();
  const seenSku = new Map<string, number>();
  let numericSkus = 0;

  // header row: find columns by name (any order, case-insensitive)
  const headerIdx = sheet.findIndex((r) => r.some((c) => lower(norm(c)) === 'sku'));
  if (headerIdx < 0) return { products: [], problems: [{ row: 1, message: 'No header row with an "SKU" column found. Use the template.' }], newColours: [], numericSkus: 0, rowCount: 0 };
  const header = sheet[headerIdx].map((c) => lower(norm(c)));
  const col = (name: string) => header.indexOf(lower(name));
  const cols = Object.fromEntries(TEMPLATE_HEADERS.map((h) => [h, col(h)])) as Record<(typeof TEMPLATE_HEADERS)[number], number>;
  for (const h of ['Product name', 'Category', 'SKU', 'MRP'] as const) {
    if (cols[h] < 0) problems.push({ row: headerIdx + 1, message: `Column "${h}" is missing` });
  }
  if (problems.length) return { products: [], problems, newColours: [], numericSkus: 0, rowCount: 0 };

  const catByLabel = new Map<string, { id: string; label: string; size_set_id: string | null }>();
  for (const o of categoryOptions(masters.categories)) {
    const v = { id: o.id, label: o.label, size_set_id: o.cat.size_set_id };
    catByLabel.set(lower(o.label), v);
    if (!catByLabel.has(lower(o.cat.name))) catByLabel.set(lower(o.cat.name), v);
  }
  const colourNames = new Set(masters.colours.map((c) => c.name.toLowerCase()));
  let rowCount = 0;

  for (let i = headerIdx + 1; i < sheet.length; i++) {
    const r = sheet[i]; const rowNo = i + 1;
    const get = (h: (typeof TEMPLATE_HEADERS)[number]) => (cols[h] >= 0 ? r[cols[h]] : null);
    if (r.every((c) => norm(c) === '')) continue;
    rowCount++;
    const errs: string[] = [];

    const rawSku = get('SKU');
    if (typeof rawSku === 'number') numericSkus++;
    const sku = norm(rawSku).toUpperCase();
    if (!sku) errs.push('SKU is empty');
    else if (!SKU_RE.test(sku)) errs.push(`SKU "${sku}": letters, numbers, / _ - only`);
    else if (existingSkus.has(sku)) errs.push(`SKU ${sku} already exists`);
    else if (seenSku.has(sku)) errs.push(`SKU ${sku} repeats row ${seenSku.get(sku)}`);
    if (sku) seenSku.set(sku, rowNo);

    const name = norm(get('Product name'));
    if (!name) errs.push('Product name is empty');
    const catText = norm(get('Category'));
    const cat = catByLabel.get(lower(catText));
    if (!cat) errs.push(`Category "${catText}" not found`);
    const mrp = money(get('MRP'));
    if (Number.isNaN(mrp)) errs.push('MRP is not a number');
    // Selling price: typed directly, or worked out from Discount % / Discount ₹ (rounded to the rupee), else = MRP
    const pctText = norm(get('Discount %')).replace('%', '').trim();
    const flatText = norm(get('Discount ₹'));
    const priceText = norm(get('Selling price'));
    let price = NaN;
    let fromDiscount = NaN;
    if (pctText !== '') {
      const pct = Number(pctText);
      if (Number.isNaN(pct) || pct < 0 || pct > 100) errs.push('Discount % must be 0 to 100');
      else if (!Number.isNaN(mrp)) fromDiscount = priceFromPercent(mrp, pct);
    } else if (flatText !== '') {
      const flat = money(get('Discount ₹'));
      if (Number.isNaN(flat)) errs.push('Discount ₹ is not a number');
      else if (!Number.isNaN(mrp)) {
        fromDiscount = priceFromFlat(mrp, flat);
        if (Number.isNaN(fromDiscount)) errs.push('Discount ₹ is more than MRP');
      }
    }
    if (priceText !== '') {
      price = money(get('Selling price'));
      if (Number.isNaN(price)) errs.push('Selling price is not a number');
      else if (!Number.isNaN(fromDiscount) && Math.abs(fromDiscount - price) > 100)
        errs.push(`Selling price ₹${price / 100} does not match the discount (₹${fromDiscount / 100})`);
    } else price = Number.isNaN(fromDiscount) ? mrp : fromDiscount;
    if (!Number.isNaN(mrp) && !Number.isNaN(price) && price > mrp) errs.push('Selling price is more than MRP');
    const costCell = norm(get('Cost'));
    const cost = costCell === '' ? null : money(get('Cost'));
    if (cost != null && Number.isNaN(cost)) errs.push('Cost is not a number');
    const qty = int(get('Opening stock'));
    if (Number.isNaN(qty) || qty < 0) errs.push('Opening stock must be a whole number');
    const reorder = int(get('Reorder at'));
    if (Number.isNaN(reorder) || reorder < 0) errs.push('Reorder at must be a whole number');
    const maxCell = norm(get('Max stock'));
    const maxStock = maxCell === '' ? null : int(get('Max stock'));
    if (maxStock != null && (Number.isNaN(maxStock) || maxStock < 0)) errs.push('Max stock must be a whole number');
    else if (maxStock != null && !Number.isNaN(reorder) && maxStock < reorder) errs.push('Max stock is below Reorder at');
    const hsn = norm(get('HSN'));
    if (hsn && !/^[0-9]{4,8}$/.test(hsn)) errs.push('HSN must be 4 to 8 digits');
    const colour = norm(get('Colour'));
    if (colour && !colourNames.has(colour.toLowerCase())) newColours.add(colour);
    const size = norm(get('Size'));

    if (errs.length) { errs.forEach((m) => problems.push({ row: rowNo, message: m })); continue; }

    const brand = norm(get('Brand'));
    const key = `${brand.toLowerCase()}|${name.toLowerCase()}|${cat!.id}`;
    let p = products.get(key);
    if (!p) {
      const ex = existing.find((e) => (e.brand ?? '').toLowerCase() === brand.toLowerCase()
        && e.product_name.toLowerCase() === name.toLowerCase() && e.category_id === cat!.id);
      p = { key, id: ex?.product_id ?? null, brand_name: brand, name, category_id: cat!.id, category_label: cat!.label,
            mrp_paise: ex?.base_mrp ?? mrp, price_paise: ex?.base_price ?? price, hsn_code: hsn || null, size_set_id: cat!.size_set_id, variants: [], rows: [] };
      products.set(key, p);
    }
    if (p.variants.some((v) => v.size.toLowerCase() === size.toLowerCase() && v.colour.toLowerCase() === colour.toLowerCase())) {
      problems.push({ row: rowNo, message: `Size ${size || '—'} / colour ${colour || '—'} repeats in this product` });
      continue;
    }
    p.variants.push({ size, colour, sku, opening_qty: qty, cost_paise: cost, reorder_level: reorder, max_stock: maxStock, mrp_paise: mrp, price_paise: price });
    p.rows.push(rowNo);
  }

  // Every row keeps its own MRP / selling price. A new product takes the price most of its rows have;
  // an existing product keeps its own price (so its old items do not change). Rows that differ get their own price.
  for (const p of products.values()) {
    if (!p.id) {
      const tally = new Map<string, number>();
      for (const v of p.variants) { const k = `${v.mrp_paise}|${v.price_paise}`; tally.set(k, (tally.get(k) ?? 0) + 1); }
      let best = ''; let n = 0;
      for (const [k, c] of tally) if (c > n) { best = k; n = c; }
      if (best) { const [m, pr] = best.split('|').map(Number); p.mrp_paise = m; p.price_paise = pr; }
    }
    for (const v of p.variants) {
      if (v.mrp_paise === p.mrp_paise && v.price_paise === p.price_paise) { v.mrp_paise = null; v.price_paise = null; }
    }
  }

  return { products: [...products.values()], problems, newColours: [...newColours], numericSkus, rowCount };
}
