// Many products at once, each with its own price and its own sizes + pieces. No AI: same text → same result.
//   open top price 215 size m-10, l-20, xl-5, xxl-2
//   jeen pant mrp 350 price 325 cost 240 size 28-1, 30-2, 36-7, 40-1
//   brand fly feel product open top price 215 size m-10-101, l-20-102   (size-pieces-SKU)
//   open top price 215 L 335-1, 445-2  XL 501-3                         (a size, then SKU-pieces: two items in size L)
//   fly feel open top price 215 m 10 sku 101 l 20 sku 102              (a brand you already have is found by itself)
// Products may be on separate lines or one after another on the same line.
import { emptyRow, normSize, sizeRank, type QRow } from './quickEntry';

/** mrp / cost on a size: that size's own (e.g. XXL dearer); empty = the product's */
/** price: this size line's own selling price (e.g. L ₹335 ×1 and L ₹445 ×2 are two lines); empty = the product's */
export interface MaSize { size: string; qty: string; sku: string; mrp?: string; cost?: string; price?: string; pend?: string; code?: string }
export interface MaProduct { name: string; brand: string; category: string; mrp: string; price: string; cost: string; sizes: MaSize[] }

const LETTER = /^(nb|xxs|xs|s|m|l|xl|xxl|xxxl|[2-6]xl|free|fs|freesize)$/;
const isNum = (w: string) => /^\d+(\.\d+)?$/.test(w);
const KEY: Record<string, 'mrp' | 'price' | 'cost' | 'size'> = {
  mrp: 'mrp', price: 'price', rate: 'price', sp: 'price', selling: 'price', sale: 'price', விலை: 'price',
  cost: 'cost', cp: 'cost', purchase: 'cost', அடக்கம்: 'cost', size: 'size', sizes: 'size', அளவு: 'size',
};
const NAME = new Set(['product', 'item', 'name', 'பொருள்']);
const SKIP = new Set(['for', 'rs', 'rs.', '₹', 'pcs', 'pc', 'piece', 'pieces', 'nos', 'no', 'qty', 'and', '&']);

export function parseMulti(text: string, knownSizes: string[] = [], brands: string[] = []): MaProduct[] {
  const known = new Set(knownSizes.map((s) => normSize(s)));
  const isSize = (w: string) => LETTER.test(w) || known.has(normSize(w));
  const words = text.toLowerCase()
    .replace(/(?<!(?:mrp|price|rate|sp|selling|cost|cp|purchase)\s*)(?:₹|\brs\.?)\s*(\d)/g, ' price $1') // "₹250" alone = selling price
    .replace(/₹|\brs\.?(?=\s|\d|$)/g, ' ').replace(/[,;:=()|\n\r]/g, ' ')
    .replace(/(^|\s)([a-z0-9.]+)\s*-\s*(\d+)\s*-\s*([0-9a-z/_]+)(?=\s|$)/g, '$1$2 $3 sku $4') // m-10-101 → size, pieces, SKU
    .replace(/(^|\s)(\d+)\s*-\s*(\d+)(?=\s|$)/g, '$1$2~$3')   // 335-1, 28-1 → one "number~number" word (SKU-pieces after a size, else size-pieces)
    .replace(/(\S)\s*-\s*(\d)/g, '$1 $2')          // m-10, l -20 → "m 10"
    .replace(/(\d)(pcs?|pieces?|nos?)\b/g, '$1')
    .split(/\s+/).filter((w) => w && !SKIP.has(w));
  const out: MaProduct[] = [];
  let cur: MaProduct | null = null; let sizeMode = false; let brandMode = false;
  let skuSize = '';   // "L 335-1, 445-2": the size the number-pieces pairs belong to
  let code = ''; let codeUsed = false;   // "sku optl": the SKU of the size the next pairs belong to
  const pair = (w?: string) => !!w && /^\d+~\d+$/.test(w);
  const fresh = (): MaProduct => ({ name: '', brand: '', category: '', mrp: '', price: '', cost: '', sizes: [] });
  const started = (p: MaProduct | null) => !!p && (p.sizes.length > 0 || !!p.price || !!p.mrp || !!p.cost);
  for (let i = 0; i < words.length; i++) {
    const w = words[i]; const nx = words[i + 1];
    const k = KEY[w];
    if (pair(w)) {   // "335-1" after a size = SKU 335, 1 piece; otherwise "28-1" = size 28, 1 piece
      const [a, b] = w.split('~');
      if (!cur) { cur = fresh(); out.push(cur); }
      // the first number is a price or an SKU — decided when the product is finished (see below)
      if (skuSize) { cur.sizes.push({ size: skuSize, qty: String(Number(b)), sku: '', pend: a, ...(code ? { code } : {}) }); if (code) codeUsed = true; }
      else cur.sizes.push({ size: normSize(a), qty: String(Number(b)), sku: '' });
      continue;
    }
    let j = i + 1; while (words[j] === 'size' || words[j] === 'sizes' || words[j] === 'sku') j++;
    if (pair(words[j]) && (isSize(w) || isNum(w))) {   // a size with number-pieces after it
      if (!cur) { cur = fresh(); out.push(cur); }
      if (codeUsed) { code = ''; codeUsed = false; }
      skuSize = normSize(w); i = j - 1; continue;
    }
    if (w === 'sku' || w === 'code') {
      if (nx && (pair(nx) || isSize(nx))) continue;   // "sku L 335-1" / "L sku 335-1"
      const last = cur?.sizes[cur.sizes.length - 1];
      if (nx && last && !last.sku && !last.pend && !skuSize) { last.sku = nx.toUpperCase(); i++; continue; }   // "m 10 sku 101"
      if (nx) { code = nx.toUpperCase(); codeUsed = false; i++; }   // "sku optl for L size 335-1, 445-2"
      continue;
    }
    if (w === 'brand' || w === 'பிராண்ட்') {
      if (started(cur) || cur?.name) { cur = fresh(); out.push(cur); sizeMode = false; }
      if (!cur) { cur = fresh(); out.push(cur); }
      brandMode = true; continue;
    }
    if (NAME.has(w) && cur && brandMode) { brandMode = false; continue; }
    if (k) { brandMode = false; skuSize = ''; code = ''; }
    if (k === 'size') { sizeMode = true; if (!cur) { cur = fresh(); out.push(cur); } continue; }
    if (k) {
      if (!cur) { cur = fresh(); out.push(cur); }
      if (nx && isNum(nx)) { cur[k] = String(Number(nx)); i++; }
      sizeMode = false; continue;
    }
    // a size followed by its pieces: "m 10", "28 1" (number sizes only after the word "size")
    if (nx && isNum(nx) && (isSize(w) && !isNum(w) || (sizeMode && isNum(w)) || (isNum(w) && known.has(normSize(w)) && started(cur) && cur!.sizes.length > 0))) {
      if (!cur) { cur = fresh(); out.push(cur); }
      cur.sizes.push({ size: normSize(w), qty: String(Math.round(Number(nx))), sku: '' });
      skuSize = ''; i++; continue;
    }
    // a word of a product name: a new product starts once the one before has a price or sizes
    if (started(cur)) { cur = fresh(); out.push(cur); sizeMode = false; brandMode = false; code = ''; }
    skuSize = '';
    if (!cur) { cur = fresh(); out.push(cur); }
    if (brandMode) cur.brand = cur.brand ? `${cur.brand} ${w}` : w;
    else cur.name = cur.name ? `${cur.name} ${w}` : w;
  }
  // "L 335-1": with an SKU written for the size (sku optl) or no one price for the product → ₹335 for 1 piece;
  // a product with its own price and no SKU code → SKU 335, 1 piece
  for (const p of out) for (const z of p.sizes) if (z.pend) {
    if (z.code || !(p.price || p.mrp)) { z.price = z.pend; z.sku = z.code ?? ''; } else z.sku = z.pend.toUpperCase();
    delete z.pend; delete z.code;
  }
  // "brand fly feel open top …" with no "product" word: a brand you already have ends where it matches, else its first word
  const known_b = [...brands].sort((a, z) => z.length - a.length);
  for (const p of out) {
    if (p.brand && !p.name) {
      const hit = known_b.find((b) => p.brand === b.toLowerCase() || p.brand.startsWith(`${b.toLowerCase()} `));
      const cut = hit ? hit.length : p.brand.indexOf(' ');
      if (cut > 0 && cut < p.brand.length) { p.name = p.brand.slice(cut).trim(); p.brand = p.brand.slice(0, cut); }
    } else if (!p.brand && p.name) {   // a brand you already have, written first: "fly feel open top"
      const hit = known_b.find((b) => p.name.startsWith(`${b.toLowerCase()} `));
      if (hit) { p.brand = p.name.slice(0, hit.length); p.name = p.name.slice(hit.length).trim(); }
    }
    if (p.brand) p.brand = (brands.find((b) => b.toLowerCase() === p.brand) ?? p.brand).replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return out.filter((p) => p.name || p.sizes.length).map((p) => ({ ...p, name: p.name.replace(/\b\w/g, (c) => c.toUpperCase()) }));
}

/** The category whose name matches a word of the product name: "Open Top" → "… › Tops", "Jeen Pant" → "… › Pants". */
export function guessCategory(name: string, categories: string[]): string {
  const stem = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/(es|s)$/, '');
  const ws = name.split(/\s+/).map(stem).filter((w) => w.length >= 3);
  const leaf = (c: string) => stem(c.split(' › ').pop() ?? c);
  for (const w of [...ws].reverse()) {   // the last word names the kind of garment ("open TOP", "jeen PANT")
    const hit = categories.find((c) => leaf(c) === w) ?? categories.find((c) => leaf(c).startsWith(w) || w.startsWith(leaf(c)) && leaf(c).length >= 3);
    if (hit) return hit;
  }
  return '';
}

/** Next free number SKUs, starting at `from`, skipping SKUs already used. */
export function fillSkus(list: MaProduct[], from: number, used: Set<string>): MaProduct[] {
  let n = Math.max(1, Math.floor(from) || 1);
  const taken = new Set([...used].map((s) => s.toUpperCase()));
  list.forEach((p) => p.sizes.forEach((s) => { if (s.sku.trim()) taken.add(s.sku.trim().toUpperCase()); }));
  return list.map((p) => ({ ...p, sizes: p.sizes.map((s) => {
    if (s.sku.trim()) return s;
    while (taken.has(String(n))) n++;
    taken.add(String(n));
    return { ...s, sku: String(n++) };
  }) }));
}

/** Suggested first SKU: one more than the biggest plain number SKU (leading-zero chart SKUs like 0054 are left out). */
export function nextSkuNumber(used: Iterable<string>): number {
  let max = 0;
  for (const s of used) if (/^[1-9]\d{0,7}$/.test(s)) max = Math.max(max, Number(s));
  return max + 1;
}

/** One row per size, for the usual check-and-save step. A blank MRP = the selling price. */
export function multiRows(list: MaProduct[]): QRow[] {
  return list.flatMap((p) => p.sizes.map((s) => ({ ...emptyRow(), brand: p.brand.trim(), name: p.name.trim(), category: p.category,
    size: s.size, sku: s.sku.trim().toUpperCase(), mrp: s.mrp || (s.price ? s.price : p.mrp || p.price), price: s.price || p.price || p.mrp, cost: s.cost || p.cost, qty: s.qty })));
}

// ── AI reading (photo of notes / bill, or messy text) → tidied by fixed rules ──
export interface AiProduct { brand?: string; name?: string; category?: string; mrp?: number | string; price?: number | string; cost?: number | string; sizes?: { size?: string; qty?: number | string; sku?: string; price?: number | string; mrp?: number | string; cost?: number | string }[] }

const money = (v: unknown) => { const n = Number(String(v ?? '').replace(/[^\d.]/g, '')); return n > 0 ? String(Math.round(n * 100) / 100) : ''; };
const titleCase = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase().replace(/(^|[\s-])\S/g, (c) => c.toUpperCase());

/** Tidy what the AI read and add it to the list: clean names, sizes, prices; category from your list only;
 *  same product + same price → one product with sizes added up; sizes in order (S, M, L … / 28, 30 …). */
export function arrange(list: MaProduct[], ai: AiProduct[], categories: string[], brands: string[] = []): MaProduct[] {
  const out = list.map((p) => ({ ...p, sizes: p.sizes.map((s) => ({ ...s })) }));
  for (const a of ai) {
    const name = titleCase(String(a.name ?? ''));
    if (!name) continue;
    const rawBrand = String(a.brand ?? '').trim();
    const brand = brands.find((b) => b.toLowerCase() === rawBrand.toLowerCase()) ?? titleCase(rawBrand);
    const mrp = money(a.mrp), price = money(a.price), cost = money(a.cost);
    const want = String(a.category ?? '').trim().toLowerCase();
    const category = categories.find((c) => c.toLowerCase() === want) ?? categories.find((c) => (c.split(' › ').pop() ?? '').toLowerCase() === want) ?? guessCategory(name, categories);
    const key = (p: MaProduct) => [p.brand, p.name, p.mrp || p.price, p.price || p.mrp].join('|').toLowerCase();
    const fresh: MaProduct = { name, brand, category, mrp, price, cost, sizes: [] };
    let p = out.find((x) => key(x) === key(fresh));
    if (!p) { p = fresh; out.push(p); } else { if (!p.category) p.category = category; if (!p.cost) p.cost = cost; }
    for (const s of a.sizes ?? []) {
      const size = normSize(String(s.size ?? '')); const qty = Math.max(0, Math.round(Number(String(s.qty ?? '').replace(/[^\d.]/g, '')) || 0));
      const sku = String(s.sku ?? '').trim().toUpperCase().replace(/[^0-9A-Z/_-]/g, '');
      const sMrp = money(s.mrp), sCost = money(s.cost), sPrice = money(s.price);
      if (!size) continue;
      const own = { ...(sPrice && sPrice !== p.price ? { price: sPrice } : {}), ...(sMrp && sMrp !== (p.mrp || p.price) ? { mrp: sMrp } : {}), ...(sCost && sCost !== p.cost ? { cost: sCost } : {}) };
      const lp = own.price ?? '';
      // same size + same SKU + same price → pieces added; a different price is its own line
      const have = p.sizes.find((x) => x.size === size && (x.price ?? '') === lp && (!sku || !x.sku || x.sku === sku));
      if (have) { have.qty = String((Number(have.qty) || 0) + qty); if (!have.sku) have.sku = sku; Object.assign(have, own); } else p.sizes.push({ size, qty: String(qty), sku, ...own });
    }
  }
  return out.map((p) => ({ ...p, sizes: [...p.sizes].sort((a, b) => sizeRank(a.size) - sizeRank(b.size) || a.size.localeCompare(b.size) || Number(a.price ?? 0) - Number(b.price ?? 0)) }));
}

// ── Price rules: "215 price is mrp 265, cost 125" (all sizes) or "… for xl xxl" (only those sizes) ──
/** price = selling price the rule is for ('' = any price); sizes empty = all sizes; product empty = every product at that price.
 *  mrp / cost: a rupee amount ("265") or a percentage of the selling price:
 *  "+15%" (or "*15%") = price + 15% · "/55%" = price ÷ 1.55 (cost + 55% = price) · "55%" = 55% of price · "-40%" = price − 40% */
export interface PriceRule { price: string; mrp: string; cost: string; sizes: string[]; product: string }

/** Round-off for amounts worked out from a %: '1' whole rupee, '5' / '10' nearest 5 / 10, '9' up to the next amount ending in 9 (247 → 249). */
export type RoundOff = '1' | '5' | '10' | '9';
export function roundOff(r: number, mode: RoundOff = '1'): number {
  if (mode === '9') return Math.ceil((r - 9) / 10) * 10 + 9;
  const step = Number(mode) || 1;
  return Math.max(step, Math.round(r / step) * step);
}

/** The rupees a rule gives for a selling price, rounded off. '' if it can't be worked out. */
export function ruleValue(v: string, price: number, mode: RoundOff = '1'): string {
  const t = v.replace(/\s+/g, '').replace(/[x×]/g, '*').replace(/÷/g, '/');
  if (/^\d+(\.\d+)?$/.test(t)) return String(Number(t));
  const m = t.match(/^([*+\/-]?)(\d+(?:\.\d+)?)%$/);
  if (!m || !(price > 0)) return '';
  const pc = Number(m[2]) / 100;
  const r = m[1] === '*' || m[1] === '+' ? price * (1 + pc) : m[1] === '/' ? price / (1 + pc) : m[1] === '-' ? price * (1 - pc) : price * pc;
  return r > 0 ? String(roundOff(r, mode)) : '';
}
const isPct = (v: string) => v.includes('%');
const pctText = (v: string) => { const m = v.replace(/\s+/g, '').match(/^([*+\/-]?)(\d+(?:\.\d+)?)%$/); if (!m) return v;
  return m[1] === '*' || m[1] === '+' ? `+${m[2]}%` : m[1] === '/' ? `÷${(1 + Number(m[2]) / 100).toFixed(2).replace(/0$/, '')}` : m[1] === '-' ? `−${m[2]}%` : `${m[2]}% of price`; };

const FILLER = new Set(['is', 'are', 'the', 'for', 'all', 'size', 'sizes', 'and', 'to', 'fix', 'set', 'make', 'at', 'of', 'then', 'with', 'items', 'item', 'products', 'product',
  'only', 'every', 'each', 'when', 'if', 'selling', 'sale', 'means', 'put', 'rs', 'pcs', 'piece', 'pieces', 'in', 'on', 'it', 'its', 'tag', 'other', 'others', 'except']);

/** Reads a rule typed in plain words. Returns null when it has no selling price, or neither MRP nor cost. */
export function parseRule(text: string, knownSizes: string[] = []): PriceRule | null {
  const known = new Set(knownSizes.map((s) => normSize(s)));
  let src = text.toLowerCase().replace(/÷/g, '/').replace(/×/g, '*');
  let fMrp = '', fCost = '';
  // "mrp is 215*15%", "mrp +15%", "cost 215/55%", "cost is 55% of", "cost -40%"
  src = src.replace(/\b(mrp|cost|cp)\s*(?:is|=|:)?\s*(?:\d+(?:\.\d+)?\s*)?([*x+\/-]?)\s*(\d+(?:\.\d+)?)\s*%(?:\s*of)?/g, (_all, k: string, op: string, n: string) => {
    const f = `${op === 'x' ? '*' : op}${n}%`; if (k === 'mrp') fMrp = f; else fCost = f; return ' ';
  });
  const anyPrice = /\b(all|any|every)\s+(prices?|rates?)\b/.test(src);
  const w = src.replace(/₹/g, ' ').replace(/[,;:=()|→>\-/]+/g, ' ').split(/\s+/).filter(Boolean);
  let price = '', mrp = '', cost = ''; const sizes: string[] = []; const words: string[] = []; const bare: string[] = [];
  let afterFor = false;
  for (let i = 0; i < w.length; i++) {
    const a = w[i]; const k = KEY[a]; const num = (x?: string) => (x && isNum(x) ? String(Number(x)) : '');
    if (k === 'price' || k === 'mrp' || k === 'cost') {
      let v = num(w[i + 1]); if (v) i++;
      else if (w[i + 1] === 'is' && num(w[i + 2])) { v = num(w[i + 2]); i += 2; }
      else if (k === 'price' && bare.length) v = bare.pop()!;   // "215 price"
      if (v) { if (k === 'price') price = v; else if (k === 'mrp') mrp = v; else cost = v; }
      continue;
    }
    if (a === 'for' || a === 'size' || a === 'sizes') { afterFor = true; continue; }
    if (LETTER.test(a) || (afterFor && isNum(a) && (known.has(normSize(a)) || Number(a) < 200))) { sizes.push(normSize(a)); continue; }
    if (isNum(a)) { bare.push(String(Number(a))); continue; }
    if (!FILLER.has(a)) words.push(a);
  }
  if (fMrp) mrp = fMrp; if (fCost) cost = fCost;
  if (!price && bare.length && !anyPrice) price = bare.shift()!;
  if (!mrp && !cost) return null;
  if (!price && !(isPct(mrp) || isPct(cost))) return null;   // a rupee rule needs its selling price; a % rule may be for any price
  return { price, mrp, cost, sizes: [...new Set(sizes)], product: words.filter((x) => !['price', 'prices', 'rate', 'rates', 'any'].includes(x)).join(' ') };
}

export function ruleText(r: PriceRule, round: { mrp?: RoundOff; cost?: RoundOff } = {}): string {
  const p = Number(r.price);
  const part = (label: string, v: string, m?: RoundOff) => (!v ? '' : !isPct(v) ? `${label} ${v}` : `${label} ${pctText(v)}${p ? ` = ${ruleValue(v, p, m)}` : ''}`);
  return `${r.product ? `${titleCase(r.product)} ` : ''}${r.price ? `₹${r.price}` : 'any price'} → ${[part('MRP', r.mrp, round.mrp), part('cost', r.cost, round.cost)].filter(Boolean).join(', ')} · ${r.sizes.length ? r.sizes.join(', ') : 'all sizes'}`;
}

/** Puts MRP / cost on every product (or only the named sizes) whose selling price matches a rule. Rules for sizes win over all-size rules. */
export function applyRules(list: MaProduct[], rules: PriceRule[], round: { mrp?: RoundOff; cost?: RoundOff } = {}): MaProduct[] {
  // any-price rules first, then rules for one price; all-sizes before some sizes — the more exact rule wins
  const order = [...rules].sort((a, b) => (a.price ? 1 : 0) - (b.price ? 1 : 0) || a.sizes.length - b.sizes.length);
  return list.map((p0) => {
    const p = { ...p0, sizes: p0.sizes.map((s) => ({ ...s })) };
    const sp = Number(p.price || p.mrp);
    for (const r of order) {
      if (r.product && !r.product.split(' ').every((x) => `${p.brand} ${p.name}`.toLowerCase().includes(x))) continue;
      if (sp && (!r.price || Number(r.price) === sp) && !r.sizes.length) {
        const m = r.mrp ? ruleValue(r.mrp, sp, round.mrp) : ''; const c = r.cost ? ruleValue(r.cost, sp, round.cost) : '';
        if (m) p.mrp = m; if (c) p.cost = c;
      }
      // lines with their own price, and size rules: each line by its own selling price
      for (const s of p.sizes) {
        const own = Number(s.price || 0); const lp = own || sp;
        if (!lp || (r.price && Number(r.price) !== lp)) continue;
        if (r.sizes.length ? !r.sizes.includes(s.size) : !own) continue;
        const m = r.mrp ? ruleValue(r.mrp, lp, round.mrp) : ''; const c = r.cost ? ruleValue(r.cost, lp, round.cost) : '';
        if (m) s.mrp = m; if (c) s.cost = c;
      }
    }
    for (const s of p.sizes) { if (s.price && s.price === p.price) delete s.price; if (s.mrp && !s.price && s.mrp === (p.mrp || p.price)) delete s.mrp; if (s.cost && s.cost === p.cost) delete s.cost; }
    return p;
  });
}

/** The same SKU on lines with different prices (OPTL ₹335, OPTL ₹445) → SKU + price (OPTL335, OPTL445), so each price is its own item. */
export function skuByPrice(list: MaProduct[]): MaProduct[] {
  const lines = list.flatMap((p) => p.sizes.map((s) => ({ s, price: s.price || p.price || p.mrp })));
  const prices = new Map<string, Set<string>>();
  for (const { s, price } of lines) if (s.sku) { const k = s.sku.toUpperCase(); if (!prices.has(k)) prices.set(k, new Set()); prices.get(k)!.add(price); }
  return list.map((p) => ({ ...p, sizes: p.sizes.map((s) => {
    const pr = s.price || p.price || p.mrp; const k = s.sku.toUpperCase();
    return s.sku && (prices.get(k)?.size ?? 0) > 1 && pr && !k.endsWith(pr) ? { ...s, sku: `${k}${pr}` } : s;
  }) }));
}
