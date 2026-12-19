// Typed stock notes → stock count. Only what you write is changed; colours you don't write stay as they are.
//   Ankle Length Black 21 is L, 22 is XL, 0 is XXL
//   ankle length black L 21 XL 22 XXL 0
//   ankle length            ← a line with no numbers names the product for the lines below
//   black 21 22 0           ← plain numbers go to the sizes in order (L, XL, XXL)
//   red L-5 XL-3
import type { CatalogueRow } from './catalogue';
import { sizeOptions } from './itemSearch';

type Row = Pick<CatalogueRow, 'variant_id' | 'sku' | 'size' | 'colour' | 'product_id' | 'product_name' | 'brand' | 'category' | 'stock_qty'>;
export interface NoteHit { line: number; text: string; row: Row; qty: number }
export interface NoteProblem { line: number; text: string; why: 'noItem' | 'manyItems' | 'noSize' | 'tooManyNumbers'; detail?: string }

// same size rules as bulk entry (kept here so this file loads without the database client)
const normSize = (s: string) => s.trim().toUpperCase().replace(/\s+/g, '').replace(/^FREESIZE$|^FS$/, 'FREE').replace(/^2XL$/, 'XXL').replace(/^3XL$/, 'XXXL')
  .replace(/^(\d+(?:\.\d+)?)(CMS?)$/, '$1CM').replace(/^(\d+(?:\.\d+)?)(MTRS?|MT|METERS?|METRES?)$/, '$1M');
const lc = (s: string | null | undefined) => (s ?? '').toLowerCase();
const isNum = (w: string) => /^\d+$/.test(w);

export function parseStockNotes(text: string, rows: Row[]): { hits: NoteHit[]; problems: NoteProblem[] } {
  const live = rows.filter((r) => !r.sku.includes('-DEL-'));
  const sizeKey = (s: string) => normSize(s).toLowerCase();
  const knownSizes = new Set(live.map((r) => sizeKey(r.size)).filter(Boolean));
  const hits: NoteHit[] = []; const problems: NoteProblem[] = [];
  let header: string[] = [];

  text.split(/\n/).forEach((raw, i) => {
    const line = i + 1; const shown = raw.trim();
    if (!shown) return;
    const w = lc(shown).replace(/[,;:=()]/g, ' ').replace(/(\d)\s*-\s*/g, '$1 ').replace(/\s*-\s*(\d)/g, ' $1')
      .replace(/\bpcs?\b|\bpieces?\b|\bnos?\b|\bcolou?r\b|\bsize\b/g, ' ').split(/\s+/).filter(Boolean);
    const pairs: { size: string; qty: number }[] = []; const bare: number[] = []; const words: string[] = [];
    for (let k = 0; k < w.length; k++) {
      const a = w[k], b = w[k + 1], c = w[k + 2];
      if (isNum(a) && (b === 'is' || b === 'in' || b === 'for') && c && knownSizes.has(sizeKey(c))) { pairs.push({ size: sizeKey(c), qty: +a }); k += 2; }
      else if (knownSizes.has(sizeKey(a)) && !isNum(a) && b && isNum(b)) { pairs.push({ size: sizeKey(a), qty: +b }); k += 1; }
      else if (knownSizes.has(sizeKey(a)) && isNum(a) && b === 'is') { words.push(a); }
      else if (isNum(a)) bare.push(+a);
      else if (a !== 'is' && a !== '&' && a !== 'and') words.push(a);
    }
    if (!pairs.length && !bare.length) { header = words; return; } // product name line

    const find = (ws: string[]) => {
      const t = ws.filter((x) => x.length >= 2 || isNum(x));
      if (!t.length) return [];
      return live.filter((r) => { const s = [r.brand, r.product_name, r.colour, r.category, r.sku].map(lc).join(' ');
        return t.every((x) => s.includes(x)); });
    };
    let cand = find(words);
    if (header.length && (!cand.length || new Set(cand.map((r) => r.product_id)).size > 1)) { const h = find([...header, ...words]); if (h.length) cand = h; }
    // group by product + colour; prefer a colour written in full ("black" not "black berry")
    const groups = new Map<string, Row[]>();
    for (const r of cand) { const k = `${r.product_id}|${lc(r.colour)}`; groups.set(k, [...(groups.get(k) ?? []), r]); }
    let list = [...groups.values()];
    if (list.length > 1) {
      const all = ` ${[...header, ...words].join(' ')} `;
      const exact = list.filter((g) => g[0].colour && all.includes(` ${lc(g[0].colour)} `));
      if (exact.length) list = exact;
      if (list.length > 1) { const longest = Math.max(...list.map((g) => lc(g[0].colour).length)); list = list.filter((g) => lc(g[0].colour).length === longest); }
    }
    if (!list.length) { problems.push({ line, text: shown, why: 'noItem' }); return; }
    if (list.length > 1) { problems.push({ line, text: shown, why: 'manyItems',
      detail: list.slice(0, 4).map((g) => [g[0].brand, g[0].product_name, g[0].colour].filter(Boolean).join(' ')).join(' / ') }); return; }
    const g = list[0];
    const bySize = new Map(g.map((r) => [sizeKey(r.size), r]));
    for (const p of pairs) {
      const r = bySize.get(p.size);
      if (r) hits.push({ line, text: shown, row: r, qty: p.qty }); else problems.push({ line, text: shown, why: 'noSize', detail: p.size.toUpperCase() });
    }
    if (bare.length) {
      const order = sizeOptions(g).filter((s) => !pairs.some((p) => p.size === sizeKey(s)));
      if (bare.length > order.length) problems.push({ line, text: shown, why: 'tooManyNumbers', detail: order.join(', ') || '—' });
      bare.slice(0, order.length).forEach((q, k) => hits.push({ line, text: shown, row: bySize.get(sizeKey(order[k]))!, qty: q }));
    }
  });
  return { hits, problems };
}

/** Sizes and colours of the written products that are not in the notes → 0 (out of stock). */
export function missingToZero(hits: NoteHit[], rows: Row[]): Row[] {
  const products = new Set(hits.map((h) => h.row.product_id));
  const written = new Set(hits.map((h) => h.row.variant_id));
  return rows.filter((r) => products.has(r.product_id) && !written.has(r.variant_id) && !r.sku.includes('-DEL-'));
}
