import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { createClient } from '@supabase/supabase-js';
import {
  addLine, areaFor, cardsOf, countdownParts, deliveryFee, lineId, itemsCount, itemsTotal, offPct, orderMessage, setQty,
  type Card, type CartLine, type Colour, type Product, type Site,
} from './cart';
import { SDICT, type SKey, type SLang } from './i18n';
import { AiStrip, PhotoSearch, useAiSearch, useLook } from '../shopai/widgets';
import { ChatBubble } from '../shopai/Support';
import { cardsFor, similarCards } from '../shopai/api';
import { aiT } from '../shopai/text';

const URL_ = import.meta.env.VITE_SUPABASE_URL as string;
const db = createClient(URL_, import.meta.env.VITE_SUPABASE_KEY as string, { auth: { persistSession: false, autoRefreshToken: false } });
const img = (path: string) => `${URL_}/storage/v1/object/public/shop/${path}`;
const LOGO = `${import.meta.env.BASE_URL}logo.png?v=2`;
const rs = (p: number) => `₹${(p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const load = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? '') as T; } catch { return d; } };
const save = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };
const wa = (num: string, text: string) => `https://wa.me/91${num.replace(/\D/g, '').slice(-10)}?text=${encodeURIComponent(text)}`;

type Route = { page: 'home' | 'list' | 'product' | 'cart' | 'checkout' | 'done' | 'track' | 'policy' | 'wish' | 'photo'; a?: string; b?: string };
// last "search by photo" result (kept for the photo results page)
let photoHit: { ids: string[]; seen: string } = { ids: [], seen: '' };
function parse(): Route {
  const [p, a, b] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  if (p === 'c' || p === 's') return { page: 'list', a: p, b: a };
  if (p === 'p') return { page: 'product', a, b };
  if (p === 'cart') return { page: 'cart' };
  if (p === 'checkout') return { page: 'checkout' };
  if (p === 'done') return { page: 'done', a };
  if (p === 'track') return { page: 'track', a };
  if (p === 'page') return { page: 'policy', a };
  if (p === 'wish') return { page: 'wish' };
  if (p?.startsWith('photo')) return { page: 'photo' };
  return { page: 'home' };
}
const go = (h: string) => { location.hash = h; window.scrollTo(0, 0); };

export default function ShopApp() {
  const [lang, setLang] = useState<SLang>(() => (localStorage.getItem('shop.lang') as SLang) || 'en');
  const t = (k: SKey) => SDICT[lang][k];
  const [route, setRoute] = useState<Route>(parse());
  const [site, setSite] = useState<Site | null>(null);
  const [products, setProducts] = useState<Product[] | null>(null);
  const [cart, setCart] = useState<CartLine[]>(() => load('shop.cart', []));
  const [wish, setWish] = useState<string[]>(() => load('shop.wish', []));
  const [toast, setToast] = useState('');
  const [installEvt, setInstallEvt] = useState<Event & { prompt?: () => void } | null>(null);

  useEffect(() => {
    const on = () => setRoute(parse()); addEventListener('hashchange', on);
    const ip = (e: Event) => { e.preventDefault(); setInstallEvt(e); }; addEventListener('beforeinstallprompt', ip);
    void (async () => {
      const [s, c] = await Promise.all([db.rpc('site_public'), db.rpc('shop_catalogue')]);
      setSite(s.data as Site); setProducts((c.data as Product[]) ?? []);
    })();
    return () => { removeEventListener('hashchange', on); removeEventListener('beforeinstallprompt', ip); };
  }, []);
  useEffect(() => { save('shop.cart', cart); }, [cart]);
  useEffect(() => { save('shop.wish', wish); }, [wish]);
  useEffect(() => { localStorage.setItem('shop.lang', lang); document.documentElement.lang = lang; }, [lang]);
  useEffect(() => { if (toast) { const id = setTimeout(() => setToast(''), 2200); return () => clearTimeout(id); } }, [toast]);

  const cards = useMemo(() => cardsOf(products ?? []), [products]);
  const groups = useMemo(() => [...new Set((products ?? []).map((p) => p.group))], [products]);
  const toggleWish = (k: string) => setWish((w) => (w.includes(k) ? w.filter((x) => x !== k) : [...w, k]));
  const ctx = { t, lang, site, cards, products, cart, setCart, wish, toggleWish, setToast, groups };

  return (
    <div className="shop">
      <div className="strip" aria-label="Announcements">
        <div className="strip-track"><span>{site?.strip}</span><span aria-hidden>{site?.strip}</span></div>
      </div>
      <header className="sh-head">
        <a href="#/" className="sh-brand" onClick={() => window.scrollTo(0, 0)}>
          <img src={LOGO} alt="" width={52} height={52} />
          <span><b>Sri Lashmi Narayana</b><i>Silks &amp; Readymades</i></span>
        </a>
        <nav className="sh-icons">
          <a href="#/wish" aria-label={t('wishlist')}>♡{wish.length > 0 && <em>{wish.length}</em>}</a>
          <a href="#/cart" aria-label={t('cart')} className="cart-ico">🛍{itemsCount(cart) > 0 && <em>{itemsCount(cart)}</em>}</a>
        </nav>
      </header>
      <SearchBar t={t} initial={route.page === 'list' && route.a === 's' ? route.b ?? '' : ''} lang={lang} />
      {groups.length > 0 && (
        <nav className="sh-cats">
          {groups.map((g) => <a key={g} href={`#/c/${encodeURIComponent(g)}`} className={route.page === 'list' && route.a === 'c' && route.b === g ? 'on' : ''}>{g}</a>)}
        </nav>
      )}

      <main className="sh-main">
        {!site || !products ? <p className="sh-muted center-pad">{t('loading')}</p>
          : !site.open ? <ClosedNote t={t} site={site} />
          : route.page === 'home' ? <Home {...ctx} />
          : route.page === 'list' ? <List {...ctx} mode={route.a!} value={route.b ?? ''} />
          : route.page === 'product' ? <ProductPage {...ctx} id={route.a!} colourId={route.b ?? ''} />
          : route.page === 'cart' ? <CartPage {...ctx} />
          : route.page === 'checkout' ? <Checkout {...ctx} />
          : route.page === 'done' ? <Done {...ctx} keyId={route.a!} />
          : route.page === 'track' ? <Track t={t} keyId={route.a!} site={site} />
          : route.page === 'policy' ? <Policy t={t} site={site} which={route.a!} />
          : route.page === 'photo' ? <PhotoResults {...ctx} />
          : <Wish {...ctx} />}
      </main>

      <footer className="sh-foot">
        <div>
          <b>Sri Lashmi Narayana Silks &amp; Readymades</b>
          <p>{site?.shop?.address}{site?.shop?.district ? `, ${site.shop.district}${/district/i.test(site.shop.district) ? '' : ' District'}` : ''}{site?.shop?.pincode ? ` – ${site.shop.pincode}` : ''}</p>
          <p>{[...new Set([...(site?.shop?.phone ?? '').split(/[,/]/), '8072558985', '9943048759'].map((x) => x.trim()).filter(Boolean))].join(' · ')}</p>
          {site?.shop?.gstin && <p className="sh-muted">GSTIN {site.shop.gstin}</p>}
          <p className="row-links">
            <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('Sri Lashmi Narayana Silks Polur')}`} target="_blank" rel="noreferrer">📍 {t('directions')}</a>
            {site && <a href={wa(site.whatsapp, 'Hello')} target="_blank" rel="noreferrer">💬 WhatsApp</a>}
            {site?.shop?.phone && <a href={`tel:+91${site.shop.phone.replace(/\D/g, '').slice(-10)}`}>📞 {t('call')}</a>}
          </p>
        </div>
        <div>
          <b>{t('policies')}</b>
          <p className="col-links">
            <a href="#/page/about">{t('about')}</a><a href="#/page/shipping">{t('shipping')}</a><a href="#/page/returns">{t('returns')}</a>
            <a href="#/page/privacy">{t('privacy')}</a><a href="#/page/terms">{t('terms')}</a><a href="#/page/contact">{t('contact')}</a>
          </p>
        </div>
        <div>
          <label className="lang">🌐 <select value={lang} onChange={(e) => setLang(e.target.value as SLang)} aria-label="Language">
            <option value="en">English</option><option value="ta">தமிழ்</option></select></label>
          {installEvt && <button className="sh-btn ghost" onClick={() => { installEvt.prompt?.(); setInstallEvt(null); }}>⬇ {t('install')}</button>}
          <p className="sh-muted small">{t('inclGst')}</p>
        </div>
      </footer>
      {products && <ChatBubble cards={cards} lang={lang} img={img} whatsapp={site?.whatsapp} phone={site?.shop?.phone} logo={LOGO} side="left" bottom={route.page === 'product' ? 86 : 18} />}
      {site && <a className="wa-float" href={wa(site.whatsapp, 'Hello, I have a question')} target="_blank" rel="noreferrer" aria-label="WhatsApp">💬</a>}
      {toast && <div className="sh-toast" role="status">{toast}</div>}
    </div>
  );
}

type Ctx = {
  t: (k: SKey) => string; lang: SLang; site: Site | null; cards: Card[]; products: Product[] | null; cart: CartLine[];
  setCart: (f: (c: CartLine[]) => CartLine[]) => void; wish: string[]; toggleWish: (k: string) => void; setToast: (s: string) => void; groups: string[];
};

function SearchBar({ t, initial, lang }: { t: (k: SKey) => string; initial: string; lang: SLang }) {
  const [q, setQ] = useState(initial);
  useEffect(() => { setQ(initial); }, [initial]);
  return (
    <form className="sh-search" role="search" onSubmit={(e) => { e.preventDefault(); go(q.trim() ? `#/s/${encodeURIComponent(q.trim())}` : '#/'); }}>
      <input type="search" value={q} placeholder={t('search')} onChange={(e) => setQ(e.target.value)} aria-label={t('search')} />
      <PhotoSearch lang={lang} onResult={(ids, seen) => { photoHit = { ids, seen }; go(`#/photo?${Date.now()}`); }} />
    </form>
  );
}

function ClosedNote({ t, site }: { t: (k: SKey) => string; site: Site }) {
  return <div className="sh-card center-pad"><p>{t('closed')}</p><a className="sh-btn" href={wa(site.whatsapp, 'Hello')} target="_blank" rel="noreferrer">WhatsApp</a></div>;
}

function Countdown({ site, t }: { site: Site; t: (k: SKey) => string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  if (!site.countdown?.on || !site.countdown.ends_at) return null;
  const c = countdownParts(site.countdown.ends_at, now);
  if (c.done) return null;
  return (
    <div className="countdown"><span>{site.countdown.title}</span>
      {([['d', t('days')], ['h', t('hrs')], ['m', t('mins')], ['s', t('secs')]] as const).map(([k, l]) => <b key={k}>{String(c[k]).padStart(2, '0')}<small>{l}</small></b>)}
    </div>
  );
}

function Banners({ site }: { site: Site }) {
  const [i, setI] = useState(0);
  const n = site.banners?.length ?? 0;
  useEffect(() => { if (n > 1) { const id = setInterval(() => setI((x) => (x + 1) % n), 5000); return () => clearInterval(id); } }, [n]);
  if (!n) return (
    <div className="hero"><img src={LOGO} alt="" /><div><h1>Sri Lashmi Narayana<br /><span>Silks &amp; Readymades</span></h1><p>{site.tagline}</p></div></div>
  );
  const b = site.banners[i];
  const body = <><img src={img(b.path)} alt={b.title ?? ''} />{b.title && <span className="banner-title">{b.title}</span>}</>;
  return (
    <div className="banner">
      {b.link ? <a href={b.link}>{body}</a> : body}
      {n > 1 && <div className="dots">{site.banners.map((_, j) => <button key={j} aria-label={`Banner ${j + 1}`} className={j === i ? 'on' : ''} onClick={() => setI(j)} />)}</div>}
    </div>
  );
}

function Home(c: Ctx) {
  const featured = c.cards.filter((x) => x.product.featured);
  return (
    <>
      <Banners site={c.site!} />
      <Countdown site={c.site!} t={c.t} />
      {featured.length > 0 && <section><h2 className="sh-h2">{c.t('featured')}</h2><Grid {...c} list={featured.slice(0, 12)} /></section>}
      <section><h2 className="sh-h2">{c.t('shopBy')}</h2>
        <div className="cat-tiles">{c.groups.map((g) => {
          const ph = c.cards.find((x) => x.product.group === g && x.photo)?.photo;
          return <a key={g} href={`#/c/${encodeURIComponent(g)}`} className="cat-tile">{ph ? <img src={img(ph)} alt="" loading="lazy" /> : <img src={LOGO} alt="" className="ph" />}<span>{g}</span></a>;
        })}</div>
      </section>
      <section><h2 className="sh-h2">{c.t('newIn')}</h2><Grid {...c} list={c.cards.slice(0, 48)} /></section>
    </>
  );
}

function List(c: Ctx & { mode: string; value: string }) {
  const [onlyStock, setOnlyStock] = useState(false);
  const [sort, setSort] = useState<'f' | 'lo' | 'hi'>('f');
  const [sub, setSub] = useState('');
  const [size, setSize] = useState('');
  const [colour, setColour] = useState('');
  const [max, setMax] = useState('');
  useEffect(() => { setSub(''); setSize(''); setColour(''); }, [c.mode, c.value]);
  const base = c.cards.filter((x) => c.mode === 'c' ? x.product.group === c.value : (() => {
    const words = c.value.toLowerCase().split(/\s+/).filter(Boolean);
    const hay = `${x.product.name} ${x.product.brand ?? ''} ${x.product.category} ${x.product.group} ${x.colour.name} ${x.colour.sizes.map((s) => s.sku).join(' ')}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  })());
  const subs = [...new Set(base.map((x) => x.product.category))];
  const sizes = [...new Set(base.flatMap((x) => x.colour.sizes.map((s) => s.size)).filter(Boolean))];
  const colours = [...new Set(base.map((x) => x.colour.name).filter(Boolean))].sort();
  let list = base.filter((x) => (!sub || x.product.category === sub) && (!colour || x.colour.name === colour)
    && (!size || x.colour.sizes.some((s) => s.size === size && (!onlyStock || s.in_stock)))
    && (!onlyStock || x.anyInStock) && (!max || x.price <= Number(max) * 100));
  const ai = useAiSearch(c.mode === 's' ? c.value : '', list.length);
  const shownKeys = new Set(list.map((x) => x.product.id));
  const aiCards = c.mode === 's' ? cardsFor(ai.res?.ids, c.cards).filter((x) => !shownKeys.has(x.product.id)) : [];
  if (sort === 'lo') list = [...list].sort((a, b) => a.price - b.price);
  if (sort === 'hi') list = [...list].sort((a, b) => b.price - a.price);
  return (
    <section>
      <h2 className="sh-h2">{c.mode === 'c' ? c.value : `“${c.value}”`} <small>{list.length} {c.t('results')}</small></h2>
      <div className="filters">
        {subs.length > 1 && <select value={sub} onChange={(e) => setSub(e.target.value)} aria-label={c.t('all')}><option value="">{c.t('all')}</option>{subs.map((s) => <option key={s}>{s}</option>)}</select>}
        {sizes.length > 1 && <select value={size} onChange={(e) => setSize(e.target.value)} aria-label={c.t('size')}><option value="">{c.t('size')}</option>{sizes.map((s) => <option key={s}>{s}</option>)}</select>}
        {colours.length > 1 && <select value={colour} onChange={(e) => setColour(e.target.value)} aria-label={c.t('colour')}><option value="">{c.t('colour')}</option>{colours.map((s) => <option key={s}>{s}</option>)}</select>}
        <label className="max">{c.t('maxPrice')} ₹<input inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value.replace(/\D/g, ''))} /></label>
        <label><input type="checkbox" checked={onlyStock} onChange={(e) => setOnlyStock(e.target.checked)} /> {c.t('inStockOnly')}</label>
        <select value={sort} onChange={(e) => setSort(e.target.value as 'f')} aria-label={c.t('sort')}>
          <option value="f">{c.t('sortNew')}</option><option value="lo">{c.t('sortLow')}</option><option value="hi">{c.t('sortHigh')}</option></select>
      </div>
      {list.length ? <Grid {...c} list={list} /> : !ai.busy && !aiCards.length ? <p className="sh-muted center-pad">{c.t('noResults')}</p> : null}
      {c.mode === 's' && ai.busy && <p className="sh-muted">✨ …</p>}
      {aiCards.length > 0 && <AiStrip title={aiT(c.lang)('aiResults')}>
        {ai.res?.understood && <p className="ai-understood">{aiT(c.lang)('youMeant')}: {ai.res.understood}</p>}
        <Grid {...c} list={aiCards} /></AiStrip>}
    </section>
  );
}

function PhotoResults(c: Ctx) {
  const t = aiT(c.lang);
  const list = cardsFor(photoHit.ids, c.cards);
  return (
    <section>
      <h2 className="sh-h2">📷 {t('photo')}</h2>
      {photoHit.seen && <p className="ai-understood">{t('photoSeen')}: {photoHit.seen}</p>}
      {list.length ? <Grid {...c} list={list} /> : <p className="sh-muted center-pad">{t('photoNone')}</p>}
      <p className="row-links"><PhotoSearch lang={c.lang} onResult={(ids, seen) => { photoHit = { ids, seen }; go(`#/photo?${Date.now()}`); }} /></p>
    </section>
  );
}

function Grid(c: Ctx & { list: Card[] }) {
  return (
    <div className="grid">
      {c.list.map((x) => {
        const off = offPct(x.mrp, x.price);
        return (
          <article key={x.key} className={`pcard ${x.anyInStock ? '' : 'oos'}`}>
            <a href={`#/p/${x.product.id}/${x.colour.colour_id ?? '-'}`} className="pimg">
              {x.photo ? <img src={img(x.photo)} alt={`${x.product.name} ${x.colour.name}`} loading="lazy" /> : <img src={LOGO} alt="" className="ph" />}
              {off > 0 && <span className="off">{off}% {c.t('off')}</span>}
              {!x.anyInStock && <span className="oos-tag">{c.t('outOfStock')}</span>}
            </a>
            <button className={`heart ${c.wish.includes(x.key) ? 'on' : ''}`} aria-label={c.t('wishlist')} onClick={() => c.toggleWish(x.key)}>{c.wish.includes(x.key) ? '♥' : '♡'}</button>
            <a href={`#/p/${x.product.id}/${x.colour.colour_id ?? '-'}`} className="pinfo">
              {x.product.brand && <span className="brand">{x.product.brand}</span>}
              <span className="pname">{x.product.name}</span>
              {x.colour.name && <span className="pcol">{x.colour.hex && <i style={{ background: x.colour.hex }} />}{x.colour.name}</span>}
              <span className="price"><b>{rs(x.price)}</b>{x.mrp > x.price && <s>{rs(x.mrp)}</s>}</span>
              <span className="sizes">{x.colour.sizes.filter((s) => s.size).map((s) => <span key={s.variant_id} className={s.in_stock ? '' : 'no'}>{s.size}</span>)}</span>
            </a>
          </article>
        );
      })}
    </div>
  );
}

function ProductPage(c: Ctx & { id: string; colourId: string }) {
  const p = c.products!.find((x) => x.id === c.id);
  const colour: Colour | undefined = p?.colours.find((x) => (x.colour_id ?? '-') === c.colourId) ?? p?.colours[0];
  const [sizeId, setSizeId] = useState('');
  const [qty, setQtyN] = useState(1);
  const [ph, setPh] = useState(0);
  const [warn, setWarn] = useState(false);
  useEffect(() => { setSizeId(colour?.sizes.length === 1 && colour.sizes[0].in_stock ? colour.sizes[0].variant_id : ''); setPh(0); setQtyN(1); setWarn(false); }, [c.id, c.colourId]); // eslint-disable-line react-hooks/exhaustive-deps
  const lookIds = useLook(c.id);
  if (!p || !colour) return <p className="center-pad">{c.t('notFound')}</p>;
  const photos = [...colour.photos, ...p.photos];
  const sz = colour.sizes.find((s) => s.variant_id === sizeId);
  const price = sz?.price ?? Math.min(...colour.sizes.map((s) => s.price));
  const mrp = sz?.mrp ?? colour.sizes.find((s) => s.price === price)?.mrp ?? p.mrp;
  const similar = similarCards(c.cards, p.id, 8);
  const look = cardsFor(lookIds, c.cards).slice(0, 8);
  const area = c.site!.delivery.areas[0];
  function add(then?: string) {
    if (!sz) { setWarn(true); return; }
    c.setCart((cart) => addLine(cart, { variant_id: sz.variant_id, product_id: p!.id, colour_id: colour!.colour_id, name: p!.name, colour: colour!.name,
      size: sz.size, price: sz.price, mrp: sz.mrp, photo: photos[0] ?? null, qty }));
    c.setToast(c.t('added'));
    if (then) go(then);
  }
  return (
    <>
      <div className="pdp">
        <div className="gallery">
          <div className="main-img">{photos.length ? <img src={img(photos[ph] ?? photos[0])} alt={`${p.name} ${colour.name}`} /> : <img src={LOGO} alt="" className="ph" />}</div>
          {photos.length > 1 && <div className="thumbs">{photos.map((x, i) => <button key={x + i} className={i === ph ? 'on' : ''} onClick={() => setPh(i)}><img src={img(x)} alt="" loading="lazy" /></button>)}</div>}
        </div>
        <div className="pdp-info">
          {p.brand && <span className="brand">{p.brand}</span>}
          <h1>{p.name}</h1>
          <p className="sh-muted">{p.group} › {p.category}</p>
          <p className="price big"><b>{rs(price)}</b>{mrp > price && <><s>{rs(mrp)}</s><span className="off-t">{offPct(mrp, price)}% {c.t('off')}</span></>}</p>
          <p className="sh-muted small">{c.t('inclGst')}</p>
          {p.colours.length > 1 && (<>
            <h4>{c.t('colour')}: {colour.name}</h4>
            <div className="swatches">{p.colours.map((x) => (
              <a key={x.colour_id ?? '-'} href={`#/p/${p.id}/${x.colour_id ?? '-'}`} className={x === colour ? 'on' : ''} title={x.name}>
                {x.photos[0] ? <img src={img(x.photos[0])} alt={x.name} /> : <i style={{ background: x.hex ?? '#ddd' }} />}<span>{x.name}</span></a>))}</div>
          </>)}
          {colour.sizes.some((s) => s.size) && (<>
            <h4>{c.t('size')}</h4>
            <div className={`size-pick ${warn && !sz ? 'warn' : ''}`}>{colour.sizes.map((s) => (
              <button key={s.variant_id} disabled={!s.in_stock} className={s.variant_id === sizeId ? 'on' : ''} onClick={() => { setSizeId(s.variant_id); setWarn(false); }}>{s.size || '—'}</button>))}</div>
            {warn && !sz && <p className="bad small">{c.t('chooseSize')}</p>}
          </>)}
          <div className="qty-row">
            <span>{c.t('qty')}</span>
            <button onClick={() => setQtyN(Math.max(1, qty - 1))} aria-label="−">−</button><b>{qty}</b><button onClick={() => setQtyN(Math.min(20, qty + 1))} aria-label="+">+</button>
          </div>
          <div className="pdp-btns">
            <button className="sh-btn ghost" onClick={() => add()} disabled={!colour.sizes.some((s) => s.in_stock)}>{c.t('addToCart')}</button>
            <button className="sh-btn" onClick={() => add('#/checkout')} disabled={!colour.sizes.some((s) => s.in_stock)}>{c.t('buyNow')}</button>
          </div>
          {!colour.sizes.some((s) => s.in_stock) && <p className="bad">{c.t('outOfStock')}</p>}
          <a className="wa-ask" href={wa(c.site!.whatsapp, `Hello, I want to know about ${p.name}${colour.name ? ` (${colour.name})` : ''}${sz ? ` size ${sz.size}` : ''}. ${location.href}`)} target="_blank" rel="noreferrer">💬 {c.t('askWhatsapp')}</a>
          {p.description && <><h4>{c.t('details')}</h4><p className="desc">{p.description}</p></>}
          <div className="info-box">
            {area && <p>🚚 <b>{c.t('delivery')}:</b> {area.name} · {area.days ? `${c.t('deliveryDays')} ${area.days}` : ''}{area.free_above ? ` · ${c.t('free')} ≥ ${rs(area.free_above)}` : ''}</p>}
            <p>↺ <b>{c.t('returns')}:</b> <a href="#/page/returns">{c.site!.policies.returns.split('.')[0]}.</a></p>
          </div>
        </div>
      </div>
      {look.length > 0 && <AiStrip title={aiT(c.lang)('look')}><Grid {...c} list={look} /></AiStrip>}
      {similar.length > 0 && <section><h2 className="sh-h2">{c.t('similar')}</h2><Grid {...c} list={similar} /></section>}
    </>
  );
}

function Totals({ c, items, fee, cod }: { c: Ctx; items: number; fee: number | null; cod: number }) {
  return (
    <div className="totals">
      <p><span>{c.t('items')}</span><b>{rs(items)}</b></p>
      <p><span>{c.t('deliveryFee')}</span><b>{fee == null ? '—' : fee === 0 ? c.t('free') : rs(fee)}</b></p>
      {cod > 0 && <p><span>{c.t('codFee')}</span><b>{rs(cod)}</b></p>}
      <p className="grand"><span>{c.t('total')}</span><b>{rs(items + (fee ?? 0) + cod)}</b></p>
    </div>
  );
}

function CartPage(c: Ctx) {
  if (!c.cart.length) return <div className="center-pad"><p>{c.t('emptyCart')}</p><a className="sh-btn" href="#/">{c.t('continueShopping')}</a></div>;
  const items = itemsTotal(c.cart);
  const area = c.site!.delivery.areas[0];
  return (
    <section className="cart-page">
      <h2 className="sh-h2">{c.t('cart')}</h2>
      {c.cart.map((l) => (
        <div key={lineId(l)} className="cline">
          <a href={`#/p/${l.product_id}/${l.colour_id ?? '-'}`}>{l.photo ? <img src={img(l.photo)} alt="" /> : <img src={LOGO} alt="" className="ph" />}</a>
          <div><b>{l.name}</b><span className="sh-muted">{[l.colour, l.size, l.design && `Design ${l.design}`].filter(Boolean).join(' · ')}</span><span>{rs(l.price)}</span></div>
          <div className="qty-row small">
            <button onClick={() => c.setCart((x) => setQty(x, lineId(l), l.qty - 1))} aria-label="−">−</button><b>{l.qty}</b>
            <button onClick={() => c.setCart((x) => setQty(x, lineId(l), l.qty + 1))} aria-label="+">+</button>
          </div>
          <b className="lt">{rs(l.price * l.qty)}</b>
        </div>
      ))}
      <Totals c={c} items={items} fee={area ? deliveryFee(items, area, false) : null} cod={0} />
      <div className="pdp-btns"><a className="sh-btn ghost" href="#/">{c.t('continueShopping')}</a><a className="sh-btn" href="#/checkout">{c.t('checkout')}</a></div>
    </section>
  );
}

function Checkout(c: Ctx) {
  const s = c.site!;
  const [f, setF] = useState(() => load('shop.me', { name: '', mobile: '', address: '', city: '', pincode: '' }));
  const abroadOn = !!s.delivery.abroad?.on && (s.delivery.abroad?.countries.length ?? 0) > 0;
  const [country, setCountry] = useState(''); // '' = India
  const intl = abroadOn && country !== '';
  const [how, setHow] = useState<'courier' | 'pickup'>('courier');
  const [payIn, setPay] = useState<'upi' | 'cod'>(s.payments.upi ? 'upi' : 'cod');
  const pay: 'upi' | 'cod' | 'bank' = intl ? 'bank' : payIn;
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!c.cart.length) return <div className="center-pad"><p>{c.t('emptyCart')}</p><a className="sh-btn" href="#/">{c.t('continueShopping')}</a></div>;
  const items = itemsTotal(c.cart);
  const ctry = intl ? s.delivery.abroad!.countries.find((x) => x.name === country) ?? null : null;
  const area = intl ? (ctry ? { code: 'WORLD', name: ctry.name, fee: ctry.fee ?? 0, free_above: null, days: ctry.days } : null)
    : how === 'courier' ? areaFor(f.pincode, s.delivery.areas) : null;
  const fee = !intl && how === 'pickup' ? 0 : area ? deliveryFee(items, area, false) : null;
  const cod = pay === 'cod' ? s.payments.cod_fee : 0;
  const codTooHigh = pay === 'cod' && items > s.payments.cod_max;
  async function place() {
    setBusy(true); setErr(''); save('shop.me', f);
    const { data, error } = await db.rpc('place_order', { p: { ...f, country: intl ? country : null, delivery: intl ? 'courier' : how, payment: pay, note, items: c.cart.map((l) => ({ variant_id: l.variant_id, qty: l.qty, design: l.design })) } });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    const r = data as { order_no: string; track_key: string; total: number };
    save(`shop.order.${r.track_key}`, { ...r, payment: pay, name: f.name, lines: c.cart });
    c.setCart(() => []);
    go(`#/done/${r.track_key}`);
  }
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v });
  return (
    <section className="checkout">
      <h2 className="sh-h2">{c.t('checkout')}</h2>
      <div className="co-grid">
        <div className="sh-card">
          <h3>{c.t('yourDetails')}</h3>
          <label>{c.t('name')}<input value={f.name} autoComplete="name" onChange={(e) => set('name', e.target.value)} /></label>
          {abroadOn && <label>{c.t('country')}<select value={country} autoComplete="country-name" onChange={(e) => { setCountry(e.target.value); if (e.target.value) setHow('courier'); }}>
            <option value="">{c.t('india')}</option>
            {s.delivery.abroad!.countries.map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
          </select></label>}
          <label>{intl ? c.t('mobileIntl') : c.t('mobile')}<input value={f.mobile} inputMode="tel" autoComplete="tel" maxLength={18} onChange={(e) => set('mobile', e.target.value)} /></label>
          {intl && <p className="sh-muted small">{c.t('abroadNote')}</p>}
          <h3>{c.t('howGet')}</h3>
          <label className="radio"><input type="radio" checked={how === 'courier'} onChange={() => setHow('courier')} /> {c.t('courier')}</label>
          {s.delivery.pickup && !intl && <label className="radio"><input type="radio" checked={how === 'pickup'} onChange={() => setHow('pickup')} /> {c.t('pickup')}</label>}
          {how === 'courier' && (<>
            <label>{c.t('address')}<textarea rows={2} value={f.address} autoComplete="street-address" onChange={(e) => set('address', e.target.value)} /></label>
            <div className="two"><label>{c.t('city')}<input value={f.city} autoComplete="address-level2" onChange={(e) => set('city', e.target.value)} /></label>
              {intl
                ? <label>{c.t('postal')}<input value={f.pincode} maxLength={12} autoComplete="postal-code" onChange={(e) => set('pincode', e.target.value.toUpperCase().replace(/[^A-Z0-9 -]/g, ''))} /></label>
                : <label>{c.t('pincode')}<input value={f.pincode} inputMode="numeric" maxLength={6} autoComplete="postal-code" onChange={(e) => set('pincode', e.target.value.replace(/\D/g, ''))} /></label>}</div>
            {!intl && f.pincode.length === 6 && !area && <p className="bad small">{c.t('notDeliver')}</p>}
            {intl && ctry?.fee == null && <p className="sh-muted small">{c.t('feeLater')}</p>}
            {area?.days && <p className="sh-muted small">{c.t('deliveryDays')} {area.days}</p>}
          </>)}
          <h3>{c.t('payment')}</h3>
          {intl && <label className="radio"><input type="radio" checked readOnly /> {c.t('bank')}</label>}
          {!intl && s.payments.upi && <label className="radio"><input type="radio" checked={pay === 'upi'} onChange={() => setPay('upi')} /> {c.t('upi')}</label>}
          {!intl && s.payments.cod && <label className="radio"><input type="radio" checked={pay === 'cod'} onChange={() => setPay('cod')} /> {c.t('cod')}{s.payments.cod_fee > 0 ? ` (+${rs(s.payments.cod_fee)})` : ''}</label>}
          {codTooHigh && <p className="bad small">COD ≤ {rs(s.payments.cod_max)}</p>}
          <label>{c.t('note')}<input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>
        </div>
        <div className="sh-card">
          {c.cart.map((l) => <p key={lineId(l)} className="mini-line"><span>{l.name} {[l.colour, l.size, l.design && `Design ${l.design}`].filter(Boolean).join(' / ')} × {l.qty}</span><b>{rs(l.price * l.qty)}</b></p>)}
          <Totals c={c} items={items} fee={fee} cod={cod} />
          {err && <p className="bad">{err}</p>}
          <button className="sh-btn wide" disabled={busy || codTooHigh || (how === 'courier' && !area)} onClick={place}>{busy ? c.t('placing') : `${c.t('placeOrder')} · ${rs(items + (fee ?? 0) + cod)}`}</button>
          <p className="sh-muted small"><a href="#/page/terms">{c.t('terms')}</a> · <a href="#/page/returns">{c.t('returns')}</a> · <a href="#/page/privacy">{c.t('privacy')}</a></p>
        </div>
      </div>
    </section>
  );
}

function Done(c: Ctx & { keyId: string }) {
  const o = load<{ order_no: string; total: number; payment: string; name: string; lines: CartLine[] } | null>(`shop.order.${c.keyId}`, null);
  const [qr, setQr] = useState('');
  const s = c.site!;
  const trackUrl = `${location.origin}${location.pathname}#/track/${c.keyId}`;
  const upi = o && s.upi_id ? `upi://pay?pa=${s.upi_id}&pn=${encodeURIComponent(s.upi_name || 'Sri Lashmi Narayana')}&am=${(o.total / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent(o.order_no)}` : '';
  useEffect(() => { if (upi && o?.payment === 'upi') void QRCode.toDataURL(upi, { margin: 1, width: 240 }).then(setQr); }, [upi]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!o) return <Track t={c.t} keyId={c.keyId} site={s} />;
  return (
    <section className="done sh-card">
      <h2>✓ {c.t('thanks')}</h2>
      <p>{c.t('orderNo')}: <b>{o.order_no}</b> · {c.t('total')}: <b>{rs(o.total)}</b></p>
      {o.payment === 'upi' && (
        <div className="upi-box">
          <h3>{c.t('payNow')}</h3>
          {qr ? <img src={qr} alt="UPI QR" width={240} height={240} /> : !s.upi_id ? <p className="sh-muted">UPI ID: ask on WhatsApp</p> : null}
          <p className="sh-muted small">{c.t('scanQr')}</p>
          {upi && <a className="sh-btn ghost" href={upi}>{c.t('openUpi')}</a>}
        </div>
      )}
      {o.payment === 'cod' && <p>💵 {c.t('codPay')}</p>}
      {o.payment === 'bank' && (
        <div className="upi-box">
          <h3>{c.t('bank')}</h3>
          <p className="sh-muted small">{c.t('bankPay')}</p>
          <p style={{ whiteSpace: 'pre-line' }}><b>{s.payments.bank_note || 'Ask on WhatsApp'}</b></p>
        </div>
      )}
      <p className="sh-muted">{c.t('sendWhatsappHelp')}</p>
      <a className="sh-btn wa" target="_blank" rel="noreferrer" href={wa(s.whatsapp, orderMessage({ order_no: o.order_no, total: o.total, payment: o.payment, track: trackUrl }, o.lines, o.name))}>💬 {c.t('sendWhatsapp')}</a>
      <p><a href={`#/track/${c.keyId}`}>{c.t('track')} →</a></p>
    </section>
  );
}

interface TrackData { order_no: string; status: string; payment: string; payment_status: string; total: number; items_total: number; delivery_fee: number; cod_fee: number;
  delivery: string; courier: string | null; tracking_no: string | null; created_at: string; name: string; timeline: { at: string; status: string }[];
  items: { description: string; qty: number; price: number }[]; bill_no: string | null }
const STEPS = ['new', 'confirmed', 'packed', 'shipped', 'delivered'];

function Track({ t, keyId, site }: { t: (k: SKey) => string; keyId: string; site: Site }) {
  const [d, setD] = useState<TrackData | null | undefined>(undefined);
  useEffect(() => { void db.rpc('track_order', { p_key: keyId }).then(({ data }) => setD((data as TrackData) ?? null)); }, [keyId]);
  if (d === undefined) return <p className="center-pad">{t('loading')}</p>;
  if (!d) return <p className="center-pad">{t('notFound')}</p>;
  const at = STEPS.indexOf(d.status);
  return (
    <section className="sh-card track">
      <h2>{t('track')} · {d.order_no}</h2>
      {d.status === 'cancelled' ? <p className="bad"><b>{t('status_cancelled')}</b></p> : (
        <ol className="steps">{STEPS.map((s, i) => <li key={s} className={i <= at ? 'done' : ''}><span>{i + 1}</span>{t(`status_${s}` as SKey)}</li>)}</ol>
      )}
      {d.courier && <p>{t('courierName')}: <b>{d.courier}</b>{d.tracking_no && <> · {t('trackingNo')}: <b>{d.tracking_no}</b></>}</p>}
      <p>{d.payment === 'upi' ? (d.payment_status === 'paid' ? `✓ ${t('paid')}` : t('paymentPending')) : t('codPay')}</p>
      {d.items.map((l, i) => <p key={i} className="mini-line"><span>{l.description} × {l.qty}</span><b>{rs(l.price * l.qty)}</b></p>)}
      <p className="mini-line"><span>{t('deliveryFee')}</span><b>{d.delivery_fee ? rs(d.delivery_fee) : t('free')}</b></p>
      <p className="mini-line grand"><span>{t('total')}</span><b>{rs(d.total)}</b></p>
      <ul className="timeline">{d.timeline.map((e, i) => <li key={i}>{new Date(e.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} — {t(`status_${e.status}` as SKey) ?? e.status}</li>)}</ul>
      <a className="sh-btn wa" target="_blank" rel="noreferrer" href={wa(site.whatsapp, `Hello, about my order ${d.order_no}`)}>💬 WhatsApp</a>
    </section>
  );
}

function Policy({ t, site, which }: { t: (k: SKey) => string; site: Site; which: string }) {
  const map: Record<string, [SKey, string]> = { about: ['about', site.about], shipping: ['shipping', site.policies.shipping], returns: ['returns', site.policies.returns],
    privacy: ['privacy', site.policies.privacy], terms: ['terms', site.policies.terms], contact: ['contact', site.policies.contact ?? ''] };
  const [k, text] = map[which] ?? map.about;
  return <section className="sh-card policy"><h2>{t(k)}</h2>{text.split(/\n+/).map((p, i) => <p key={i}>{p}</p>)}</section>;
}

function Wish(c: Ctx) {
  const list = c.cards.filter((x) => c.wish.includes(x.key));
  return <section><h2 className="sh-h2">{c.t('wishlist')}</h2>{list.length ? <Grid {...c} list={list} /> : <p className="center-pad sh-muted">{c.t('wishEmpty')}</p>}</section>;
}

