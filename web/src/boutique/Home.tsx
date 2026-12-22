import { useEffect, useRef, useState } from 'react';
import { countdownParts, offPct, type Card } from '../shop/cart';
import { cardHref, img, LOGO, rs, wa } from './api';
import { offerBadge } from './offers';
import { useStore } from './store';
import { cardText, Scene } from './art';
import { forYou, VideoBand } from './Textile';
import { Carousel, Grid, mixed, Pic, ProductCard, Reveal, Stars } from './ui';

export default function Home() {
  const s = useStore();
  const site = s.site!;
  const byId = (id: string) => s.cards.find((c) => c.product.id === id);
  const newIn = s.cards.filter((c) => s.extra.get(c.product.id)?.is_new);
  const newList = mixed((newIn.length >= 4 ? newIn : s.cards).filter((c) => c.anyInStock)).slice(0, 16);
  const best = mixed([...s.cards].sort((a, b) => (s.extra.get(b.product.id)?.sold ?? 0) - (s.extra.get(a.product.id)?.sold ?? 0)).filter((c) => c.anyInStock)).slice(0, 16);
  const picks = s.cards.filter((c) => c.product.featured);
  const mine = forYou(s.cards, s.recent, s.wish);
  const area = site.delivery.areas[0];
  const trust = s.siteX.trust ?? ['Genuine silks & quality fabrics', 'Easy exchange in 7 days', 'Secure UPI & cash on delivery', 'Fast courier across India'];
  const trustIcons = ['❖', '↺', '🔒', '🚚'];

  const deals = mixed([...s.cards].filter((c) => c.anyInStock && offPct(c.mrp, c.price) > 0).sort((a, b) => offPct(b.mrp, b.price) - offPct(a.mrp, a.price))).slice(0, 14);
  // one tile per product, biggest discount first
  const tiles = [...new Set(deals.map((c) => c.product.id))].map((id) => { const l = s.cards.filter((c) => c.product.id === id && c.anyInStock);
    return { c: l.find((c) => c.photo) ?? l[0], low: Math.min(...l.map((c) => c.price)), off: Math.max(...l.map((c) => offPct(c.mrp, c.price))) }; });
  // four-picture panels: a category with 4 products, or a product with 4 colours
  const live = s.cards.filter((c) => c.anyInStock);
  const byCat = [...new Set(live.map((c) => c.product.category))].map((k) => ({ k, href: `#/k/${encodeURIComponent(k)}`, all: [...new Map(live.filter((c) => c.product.category === k).map((c) => [c.product.id, c])).values()], colour: false }));
  const byProduct = [...new Set(live.map((c) => c.product.id))].map((id) => { const all = live.filter((c) => c.product.id === id && c.colour.name); return { k: all[0]?.product.name ?? '', href: `#/s/${encodeURIComponent(all[0]?.product.name ?? '')}`, all, colour: true }; });
  const panels = [...byCat, ...byProduct].filter((p) => p.all.length >= 4).slice(0, 4);
  const budgets = [29900, 49900, 99900, 199900].filter((b, i, all) => s.cards.some((c) => c.price <= b && c.price > (all[i - 1] ?? 0)));

  return (
    <>
      <Hero />
      {s.offers.length > 0 && (
        <div className="b-offers-band">
          {s.offers.slice(0, 4).map((o) => (
            <button key={o.title} className="b-offer-chip" onClick={() => { if (o.code) { void navigator.clipboard?.writeText(o.code); s.toast(`${s.t('copied')}: ${o.code}`); } }}>
              <b>{offerBadge(o)}</b><span>{o.title}</span><i>{o.code ? `${s.t('useCode')} ${o.code}` : s.t('autoApplied')}</i>
            </button>
          ))}
        </div>
      )}

      <Countdown />
      {tiles.length > 2 && <Carousel title={s.t('deals')} link="#/sale">{tiles.map(({ c, low, off }) => (
        <a key={c.key} className="f-tile" href={cardHref(c)}><span><Pic c={c} /></span>{c.product.name}<b>{s.t('from', { x: rs(low) })}</b><em>{s.t('upTo', { n: off })}</em></a>))}</Carousel>}

      {panels.length > 1 && <div className={`m-quad n${panels.length}`}>{panels.map((p) => (
        <div key={p.k + p.href}><h3>{p.k}<small>{p.colour ? `${s.t('nColours', { n: new Set(p.all.map((c) => c.colour.colour_id)).size })} · ` : ''}{s.t('from', { x: rs(Math.min(...p.all.map((c) => c.price))) })}</small></h3>
          <div className="q">{p.all.slice(0, 4).map((c) => <a key={c.key} href={cardHref(c)}><span><Pic c={c} /></span>{p.colour ? c.colour.name : c.product.name}</a>)}</div>
          <a className="b-link" href={p.href}>{s.t('seeMore')}</a></div>))}</div>}

      {mine.length >= 3 && <Carousel title={s.t('forYou')}>{mine.map((c) => <ProductCard key={c.key} c={c} />)}</Carousel>}

      {budgets.length > 1 && <section className="b-sec"><h2 className="b-h2">{s.t('budget')}</h2>
        <div className="m-budget">{budgets.map((b) => <a key={b} href={`#/under/${b}`}><span>{s.t('under')}</span>{rs(b)}</a>)}</div></section>}

      {newList.length > 0 && <Carousel title={s.t('newArrivals')} link="#/new">{newList.map((c) => <ProductCard key={c.key} c={c} />)}</Carousel>}
      {s.siteX.occasions.length > 0 && (
        <Reveal><section className="b-sec">
          <h2 className="b-h2 center">{s.t('occasions')}</h2>
          <div className="b-occasions">
            {s.siteX.occasions.map((o, i) => {
              const ph = o.path ? img(o.path) : (() => { const c = s.cards.find((x) => s.extra.get(x.product.id)?.tags?.includes(o.name) && x.photo); return c?.photo ? img(c.photo) : null; })();
              return (
                <a key={o.name} href={`#/o/${encodeURIComponent(o.name)}`} className={`b-occ v${i % 6}`}>
                  {ph && <img src={ph} alt="" loading="lazy" />}
                  <span><small>{s.t('occasion')}</small><b>{o.name}</b><i>{s.t('shopNow')} →</i></span>
                </a>
              );
            })}
          </div>
        </section></Reveal>
      )}

      {s.siteX.lookbook.length > 0 && (
        <Reveal><section className="b-sec">
          <h2 className="b-h2 center">{s.t('lookbook')}</h2>
          {s.siteX.lookbook.map((l, i) => {
            const items = l.product_ids.map(byId).filter(Boolean) as Card[];
            return (
              <div key={i} className={`b-look ${i % 2 ? 'flip' : ''}`}>
                <a className="b-look-img" href={`#/look/${i}`}><img src={img(l.path)} alt={l.title} loading="lazy" />
                  <em className="b-look-open">{s.t('shopLook')} →</em></a>
                <div className="b-look-info">
                  <small>{s.t('lookbook')}</small><h3>{l.title}</h3>{l.text && <p>{l.text}</p>}
                  <h4>{s.t('shopLook')}</h4>
                  <div className="b-look-items">{items.map((c) => (
                    <a key={c.key} href={cardHref(c)}>
                      {c.photo ? <img src={img(c.photo)} alt="" loading="lazy" /> : <img src={LOGO} alt="" />}
                      <span>{c.product.name}<b>{rs(c.price)}</b></span>
                    </a>))}</div>
                </div>
              </div>
            );
          })}
        </section></Reveal>
      )}

      {picks.length > 0 && <Reveal><section className="b-sec"><h2 className="b-h2 center">{s.t('featured')}</h2><Grid list={picks.slice(0, 8)} /></section></Reveal>}
      {best.length > 0 && <Carousel title={s.t('bestsellers')} link="#/best">{best.map((c) => <ProductCard key={c.key} c={c} />)}</Carousel>}

      <Reveal><VideoBand /></Reveal>
      <Reveal><section className="b-trust">
        {trust.map((x, i) => <div key={x}><span>{trustIcons[i % 4]}</span><b>{x}</b>{i === 3 && area?.free_above ? <small>{s.t('free')} ≥ {rs(area.free_above)}</small> : null}</div>)}
      </section></Reveal>

      {s.topReviews.length > 0 && (
        <section className="b-sec">
          <h2 className="b-h2 center">{s.t('lovedBy')}</h2>
          <div className="b-reviews-rail">{s.topReviews.map((r, i) => (
            <a key={i} className="b-review-card" href={r.product_id ? `#/p/${r.product_id}/-` : '#/'}>
              <Stars value={r.rating} /><p>“{r.body}”</p><b>— {r.name}</b><small>{r.product}</small>
            </a>))}</div>
        </section>
      )}

      <Reveal><section className="b-sec"><h2 className="b-h2 center">{s.t('exploreAll')}</h2><Grid list={mixed(s.cards).slice(0, 24)} />
        {s.cards.length > 24 && <p className="b-center-row"><a className="b-btn ghost" href="#/all">{s.t('viewAll')} ({s.cards.length})</a></p>}</section></Reveal>

      <Reveal><section className="b-visit">
        <div>
          <small>{s.t('visit')}</small>
          <h2>{s.t('visitStore')}</h2>
          <p>{site.shop?.address}{site.shop?.district ? `, ${site.shop.district}${/district/i.test(site.shop.district) ? '' : ' District'}` : ''}{site.shop?.pincode ? ` – ${site.shop.pincode}` : ''}</p>
          {s.siteX.hours && <p>🕖 {s.siteX.hours}</p>}
          <div className="b-visit-btns">
            <a className="b-btn" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('Sri Lashmi Narayana Silks Polur')}`} target="_blank" rel="noreferrer">📍 {s.t('directions')}</a>
            {site.shop?.phone && <a className="b-btn ghost" href={`tel:+91${site.shop.phone.replace(/\D/g, '').slice(-10)}`}>📞 {s.t('call')}</a>}
          </div>
        </div>
        <div className="b-join">
          <p>{s.t('joinWa')}</p>
          <a className="b-btn wa" href={wa(site.whatsapp, 'Hello, please add me to your new arrivals & offers list')} target="_blank" rel="noreferrer">💬 {s.t('joinWaBtn')}</a>
        </div>
      </section></Reveal>
    </>
  );
}

/** Home banners: the festival banner and photo banners set in the ERP come first; the drawn ones fill in when there are none. */
function Hero() {
  const s = useStore();
  const h = s.siteX.hero;
  const find = (re: RegExp): string => { const g = s.cards.find((c) => re.test(cardText(c).toLowerCase())); return g ? `#/k/${encodeURIComponent(g.product.category)}` : '#/all'; };
  const own = [
    ...(h?.on && h.title ? [{ title: h.title, sub: h.subtitle ?? '', cta: h.cta, link: h.link || '#/all', photo: h.fg ?? h.bg ?? null, scene: 0 }] : []),
    ...(s.site!.banners ?? []).map((b) => ({ title: b.title ?? '', sub: '', cta: undefined, link: b.link || '#/all', photo: b.path as string | null, scene: 0 })),
  ];
  const has = (re: RegExp) => s.cards.some((c) => re.test(cardText(c).toLowerCase()));
  const drawn = [
    { title: s.t('heroSarees'), sub: s.t('heroSareesSub'), cta: undefined, link: find(/saree|sari|pattu/), photo: null, scene: 0, show: has(/saree|sari|pattu/) },
    { title: s.t('heroWear'), sub: s.t('heroWearSub'), cta: undefined, link: '#/all', photo: null, scene: 1, show: true },
    { title: s.t('heroFamily'), sub: s.t('heroFamilySub'), cta: undefined, link: '#/all', photo: null, scene: 2, show: has(/\bmen|shirt|dhoti|veshti/) && has(/kid|boy|girl|frock/) },
  ].filter((x) => x.show);   // a banner never promises something that is not in the shop
  const slides = own.length ? own : drawn;
  const box = useRef<HTMLDivElement>(null);
  const move = (d: number) => { const el = box.current; if (!el) return; const i = Math.round(el.scrollLeft / el.clientWidth); el.scrollTo({ left: ((i + d + slides.length) % slides.length) * el.clientWidth, behavior: 'smooth' }); };
  return (
    <section className="m-hero" aria-label="Sri Lashmi Narayana Silks & Readymades">
      <div className="m-slides" ref={box}>{slides.map((x, i) => (
        <div key={i} className={`m-slide c${x.photo ? i % 3 : x.scene} ${x.title ? '' : 'full'}`}>
          {x.title && <div>{i ? <h2>{x.title}</h2> : <h1>{x.title}</h1>}{x.sub && <p>{x.sub}</p>}<a className="b-btn gold" href={x.link}>{x.cta || s.t('shopNow')}</a></div>}
          {x.photo ? <a className="m-shot" href={x.link}><img src={img(x.photo)} alt={x.title} /></a> : <Scene kind={x.scene} />}
        </div>))}</div>
      {slides.length > 1 && <div className="m-move"><button aria-label="Previous" onClick={() => move(-1)}>‹</button><button aria-label="Next" onClick={() => move(1)}>›</button></div>}
    </section>
  );
}

function Countdown() {
  const s = useStore();
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  const cd = s.site!.countdown;
  if (!cd?.on || !cd.ends_at) return null;
  const c = countdownParts(cd.ends_at, now);
  if (c.done) return null;
  return (
    <a className="b-countdown" href="#/sale">
      <span className="t">{cd.title}</span>
      <span className="n">{([['d', s.t('days')], ['h', s.t('hrs')], ['m', s.t('mins')], ['s', s.t('secs')]] as const).map(([k, l]) => <b key={k}>{String(c[k]).padStart(2, '0')}<small>{l}</small></b>)}</span>
      <span className="b-btn gold small">{s.t('shopNow')} →</span>
    </a>
  );
}
