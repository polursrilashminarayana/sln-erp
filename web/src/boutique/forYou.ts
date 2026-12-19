import type { Card } from '../shop/cart';

/** Picked for you: from what this visitor looked at and saved (no AI call, works offline). */
export function forYou(cards: Card[], recent: string[], wish: string[]): Card[] {
  const seen = new Set([...recent, ...wish.map((w) => w.split(':')[0])]);
  const base = cards.filter((c) => seen.has(c.product.id));
  if (!base.length) return [];
  const groups = new Map<string, number>(); const colours = new Map<string, number>(); let price = 0;
  for (const c of base) { groups.set(c.product.category, (groups.get(c.product.category) ?? 0) + 2); groups.set(c.product.group, (groups.get(c.product.group) ?? 0) + 1); colours.set(c.colour.name, (colours.get(c.colour.name) ?? 0) + 1); price += c.price; }
  price /= base.length;
  const score = (c: Card) => (groups.get(c.product.category) ?? 0) * 3 + (groups.get(c.product.group) ?? 0) + (colours.get(c.colour.name) ?? 0) * 2
    + (Math.abs(c.price - price) < price * 0.4 ? 3 : 0) + (c.anyInStock ? 2 : -10);
  const best = new Map<string, Card>();
  for (const c of cards) if (!seen.has(c.product.id) && (!best.has(c.product.id) || score(c) > score(best.get(c.product.id)!))) best.set(c.product.id, c);
  return [...best.values()].sort((a, b) => score(b) - score(a)).slice(0, 12);
}
