// Talking to the ERP database from the boutique website (no login needed; the customer PIN login is separate).
import { createClient } from '@supabase/supabase-js';
import type { Card, Product } from '../shop/cart';
import type { Offer } from './offers';
import type { RichCfg } from './richCfg';

const URL_ = import.meta.env.VITE_SUPABASE_URL as string;
export const db = createClient(URL_, import.meta.env.VITE_SUPABASE_KEY as string, { auth: { persistSession: false, autoRefreshToken: false } });
export const img = (path: string) => (/^https?:/.test(path) ? path : `${URL_}/storage/v1/object/public/shop/${path}`);
export const LOGO = `${import.meta.env.BASE_URL}logo.png?v=2`;
export const rs = (p: number) => `₹${(p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const load = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } };
export const save = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };
export const wa = (num: string, text: string) => `https://wa.me/91${num.replace(/\D/g, '').slice(-10)}?text=${encodeURIComponent(text)}`;
export const go = (h: string) => { location.hash = h; window.scrollTo({ top: 0 }); };

/** Extra product facts (occasion tags, video, new, rating, "only N left" per item). */
export interface Extra { id: string; tags: string[]; video: string | null; is_new: boolean; rating: number | null; reviews: number; sold: number; left: Record<string, number> | null }
export interface Spot { x: number; y: number; product_id: string; colour_id?: string | null }
export type HeroTheme = 'deepavali' | 'pongal' | 'wedding' | 'plain';
export interface Hero { on: boolean; theme: HeroTheme; kicker?: string; title: string; subtitle?: string; cta?: string; link?: string; bg?: string | null; fg?: string | null }
/** Saree finishing / stitching offered with some products. price in paise (0 = free); charged when the order is confirmed. */
export interface Service { id: string; label: string; price: number; groups: string[]; measure?: boolean }
/** Approximate prices for customers abroad: 1 rupee = rate units. Orders are still charged in rupees. */
export interface Currency { code: string; symbol: string; rate: number }
export interface SiteExtra {
  occasions: { name: string; path: string | null }[];
  lookbook: { title: string; path: string; product_ids: string[]; text?: string; spots?: Spot[] }[];
  sets?: { title: string; text?: string; product_ids: string[] }[];
  hero?: Hero;
  services?: Service[];
  currencies?: Currency[];
  booking?: { on: boolean; video: boolean; visit: boolean; slots: string[]; days_off?: number[]; note?: string };
  size_charts: Record<string, string>;
  hours?: string; trust?: string[];
  rich?: Partial<RichCfg>;
}
export interface Review { name: string; rating: number; body: string | null; at?: string; product?: string; product_id?: string }
export interface Reviews { avg: number | null; count: number; stars: Record<string, number> | null; list: Review[] }
export interface Me { mobile: string; name: string; address: { address: string; city: string; pincode: string } | null;
  orders: { order_no: string; track_key: string; status: string; total: number; created_at: string; items: { description: string; qty: number; product_id: string }[] }[] }

/** Calls a database function; a function that is not there yet (database not updated) just gives null. */
export async function call<T>(fn: string, args?: Record<string, unknown>): Promise<{ data: T | null; error: string | null; missing: boolean }> {
  const { data, error } = await db.rpc(fn, args);
  if (error) {
    const missing = error.code === 'PGRST202' || /Could not find the function|does not exist/i.test(error.message);
    return { data: null, error: error.message, missing };
  }
  return { data: data as T, error: null, missing: false };
}

export async function loadExtras(): Promise<{ extra: Map<string, Extra>; site: SiteExtra; offers: Offer[]; top: Review[] }> {
  const [e, s, o, r] = await Promise.all([call<Extra[]>('shop_extra'), call<SiteExtra>('site_extra_public'), call<Offer[]>('shop_offers'), call<Review[]>('shop_top_reviews')]);
  return {
    extra: new Map((e.data ?? []).map((x) => [x.id, x])),
    site: { occasions: [], lookbook: [], size_charts: {}, ...(s.data ?? {}) },
    offers: o.data ?? [],
    top: r.data ?? [],
  };
}

// customer login token, kept on the phone
export interface Session { token: string; mobile: string; name: string }
export const getSession = () => load<Session | null>('shop.session', null);
export const setSession = (s: Session | null) => (s ? save('shop.session', s) : localStorage.removeItem('shop.session'));

/** Search across a card: name, brand, category, colour, SKU, occasion tags. */
export function matches(c: Card, q: string, extra?: Extra): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = `${c.product.name} ${c.product.brand ?? ''} ${c.product.category} ${c.product.group} ${c.colour.name} ${c.colour.sizes.map((s) => s.sku).join(' ')} ${(extra?.tags ?? []).join(' ')}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

export function youtubeEmbed(url: string): string | null {
  const m = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/|embed\/))([\w-]{11})/);
  return m ? `https://www.youtube-nocookie.com/embed/${m[1]}?rel=0&modestbranding=1` : null;
}

/** Link to a card: product, colour and, when the product has several prices, the price. */
export const cardHref = (c: Card) => `#/p/${c.product.id}/${c.colour.colour_id ?? '-'}${c.at ? `/${c.at}${c.design != null ? `/${c.design}` : ''}` : ''}`;
export const productHref = (p: Product | { id: string }, colourId?: string | null) => `#/p/${p.id}/${colourId ?? '-'}`;
