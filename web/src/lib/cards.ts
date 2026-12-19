// Brand shade cards (card no. → colour) and the fixed SKU rule (size prefix + card no.). No AI: same input → same answer.
import { supabase } from './supabase';

export interface Card { id: string; brand: string; card_no: string; colour_id: string }
export interface SkuRule { on: boolean; prefixes: Record<string, string> }
export interface CardSetup { cards: Card[]; rule: SkuRule; colourName: Record<string, string> }

export async function loadCards(): Promise<CardSetup> {
  const [c, s, k] = await Promise.all([
    supabase.from('colour_card').select('*').order('brand').order('card_no'),
    supabase.from('setting').select('value').eq('key', 'sku_rule').maybeSingle(),
    supabase.from('colour').select('id,name'),
  ]);
  const rule = (s.data?.value as SkuRule | undefined) ?? { on: false, prefixes: {} };
  return { cards: (c.data as Card[]) ?? [], rule: { on: !!rule.on, prefixes: rule.prefixes ?? {} },
    colourName: Object.fromEntries(((k.data ?? []) as { id: string; name: string }[]).map((x) => [x.id, x.name])) };
}

export const cleanCard = (s: string) => s.trim().toUpperCase().replace(/^(CARD|NO\.?|#)\s*/i, '').replace(/\s+/g, '');

/** The card for this brand (a brand's own chart first, then the any-brand chart). */
export function findCard(cards: Card[], brand: string, cardNo: string): Card | undefined {
  const no = cleanCard(cardNo); if (!no) return undefined;
  const b = brand.trim().toLowerCase();
  const same = (c: Card) => cleanCard(c.card_no) === no || cleanCard(c.card_no).replace(/^0+/, '') === no.replace(/^0+/, '');
  return cards.find((c) => c.brand.toLowerCase() === b && same(c)) ?? cards.find((c) => !c.brand && same(c));
}

export function skuFor(rule: SkuRule, size: string, cardNo: string): string {
  const p = rule.prefixes[size.trim().toUpperCase()];
  // card "01" and card "1" are the same card → L 01, XL 001, XXL 0001 (never L 001, which is XL's)
  let no = cleanCard(cardNo).replace(/^0+(?=.)/, '');
  // ones-style prefixes (1, 11, 111 — Ankle Length) need 2-digit cards, else card 1 XL (111) = card 11 L (111)
  if (p && /[1-9]/.test(p) && /^\d$/.test(no)) no = `0${no}`;
  return rule.on && p != null && no ? `${p}${no}` : '';
}

/** Fill colour from the card and SKU from the rule. Typed colours/SKUs are kept when there is no card. */
export function applyCards<T extends { brand: string; size: string; colour: string; sku: string; card: string }>(rows: T[], setup: CardSetup | null): T[] {
  if (!setup) return rows;
  return rows.map((r) => {
    if (!r.card.trim()) return r;
    const c = findCard(setup.cards, r.brand, r.card);
    const colour = c ? setup.colourName[c.colour_id] ?? r.colour : r.colour;
    const sku = skuFor(setup.rule, r.size, r.card) || r.sku;
    return { ...r, card: cleanCard(r.card), colour, sku };
  });
}

export type CardIssue = 'unknownCard' | 'noPrefix';
export function cardIssues(r: { brand: string; size: string; card: string }, setup: CardSetup | null): CardIssue[] {
  if (!setup || !r.card.trim()) return [];
  const out: CardIssue[] = [];
  if (!findCard(setup.cards, r.brand, r.card)) out.push('unknownCard');
  if (setup.rule.on && setup.rule.prefixes[r.size.trim().toUpperCase()] == null) out.push('noPrefix');
  return out;
}

/** SKUs that two different items would share — found before saving, so nothing is skipped quietly. */
export function skuClashes<T extends { sku: string; size: string; colour: string; card?: string }>(rows: T[], existing: Map<string, string> = new Map()): string[] {
  const seen = new Map<string, T>(); const out: string[] = [];
  const label = (r: T) => `${r.colour || (r.card ? `card ${r.card}` : '')} ${r.size}`.trim();
  for (const r of rows) {
    const k = r.sku.trim().toUpperCase(); if (!k) continue;
    const o = seen.get(k);
    if (o) out.push(`SKU ${k}: ${label(o)} and ${label(r)} get the same number`);
    else if (existing.has(k)) out.push(`SKU ${k}: ${label(r)} — this number is already ${existing.get(k)}`);
    seen.set(k, r);
  }
  return out;
}
