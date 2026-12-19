// Website AI client: talks to the shop-ai server function (the Gemini key stays on the server).
import type { Card } from '../shop/cart';

const URL_ = import.meta.env.VITE_SUPABASE_URL as string;
const KEY = import.meta.env.VITE_SUPABASE_KEY as string;
const headers = { 'Content-Type': 'application/json', apikey: KEY, Authorization: `Bearer ${KEY}` };

export type AiLang = 'en' | 'ta';
export type AiAction = 'none' | 'track' | 'callback' | 'whatsapp' | 'call' | 'complaint';
export interface AiAnswer { error?: string; ids?: string[]; reply?: string; whatsapp?: boolean; action?: AiAction; understood?: string; seen?: string;
  size?: string; reason?: string; summary?: string; liked?: string[]; watch?: string[] }

/** Open the website chat and ask a question (optionally about one product). */
export const askAi = (q: string, productId?: string) => window.dispatchEvent(new CustomEvent('ai:ask', { detail: { q, productId } }));

let onP: Promise<boolean> | null = null;
/** Is AI switched on for the website (owner has a key and did not turn it off)? */
export function aiOn(): Promise<boolean> {
  onP ??= fetch(`${URL_}/rest/v1/rpc/shop_ai_on`, { method: 'POST', headers, body: '{}' }).then((r) => r.json()).then((v) => v === true).catch(() => false);
  return onP;
}

export async function shopAi(action: 'chat' | 'search' | 'photo' | 'look' | 'size' | 'reviews', body: Record<string, unknown>): Promise<AiAnswer> {
  try {
    const r = await fetch(`${URL_}/functions/v1/shop-ai`, { method: 'POST', headers, body: JSON.stringify({ action, ...body }) });
    return (await r.json()) as AiAnswer;
  } catch { return { error: 'network' }; }
}

/** First card (colour) of each product id, in the given order. */
export function cardsFor(ids: string[] | undefined, cards: Card[]): Card[] {
  const first = new Map<string, Card>();
  for (const c of cards) if (!first.has(c.product.id) || (!first.get(c.product.id)!.anyInStock && c.anyInStock)) first.set(c.product.id, c);
  return (ids ?? []).map((id) => first.get(id)).filter((c): c is Card => !!c);
}

/** Similar items without AI: same category first, then same group; close in price; shared colour; in stock first. */
export function similarCards(cards: Card[], productId: string, n = 12): Card[] {
  const me = cards.filter((c) => c.product.id === productId);
  if (!me.length) return [];
  const p = me[0].product; const price = me[0].price; const colours = new Set(me.map((c) => c.colour.name.toLowerCase()).filter(Boolean));
  const best = new Map<string, { c: Card; s: number }>();
  for (const c of cards) {
    if (c.product.id === productId) continue;
    let s = c.product.category === p.category ? 50 : c.product.group === p.group ? 25 : 0;
    if (!s) continue;
    s += 20 * Math.max(0, 1 - Math.abs(c.price - price) / Math.max(price, 1));
    if (colours.has(c.colour.name.toLowerCase())) s += 10;
    if (c.anyInStock) s += 10;
    if (c.product.brand && c.product.brand === p.brand) s += 5;
    const cur = best.get(c.product.id);
    if (!cur || cur.s < s) best.set(c.product.id, { c, s });
  }
  return [...best.values()].sort((a, b) => b.s - a.s).slice(0, n).map((x) => x.c);
}

/** Photo → small JPEG as base64 (no prefix). */
export async function photoBase64(file: File, maxSide = 900): Promise<string> {
  const img = await createImageBitmap(file);
  const k = Math.min(1, maxSide / Math.max(img.width, img.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
  cv.getContext('2d')!.drawImage(img, 0, 0, cv.width, cv.height);
  return cv.toDataURL('image/jpeg', 0.82).split(',')[1];
}

/** Ask the shop to phone the customer back (shows in the ERP with video-call / visit bookings). */
export async function requestCallback(p: { name: string; mobile: string; slot: string; note: string; lang: AiLang; product_id?: string }): Promise<{ ok?: boolean; error?: string }> {
  try {
    const r = await fetch(`${URL_}/rest/v1/rpc/book_appointment`, { method: 'POST', headers,
      body: JSON.stringify({ p: { kind: 'callback', name: p.name, mobile: p.mobile, slot: p.slot, looking_for: p.note, lang: p.lang, product_id: p.product_id ?? null } }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { error: String((j as { message?: string }).message ?? 'error') };
    return { ok: true };
  } catch { return { error: 'network' }; }
}

/** Shop open now? (India time; default every day 7:00 AM – 10:00 PM) */
export function shopOpenNow(open = 7, close = 22, now = new Date()): boolean {
  const h = (now.getUTCHours() + now.getUTCMinutes() / 60 + 5.5) % 24;
  return h >= open && h < close;
}
