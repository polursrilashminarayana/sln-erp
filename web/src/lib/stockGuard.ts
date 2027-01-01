// "Bill without stock" switch. ON (also when never set): any item can be billed and its stock goes below 0 until stock is added.
// OFF: a bill cannot take more pieces than the shop has.
import type { CartLine } from './billing';

export const NO_STOCK_KEY = 'bill_without_stock';
export const NO_PRODUCT_KEY = 'bill_without_product';
export const noProductAllowed = (settings: Record<string, unknown> | undefined) => settings?.[NO_PRODUCT_KEY] !== false;
export const noStockAllowed = (settings: Record<string, unknown> | undefined) => settings?.[NO_STOCK_KEY] !== false;

export interface Short { variant_id: string; sku: string; have: number; need: number }

/** Items the bill needs more of than there is. A piece returned on the same bill counts as back in stock. */
export function shortItems(cart: Pick<CartLine, 'variant_id' | 'sku' | 'qty' | 'manual'>[], stock: Map<string, number>): Short[] {
  const need = new Map<string, Short>();
  for (const l of cart) {
    if (l.manual) continue;   // not in the product list: it has no stock to check
    const s = need.get(l.variant_id) ?? { variant_id: l.variant_id, sku: l.sku, have: stock.get(l.variant_id) ?? 0, need: 0 };
    s.need += l.qty;
    need.set(l.variant_id, s);
  }
  return [...need.values()].filter((s) => s.need > 0 && s.need > s.have);
}

export const shortText = (list: Short[], left: string) => list.map((s) => `${s.sku} (${Math.max(0, s.have)} ${left})`).join(', ');
