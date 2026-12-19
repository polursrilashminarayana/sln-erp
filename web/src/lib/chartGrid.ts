// Colour-chart bulk add: one product (brand, name, prices typed once) × every card on the brand's chart × sizes.
// Every card gets a row in every size — quantity 0 when nothing is written. No AI: same input → same rows.
import { cleanCard, skuFor, type CardSetup } from './cards';
import { emptyRow, type QRow } from './quickEntry';

export interface ChartHead { brand: string; name: string; category: string; mrp: string; price: string; cost: string }
export interface ChartCard { card: string; colour: string }

/** Card number without leading zeros: "01" → "1", "054" → "54". */
export const cardNum = (c: string) => cleanCard(c).replace(/^0+(?=.)/, '');

/** "9+5" → 14, "12" → 12, "" → 0. */
export function cellQty(s: string): number {
  return String(s ?? '').split('+').reduce((a, p) => a + (Math.max(0, parseInt(p.replace(/[^\d]/g, ''), 10) || 0)), 0);
}

/** The brand's own chart (or the any-brand chart if it has none), in card-number order. */
export function chartCards(setup: CardSetup | null, brand: string): ChartCard[] {
  if (!setup) return [];
  const b = brand.trim().toLowerCase();
  let list = setup.cards.filter((c) => c.brand.toLowerCase() === b);
  if (!list.length) list = setup.cards.filter((c) => !c.brand);
  const byNo = new Map<string, ChartCard>();
  for (const c of list) byNo.set(cardNum(c.card_no), { card: cardNum(c.card_no), colour: setup.colourName[c.colour_id] ?? '' });
  return [...byNo.values()].sort((a, z) => (parseInt(a.card, 10) || 0) - (parseInt(z.card, 10) || 0) || a.card.localeCompare(z.card));
}

export const qtyKey = (card: string, size: string) => `${cardNum(card)}|${size.toUpperCase()}`;

/** All rows: card by card, each in every size, with the SKU from the rule. */
export function chartRows(head: ChartHead, sizes: string[], cards: ChartCard[], qty: Record<string, string>, setup: CardSetup | null): QRow[] {
  // this screen is the SKU rule itself: use the size prefixes even if the "automatic" tick is off
  const rule = { on: true, prefixes: setup?.rule.prefixes ?? {} };
  const out: QRow[] = [];
  for (const c of cards) for (const s of sizes) {
    out.push({ ...emptyRow(), brand: head.brand.trim(), name: head.name.trim(), category: head.category, size: s.toUpperCase(),
      card: c.card, colour: c.colour, sku: skuFor(rule, s, c.card), mrp: head.mrp, price: head.price, cost: head.cost,
      qty: String(cellQty(qty[qtyKey(c.card, s)] ?? '')) });
  }
  return out;
}
