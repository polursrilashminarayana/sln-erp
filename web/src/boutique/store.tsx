// Shared state for the boutique website: catalogue, extras, cart, wishlist, coupon, login, language.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { cardsByPrice, forWebsite, type Card, type CartLine, type Product, type Site } from '../shop/cart';
import type { SLang } from '../shop/i18n';
import { call, getSession, load, loadExtras, save, setSession, type Extra, type Review, type Session, type SiteExtra } from './api';
import { DICT, fill, type Key } from './i18n';
import type { Offer } from './offers';
import { extraWord, LANGS, type UiLang } from './langs';
import { checkCart, MAX_COMPARE, toggleIn } from './extras';

export interface Store {
  t: (k: Key, v?: Record<string, string | number>) => string; /** en or ta: used where only those two exist */ lang: SLang; /** the language chosen */ ui: UiLang; setLang: (l: UiLang) => void;
  /** price of a wishlist item when it was saved */ wishPrice: Record<string, number>;
  site: Site | null; products: Product[] | null; cards: Card[]; groups: string[];
  extra: Map<string, Extra>; siteX: SiteExtra; offers: Offer[]; topReviews: Review[];
  cart: CartLine[]; setCart: (f: (c: CartLine[]) => CartLine[]) => void;
  wish: string[]; toggleWish: (k: string) => void;
  coupon: string; setCoupon: (c: string) => void;
  /** put aside from the bag */ later: CartLine[]; setLater: (f: (c: CartLine[]) => CartLine[]) => void;
  /** bag lines sold out since they were added */ gone: string[]; /** old price of lines whose price changed */ changed: Record<string, number>;
  compare: string[]; toggleCompare: (k: string) => void; clearCompare: () => void;
  session: Session | null; setLogin: (s: Session | null) => void;
  /** only some items are new, so the New label means something */ fewNew: boolean;
  recent: string[]; seen: (productId: string) => void;
  toast: (s: string) => void; toastMsg: string;
  quick: Card | null; setQuick: (c: Card | null) => void;
  failed: boolean;
  /** website settings have arrived (the home banner waits for them, so old words never flash) */ ready: boolean;
}
const Ctx = createContext<Store | null>(null);
export const useStore = () => useContext(Ctx)!;

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ui, setLang] = useState<UiLang>(() => LANGS.find(([k]) => k === localStorage.getItem('shop.lang'))?.[0] ?? 'en');
  const lang: SLang = ui === 'ta' ? 'ta' : 'en';
  const [wishPrice, setWishPrice] = useState<Record<string, number>>(() => load('shop.wishPrice', {}));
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
  const [later, setLater] = useState<CartLine[]>(() => load('shop.later', []));
  const [compare, setCompare] = useState<string[]>(() => load('shop.compare', []));
  const [changed, setChanged] = useState<Record<string, number>>({});
  const [session, setS] = useState<Session | null>(getSession());
  const [recent, setRecent] = useState<string[]>(() => load('shop.recent', []));
  const [toastMsg, setToast] = useState('');
  const [quick, setQuick] = useState<Card | null>(null);

  useEffect(() => {
    void (async () => {
      const extras = loadExtras();
      const [s, c] = await Promise.all([call<Site>('site_public'), call<Product[]>('shop_catalogue')]);
      if (!s.data || !c.data) { setFailed(true); return; }
      const list = forWebsite(c.data);
      setSite(s.data); setProducts(list);
      const bag = checkCart(load('shop.cart', []), list);
      setCartS(bag.cart); setChanged(bag.changed); setLater((l) => checkCart(l, list).cart);
      const x = await extras;
      setExtra(x.extra); setSiteX(x.site); setOffers(x.offers); setTop(x.top); setReady(true);
    })();
  }, []);
  useEffect(() => { save('shop.cart', cart); }, [cart]);
  useEffect(() => { save('shop.wish', wish); }, [wish]);
  useEffect(() => { save('shop.later', later); }, [later]);
  useEffect(() => { save('shop.compare', compare); }, [compare]);
  useEffect(() => { save('shop.coupon', coupon); }, [coupon]);
  useEffect(() => { localStorage.setItem('shop.lang', ui); document.documentElement.lang = ui; }, [ui]);
  useEffect(() => { if (toastMsg) { const id = setTimeout(() => setToast(''), 2400); return () => clearTimeout(id); } }, [toastMsg]);

  const cards = useMemo(() => cardsByPrice(products ?? []), [products]);
  useEffect(() => {   // remember today's price of newly saved items; forget removed ones
    if (!cards.length) return;
    setWishPrice((old) => { const n: Record<string, number> = {}; for (const k of wish) { const p = old[k] ?? cards.find((c) => c.key === k)?.price; if (p) n[k] = p; } save('shop.wishPrice', n); return n; });
  }, [wish, cards]);
  const groups = useMemo(() => [...new Set((products ?? []).map((p) => p.group))], [products]);
  const gone = useMemo(() => (products ? checkCart(cart, products).gone : []), [cart, products]);
  const value: Store = {
    t: (k, v) => { const w = extraWord(ui, k) ?? DICT[lang][k] ?? DICT.en[k]; return v ? fill(w, v) : w; }, lang, ui, setLang, wishPrice,
    site, products, cards, groups, extra, siteX, offers, topReviews,
    cart, setCart: (f) => setCartS(f),
    wish, toggleWish: (k) => setWish((w) => (w.includes(k) ? w.filter((x) => x !== k) : [...w, k])),
    coupon, setCoupon: setCouponS,
    fewNew: [...extra.values()].filter((e) => e.is_new).length * 2 < extra.size,
    later, setLater, gone, changed,
    compare, clearCompare: () => setCompare([]),
    toggleCompare: (k) => {
      const live = compare.filter((x) => cards.some((c) => c.key === x));   // items no longer on the website do not fill the list
      if (!live.includes(k) && live.length >= MAX_COMPARE) { setToast(fill(DICT[lang].compareFull, { n: MAX_COMPARE })); return; }
      setCompare(toggleIn(live, k));
    },
    session, setLogin: (s) => { setSession(s); setS(s); },
    recent, seen: (id) => setRecent((r) => { const n = [id, ...r.filter((x) => x !== id)].slice(0, 12); save('shop.recent', n); return n; }),
    toast: setToast, toastMsg, quick, setQuick, failed, ready,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
