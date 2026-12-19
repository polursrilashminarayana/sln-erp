import { useEffect, useState } from 'react';
import { countdownParts, type Card } from '../shop/cart';
import { img, LOGO, rs, wa } from './api';
import { offerBadge } from './offers';
import { useStore } from './store';
import FestivalHero from './FestivalHero';
import { forYou, VideoBand } from './Textile';
import { Carousel, Grid, ProductCard, Reveal, Stars } from './ui';

export default function Home() {
  const s = useStore();
  const site = s.site!;
  const byId = (id: string) => s.cards.find((c) => c.product.id === id);
  const newIn = s.cards.filter((c) => s.extra.get(c.product.id)?.is_new);
  const newList = (newIn.length >= 4 ? newIn : s.cards).slice(0, 16);
  const best = [...s.cards].sort((a, b) => (s.extra.get(b.product.id)?.sold ?? 0) - (s.extra.get(a.product.id)?.sold ?? 0)).filter((c) => c.anyInStock).slice(0, 16);
  const picks = s.cards.filter((c) => c.product.featured);
  const mine = forYou(s.cards, s.recent, s.wish);
  const area = site.delivery.areas[0];
  const trust = s.siteX.trust ?? ['Genuine silks & quality fabrics', 'Easy exchange in 7 days', 'Secure UPI & cash on delivery', 'Fast courier across India'];
  const trustIcons = ['❖', '↺', '🔒', '🚚'];

  return (
    <>
      {s.siteX.hero?.on && s.siteX.hero.title ? <FestivalHero hero={s.siteX.hero} /> : <Hero />}
      {s.offers.length > 0 && (
        <div className="b-offers-band">
          {s.offers.slice(0, 4).map((o) => (
            <button key={o.title} className="b-offer-chip" onClick={() => { if (o.code) { void navigator.clipboard?.writeText(o.code); s.toast(`${s.t('copied')}: ${o.code}`); } }}>
              <b>{offerBadge(o)}</b><span>{o.title}</span><i>{o.code ? `${s.t('useCode')} ${o.code}` : s.t('autoApplied')}</i>
            </button>
          ))}
        </div>
      )}

      <section className="b-sec">
        <h2 className="b-h2 center">{s.t('storiesTitle')}</h2>
        <div className="b-stories">
          <a href="#/new" className="b-story"><span className="ring"><span className="in gold">✦</span></span><b>{s.t('newArrivals')}</b></a>
          {s.groups.map((g) => {
            const ph = s.cards.find((x) => x.product.group === g && x.photo)?.photo;
            return <a key={g} href={`#/c/${encodeURIComponent(g)}`} className="b-story"><span className="ring">{ph ? <img src={img(ph)} alt="" loading="lazy" /> : <span className="in">{g[0]}</span>}</span><b>{g}</b></a>;
          })}
          <a href="#/sale" className="b-story"><span className="ring"><span className="in red">％</span></span><b>{s.t('offers')}</b></a>
        </div>
      </section>

      {mine.length >= 3 && <Carousel title={`✨ ${s.t('forYou')}`}>{mine.map((c) => <ProductCard key={c.key} c={c} />)}</Carousel>}
      <Countdown />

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

      <Reveal><VideoBand /></Reveal>
      {newList.length > 0 && <Carousel title={s.t('newArrivals')} link="#/new">{newList.map((c) => <ProductCard key={c.key} c={c} />)}</Carousel>}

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
                    <a key={c.key} href={`#/p/${c.product.id}/${c.colour.colour_id ?? '-'}`}>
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

      <Reveal><section className="b-sec"><h2 className="b-h2 center">{s.t('exploreAll')}</h2><Grid list={s.cards.slice(0, 24)} />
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

function Hero() {
  const s = useStore();
  const site = s.site!;
  const n = site.banners?.length ?? 0;
  const [i, setI] = useState(0);
  useEffect(() => { if (n > 1) { const id = setInterval(() => setI((x) => (x + 1) % n), 5500); return () => clearInterval(id); } }, [n]);
  if (!n) {
    const ph = s.cards.filter((c) => c.photo).slice(0, 3);
    return (
      <section className="b-hero plain">
        <div className="b-hero-copy">
          <small>Polur · Tiruvannamalai</small>
          <h1>Sri Lashmi Narayana<span>Silks &amp; Readymades</span></h1>
          <p>{site.tagline}</p>
          <a className="b-btn gold" href="#/all">{s.t('shopNow')}</a>
        </div>
        <div className="b-hero-art">
          {ph.length ? ph.map((c, j) => <img key={c.key} src={img(c.photo!)} alt="" className={`f${j}`} />) : <img src={LOGO} alt="" className="logo" />}
        </div>
      </section>
    );
  }
  return (
    <section className="b-hero">
      {site.banners.map((b, j) => {
        const body = (<>
          <img src={img(b.path)} alt={b.title ?? ''} />
          {b.title && <span className="b-hero-cap"><small>Sri Lashmi Narayana</small><b>{b.title}</b><i className="b-btn gold">{s.t('shopNow')}</i></span>}
        </>);
        return <div key={j} className={`b-slide ${j === i ? 'on' : ''}`} aria-hidden={j !== i}>{b.link ? <a href={b.link}>{body}</a> : <a href="#/all">{body}</a>}</div>;
      })}
      {n > 1 && <div className="b-dots">{site.banners.map((_, j) => <button key={j} aria-label={`Banner ${j + 1}`} className={j === i ? 'on' : ''} onClick={() => setI(j)} />)}</div>}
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
