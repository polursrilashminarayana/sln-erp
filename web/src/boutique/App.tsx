import { useEffect, useRef, useState } from 'react';
import { areaFor, itemsCount } from '../shop/cart';
import type { SLang } from '../shop/i18n';
import { cardHref, go, img, load, LOGO, matches, rs, save, wa } from './api';
import { PhotoSearch, useAiSearch } from '../shopai/widgets';
import { ChatBubble } from '../shopai/Support';
import { cardsFor } from '../shopai/api';
import { aiT } from '../shopai/text';
import { setPhotoHit } from './Listing';
import { useStore } from './store';
import { Grid, Icon, mixed, Pic, QuickView, Sheet } from './ui';
import Home from './Home';
import Listing from './Listing';
import ProductPage from './Product';
import LookPage from './Look';
import { BookPage, CurrencyPicker } from './Textile';
import { listen, speechSupported } from '../lib/voice';
import { CartPage, Checkout, Done, Track } from './Bag';
import Account from './Account';
import { CompareBar, ComparePage, HelpPage, ToTop } from './More';

export type Route = { page: 'home' | 'look' | 'book' | 'list' | 'product' | 'cart' | 'checkout' | 'done' | 'track' | 'policy' | 'wish' | 'account' | 'compare' | 'help'; a?: string; b?: string; c?: string; d?: string };
function parse(): Route {
  const [p, a, b, c, d] = location.hash.replace(/^#\/?/, '').split('/').map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  if (p === 'c' || p === 'k' || p === 'under' || p === 's' || p === 'o') return { page: 'list', a: p, b: a };
  if (p === 'new' || p === 'sale' || p === 'all' || p === 'best') return { page: 'list', a: p };
  if (p === 'p') return { page: 'product', a, b, c, d };
  if (p === 'look') return { page: 'look', a };
  if (p === 'book') return { page: 'book', a };
  if (p === 'wish' && a) return { page: 'wish', a };
  if (p === 'photo') return { page: 'list', a: 'photo' };
  if (p === 'cart' || p === 'checkout' || p === 'wish' || p === 'account' || p === 'compare' || p === 'help') return { page: p };
  if (p === 'done' || p === 'track') return { page: p, a };
  if (p === 'page') return { page: 'policy', a };
  return { page: 'home' };
}

export default function App() {
  const s = useStore();
  const [route, setRoute] = useState<Route>(parse());
  const [menu, setMenu] = useState(false);
  const [pin, setPin] = useState(() => { try { return localStorage.getItem('shop.pin') ?? ''; } catch { return ''; } });
  const [pinOpen, setPinOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [installEvt, setInstallEvt] = useState<Event & { prompt?: () => void } | null>(null);

  useEffect(() => {
    // a new page opens at the top; Back returns to where the customer was; changing price, design or colour stays put
    const spots = new Map<string, number>(); let at = location.hash, tapped = 0;
    const page = (h: string) => h.split('/').slice(0, 3).join('/');
    const tap = () => { tapped = Date.now(); };
    const on = () => {
      const from = at; at = location.hash;
      setRoute(parse()); setMenu(false);
      if (page(from) !== page(at)) { const y = Date.now() - tapped < 1000 ? 0 : spots.get(at) ?? 0; requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, y))); }
    };
    const sc = () => { setScrolled(scrollY > 40); if (location.hash === at) spots.set(at, scrollY); };
    const ip = (e: Event) => { e.preventDefault(); setInstallEvt(e); };
    addEventListener('click', tap, true); addEventListener('hashchange', on); addEventListener('scroll', sc, { passive: true }); addEventListener('beforeinstallprompt', ip);
    return () => { removeEventListener('click', tap, true); removeEventListener('hashchange', on); removeEventListener('scroll', sc); removeEventListener('beforeinstallprompt', ip); };
  }, []);

  const n = itemsCount(s.cart);
  const strip = [s.site?.strip, ...s.offers.filter((o) => o.code).map((o) => `${o.title} · ${s.t('useCode')} ${o.code}`)].filter(Boolean).join('   ✦   ');
  const page = !s.site || !s.products
    ? (s.failed ? <p className="b-center">{s.t('closed')}</p> : <Skeleton />)
    : !s.site.open ? <div className="b-center"><p>{s.t('closed')}</p><a className="b-btn" href={wa(s.site.whatsapp, 'Hello')} target="_blank" rel="noreferrer">WhatsApp</a></div>
    : route.page === 'home' ? <Home />
    : route.page === 'list' ? <Listing mode={route.a!} value={route.b ?? ''} />
    : route.page === 'product' ? <ProductPage key={pin} id={route.a!} colourId={route.b ?? ''} price={Number(route.c) || 0} design={route.d ? Number(route.d) : null} />
    : route.page === 'look' ? <LookPage index={Number(route.a) || 0} />
    : route.page === 'book' ? <BookPage productId={route.a} />
    : route.page === 'cart' ? <CartPage />
    : route.page === 'checkout' ? <Checkout />
    : route.page === 'done' ? <Done keyId={route.a!} />
    : route.page === 'track' ? <Track keyId={route.a!} />
    : route.page === 'account' ? <Account />
    : route.page === 'compare' ? <ComparePage />
    : route.page === 'help' ? <HelpPage />
    : route.page === 'policy' ? <Policy which={route.a!} />
    : <Wish shared={route.a} />;

  return (
    <div className={`b-shop is-${route.page}`}>
      <div className="b-strip" aria-label="Announcements"><div className="b-strip-track"><span>{strip}</span><span aria-hidden>{strip}</span></div></div>
      <header className={`b-head ${scrolled ? 'scrolled' : ''}`}>
        <div className="m-top">
          <button className="b-icon only-m" aria-label={s.t('menu')} onClick={() => setMenu(true)}><Icon name="menu" /></button>
          <a href="#/" className="b-logo" onClick={() => scrollTo({ top: 0 })}>
            <img src={LOGO} alt="" width={48} height={48} />
            <span><b>Sri Lashmi Narayana</b><i>Silks &amp; Readymades</i></span>
          </a>
          <button className="m-pin" onClick={() => setPinOpen(true)}>{s.t('deliverTo')}<b>{pin || s.t('setPin')}</b></button>
          <SearchBar />
          <div className="m-acts">
            <a className="only-d" href="#/account"><Icon name="user" />{s.t('account')}</a>
            <a className="only-d" href="#/wish"><Icon name="heart" />{s.t('wishlist')}{s.wish.length > 0 && <em>{s.wish.length}</em>}</a>
            <a href="#/cart" aria-label={s.t('bag')}><Icon name="bag" /><span>{s.t('bag')}</span>{n > 0 && <em>{n}</em>}</a>
          </div>
        </div>
      </header>

      {s.products && s.site?.open && <CatStrip onMenu={() => setMenu(true)} />}
      <main className="b-main">{page}</main>

      <footer className="b-foot">
        <div className="b-foot-brand">
          <img src={LOGO} alt="" width={56} height={56} />
          <b>Sri Lashmi Narayana</b><i>Silks &amp; Readymades</i>
          <p>{s.site?.tagline}</p>
        </div>
        <div>
          <h4>{s.t('categories')}</h4>
          {s.groups.map((g) => <a key={g} href={`#/c/${encodeURIComponent(g)}`}>{g}</a>)}
          <a href="#/new">{s.t('newArrivals')}</a><a href="#/sale">{s.t('offers')}</a>
        </div>
        <div>
          <h4>{s.t('policies')}</h4>
          <a href="#/help">{s.t('help')}</a>          <a href="#/page/about">{s.t('about')}</a><a href="#/page/shipping">{s.t('shipping')}</a><a href="#/page/returns">{s.t('returns')}</a>
          <a href="#/page/privacy">{s.t('privacy')}</a><a href="#/page/terms">{s.t('terms')}</a><a href="#/page/contact">{s.t('contact')}</a><a href="#/account">{s.t('account')}</a>
        </div>
        <div>
          <h4>{s.t('contact')}</h4>
          <p>{s.site?.shop?.address}{s.site?.shop?.district ? `, ${s.site.shop.district}${/district/i.test(s.site.shop.district) ? '' : ' District'}` : ''}{s.site?.shop?.pincode ? ` – ${s.site.shop.pincode}` : ''}</p>
          <p>{s.siteX.hours}</p>
          <p>{[...new Set([...(s.site?.shop?.phone ?? '').split(/[,/]/), '8072558985', '9943048759'].map((x) => x.trim()).filter(Boolean))].join(' · ')}</p>
          {s.site?.shop?.gstin && <p className="b-muted">GSTIN {s.site.shop.gstin}</p>}
          <a href="#/book">📹 {s.t('videoCall')} / 🏬 {s.t('storeVisit')}</a>
          <CurrencyPicker />
          <label className="b-lang">🌐 <select value={s.lang} onChange={(e) => s.setLang(e.target.value as SLang)} aria-label="Language"><option value="en">English</option><option value="ta">தமிழ்</option></select></label>
          {installEvt && <button className="b-btn ghost small" onClick={() => { installEvt.prompt?.(); setInstallEvt(null); }}>⬇ {s.t('install')}</button>}
        </div>
        <p className="b-foot-note">© {new Date().getFullYear()} Sri Lashmi Narayana Silks &amp; Readymades, Polur · {s.t('inclGst')}</p>
      </footer>

      <nav className="b-tabbar only-m" aria-label="Shortcuts">
        <a href="#/" className={route.page === 'home' ? 'on' : ''}><span><Icon name="home" /></span>{s.t('home')}</a>
        <button onClick={() => setMenu(true)}><span><Icon name="grid" size={20} /></span>{s.t('categories')}</button>
        <a href="#/wish" className={route.page === 'wish' ? 'on' : ''}><span><Icon name="heart" />{s.wish.length > 0 && <em>{s.wish.length}</em>}</span>{s.t('wishlist')}</a>
        <a href="#/account" className={route.page === 'account' ? 'on' : ''}><span><Icon name="user" /></span>{s.t('account')}</a>
        <a href="#/cart" className={route.page === 'cart' ? 'on' : ''}><span><Icon name="bag" />{n > 0 && <em>{n}</em>}</span>{s.t('bag')}</a>
      </nav>

      <Sheet open={menu} onClose={() => setMenu(false)} side="left" title={s.t('menu')}>
        <div className="b-menu">
          <a href="#/new">✦ {s.t('newArrivals')}</a><a href="#/best">★ {s.t('bestsellers')}</a><a href="#/sale">％ {s.t('offers')}</a>
          <h4>{s.t('categories')}</h4>
          {s.groups.map((g) => <a key={g} href={`#/c/${encodeURIComponent(g)}`}>{g}</a>)}
          {s.siteX.occasions.length > 0 && <><h4>{s.t('occasions')}</h4>{s.siteX.occasions.map((o) => <a key={o.name} href={`#/o/${encodeURIComponent(o.name)}`}>{o.name}</a>)}</>}
          <h4>{s.t('account')}</h4>
          <a href="#/account">{s.session ? `${s.t('hello')}, ${s.session.name}` : s.t('login')}</a><a href="#/wish">{s.t('wishlist')}</a>
          {s.site && <a href={wa(s.site.whatsapp, 'Hello')} target="_blank" rel="noreferrer">💬 WhatsApp</a>}
          <a href="#/book">📹 {s.t('bookVideo')}</a>
          <a href="#/help">{s.t('help')}</a>{s.compare.length > 0 && <a href="#/compare">{s.t('compare')} ({s.compare.length})</a>}
          <Lang />
          <CurrencyPicker />
        </div>
      </Sheet>
      {pinOpen && <PinSheet pin={pin} onSave={(v) => { setPin(v); setPinOpen(false); }} onClose={() => setPinOpen(false)} />}
      <QuickView />
      <CompareBar hidden={!['home', 'list', 'wish'].includes(route.page)} />
      <ToTop hidden={s.compare.length > 0 || route.page === 'product' || route.page === 'checkout'} />
      {s.site && <a className="b-wa" href={wa(s.site.whatsapp, 'Hello, I have a question')} target="_blank" rel="noreferrer" aria-label="WhatsApp">💬</a>}
      {s.products && <ChatBubble cards={s.cards} lang={s.lang} img={img} whatsapp={s.site?.whatsapp} phone={s.site?.shop?.phone} logo={LOGO} side="left" bottom={84} productId={route.page === 'product' ? route.a : undefined} />}
      {s.toastMsg && <div className="b-toast" role="status">{s.toastMsg}</div>}
    </div>
  );
}

function Lang() {
  const s = useStore();
  return <label className="m-lang">{s.t('language')} <select value={s.lang} onChange={(e) => s.setLang(e.target.value as SLang)}><option value="en">English</option><option value="ta">தமிழ்</option></select></label>;
}

function PinSheet({ pin, onSave, onClose }: { pin: string; onSave: (v: string) => void; onClose: () => void }) {
  const s = useStore();
  const [v, setV] = useState(pin);
  const area = v.length === 6 && s.site ? areaFor(v, s.site.delivery.areas) : null;
  return (
    <Sheet open onClose={onClose} title={s.t('deliverWhere')}>
      <form onSubmit={(e) => { e.preventDefault(); if (/^[1-9]\d{5}$/.test(v)) { try { localStorage.setItem('shop.pin', v); } catch { /* private mode */ } onSave(v); } }}>
        <label className="b-field">{s.t('pincode')}<input autoFocus inputMode="numeric" maxLength={6} value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, ''))} /></label>
        {v.length === 6 && (area ? <p className="b-ok">{s.t('deliverTo')} {area.name}{area.days ? ` · ${s.t('deliveryDays')} ${area.days}` : ''}</p> : <p className="b-bad">{s.t('notDeliver')}</p>)}
        <button className="b-btn wide" disabled={!/^[1-9]\d{5}$/.test(v)}>{s.t('save')}</button>
      </form>
    </Sheet>
  );
}

function Skeleton() {
  return <div className="b-skel"><div className="sk hero" /><div className="b-grid">{Array.from({ length: 8 }, (_, i) => <div key={i} className="sk card" />)}</div></div>;
}

/** Pictures of every category under the header. */
function CatStrip({ onMenu }: { onMenu: () => void }) {
  const s = useStore();
  const cats = [...new Set(s.cards.map((c) => c.product.category))].map((k) => { const l = s.cards.filter((c) => c.product.category === k); return { k, c: l.find((c) => c.photo) ?? l[0] }; });
  return (
    <nav className="f-cats" aria-label={s.t('categories')}><div>
      <button onClick={onMenu}><span><Icon name="menu" /></span>{s.t('all')}</button>
      <a href="#/sale"><span className="pc">%</span>{s.t('offers')}</a>
      <a href="#/new"><span className="pc">★</span>{s.t('newArrivals')}</a>
      {cats.map(({ k, c }) => <a key={k} href={`#/k/${encodeURIComponent(k)}`}><span><Pic c={c} /></span>{k}</a>)}
      <Lang />
    </div></nav>
  );
}

/** Search box in the header: type, speak or use a photo; results drop down under it. */
function SearchBar() {
  const s = useStore();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [hearing, setHearing] = useState(false);
  const box = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const hash = () => { setOpen(false); const m = location.hash.match(/^#\/s\/(.+)/); try { setQ(m ? decodeURIComponent(m[1]) : ''); } catch { setQ(''); } };
    hash(); addEventListener('pointerdown', out); addEventListener('focusin', out); addEventListener('keydown', esc); addEventListener('hashchange', hash);
    return () => { removeEventListener('pointerdown', out); removeEventListener('focusin', out); removeEventListener('keydown', esc); removeEventListener('hashchange', hash); };
  }, []);
  const recent = load<string[]>('shop.searches', []);
  const submit = (v: string) => {
    const x = v.trim(); if (!x) return;
    save('shop.searches', [x, ...recent.filter((r) => r !== x)].slice(0, 6));
    setQ(x); setOpen(false); (document.activeElement as HTMLElement | null)?.blur(); go(`#/s/${encodeURIComponent(x)}`);
  };
  const typed = open ? q : '';
  const local = typed.trim().length > 1 ? mixed(s.cards.filter((c) => matches(c, typed, s.extra.get(c.product.id)))).slice(0, 6) : [];
  const ai = useAiSearch(typed, local.length);
  const live = local.length ? local : cardsFor(ai.res?.ids, s.cards).slice(0, 6);
  return (
    <form ref={box} className="m-find" role="search" onSubmit={(e) => { e.preventDefault(); submit(q); }}>
      <input type="search" value={q} onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); }} placeholder={s.t('search')} aria-label={s.t('search')} autoComplete="off" enterKeyHint="search" />
      {speechSupported() && <button type="button" className={`b-mic ${hearing ? 'on' : ''}`} aria-label={s.t('voiceSearch')} onClick={async () => {
        if (hearing) return; setHearing(true);
        try { const said = (await listen(s.lang === 'ta' ? 'ta-IN' : 'en-IN').done).trim(); if (said) submit(said); } catch { /* mic blocked */ }
        setHearing(false);
      }}>🎤</button>}
      <button className="go" aria-label={s.t('search')}><Icon name="search" /></button>
      {open && s.products && (
        <div className="f-drop">
          {live.length > 0 ? live.map((c) => (
            <a key={c.key} href={cardHref(c)} onClick={() => setOpen(false)}><span><Pic c={c} /></span><b>{c.product.name}{c.colour.name ? ` · ${c.colour.name}` : ''}<small>{c.product.category}</small></b><i>{rs(c.price)}</i></a>)) : <>
            {recent.length > 0 && <><h4>{s.t('recentSearches')}</h4><p>{recent.map((r) => <button type="button" key={r} onClick={() => submit(r)}>{r}</button>)}</p></>}
            <h4>{s.t('searchHint')}</h4>
            <p>{[...new Set([...s.cards.map((c) => c.product.category), ...s.cards.map((c) => c.product.name)])].slice(0, 8).map((g) => <button type="button" key={g} onClick={() => submit(g)}>{g}</button>)}</p>
          </>}
          {!local.length && ai.res?.understood && <small>{aiT(s.lang)('youMeant')}: {ai.res.understood}</small>}
          <div className="ph"><PhotoSearch lang={s.lang} onResult={(ids, seen) => { setPhotoHit(ids, seen); setOpen(false); go(`#/photo/${Date.now()}`); }} /></div>
        </div>
      )}
    </form>
  );
}

function Policy({ which }: { which: string }) {
  const s = useStore(); const site = s.site!;
  const map: Record<string, [Parameters<typeof s.t>[0], string]> = { about: ['about', site.about], shipping: ['shipping', site.policies.shipping], returns: ['returns', site.policies.returns],
    privacy: ['privacy', site.policies.privacy], terms: ['terms', site.policies.terms], contact: ['contact', site.policies.contact ?? ''] };
  const [k, text] = map[which] ?? map.about;
  return <section className="b-page b-prose"><h1 className="b-h1">{s.t(k)}</h1>{text.split(/\n+/).map((p, i) => <p key={i}>{p}</p>)}</section>;
}

function Wish({ shared }: { shared?: string }) {
  const s = useStore();
  const keys = shared ? shared.split(',') : s.wish;
  const list = s.cards.filter((x) => keys.includes(x.key) || (!!x.at && keys.includes(x.key.replace(/:\d+(:d\d+)?$/, ''))));
  const link = `${location.origin}${location.pathname}#/wish/${s.wish.join(',')}`;
  return <section className="b-page"><h1 className="b-h1">{shared ? s.t('sharedWish') : s.t('wishlist')} <small>{list.length}</small></h1>
    {!shared && list.length > 0 && <p><a className="b-btn ghost small" href={`https://wa.me/?text=${encodeURIComponent(`${s.t('myWishlist')}: ${link}`)}`} target="_blank" rel="noreferrer">💬 {s.t('shareWish')}</a></p>}
    {list.length ? <Grid list={list} /> : <div className="b-empty"><p>♡</p><p>{s.t('wishEmpty')}</p><a className="b-btn" href="#/">{s.t('continueShopping')}</a></div>}</section>;
}
