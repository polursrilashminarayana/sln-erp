// Shared state for the boutique website: catalogue, extras, cart, wishlist, coupon, login, language.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { cardsByPrice, forWebsite, type Card, type CartLine, type Product, type Site } from '../shop/cart';
import type { SLang } from '../shop/i18n';
import { call, getSession, load, loadExtras, save, setSession, type Extra, type Review, type Session, type SiteExtra } from './api';
import { DICT, fill, type Key } from './i18n';
import type { Offer } from './offers';

export interface Store {
  t: (k: Key, v?: Record<string, string | number>) => string; lang: SLang; setLang: (l: SLang) => void;
  site: Site | null; products: Product[] | null; cards: Card[]; groups: string[];
  extra: Map<string, Extra>; siteX: SiteExtra; offers: Offer[]; topReviews: Review[];
  cart: CartLine[]; setCart: (f: (c: CartLine[]) => CartLine[]) => void;
  wish: string[]; toggleWish: (k: string) => void;
  coupon: string; setCoupon: (c: string) => void;
  session: Session | null; setLogin: (s: Session | null) => void;
  recent: string[]; seen: (productId: string) => void;
  toast: (s: string) => void; toastMsg: string;
  quick: Card | null; setQuick: (c: Card | null) => void;
  failed: boolean;
  /** website settings have arrived (the home banner waits for them, so old words never flash) */ ready: boolean;
}
const Ctx = createContext<Store | null>(null);
export const useStore = () => useContext(Ctx)!;

export function StoreProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<SLang>(() => (localStorage.getItem('shop.lang') as SLang) || 'en');
  const [site, setSite] = useState<Site | null>(null);
  const [products, setProducts] = useState<Product[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [extra, setExtra] = useState<Map<string, Extra>>(new Map());
  const [siteX, setSiteX] = useState<SiteExtra>({ occasions: [], lookbook: [], size_charts: {} });
  const [offers, setOffers] = useState<Offer[]>([]);
  const [topReviews, setTop] = useState<Review[]>([]);
  const [cart, setCartS] = useState<CartLine[]>(() => load('shop.cart', []));
  const [wish, setWish] = useState<string[]>(() => load('shop.wish', []));
  const [coupon, setCouponS] = useState<string>(() => load('shop.coupon', ''));
  const [session, setS] = useState<Session | null>(getSession());
  const [recent, setRecent] = useState<string[]>(() => load('shop.recent', []));
  const [toastMsg, setToast] = useState('');
  const [quick, setQuick] = useState<Card | null>(null);

  useEffect(() => {
    void (async () => {
      const extras = loadExtras();
      const [s, c] = await Promise.all([call<Site>('site_public'), call<Product[]>('shop_catalogue')]);
      if (!s.data || !c.data) { setFailed(true); return; }
      setSite(s.data); setProducts(forWebsite(c.data));
      const x = await extras;
      setExtra(x.extra); setSiteX(x.site); setOffers(x.offers); setTop(x.top); setReady(true);
    })();
  }, []);
  useEffect(() => { save('shop.cart', cart); }, [cart]);
  useEffect(() => { save('shop.wish', wish); }, [wish]);
  useEffect(() => { save('shop.coupon', coupon); }, [coupon]);
  useEffect(() => { localStorage.setItem('shop.lang', lang); document.documentElement.lang = lang; }, [lang]);
  useEffect(() => { if (toastMsg) { const id = setTimeout(() => setToast(''), 2400); return () => clearTimeout(id); } }, [toastMsg]);

  const cards = useMemo(() => cardsByPrice(products ?? []), [products]);
  const groups = useMemo(() => [...new Set((products ?? []).map((p) => p.group))], [products]);
  const value: Store = {
    t: (k, v) => (v ? fill(DICT[lang][k] ?? DICT.en[k], v) : DICT[lang][k] ?? DICT.en[k]), lang, setLang,
    site, products, cards, groups, extra, siteX, offers, topReviews,
    cart, setCart: (f) => setCartS(f),
    wish, toggleWish: (k) => setWish((w) => (w.includes(k) ? w.filter((x) => x !== k) : [...w, k])),
    coupon, setCoupon: setCouponS,
    session, setLogin: (s) => { setSession(s); setS(s); },
    recent, seen: (id) => setRecent((r) => { const n = [id, ...r.filter((x) => x !== id)].slice(0, 12); save('shop.recent', n); return n; }),
    toast: setToast, toastMsg, quick, setQuick, failed, ready,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
