import { useEffect, useMemo, useRef, useState } from 'react';
import { addLine, areaFor, atPrice, designsAt, hasCommon, photosOf, pricesOf, deliveryFee, offPct, type Card, type Colour } from '../shop/cart';
import { call, go, img, rs, wa, youtubeEmbed, type Reviews } from './api';
import { offerBadge } from './offers';
import { useLook } from '../shopai/widgets';
import { cardsFor, similarCards } from '../shopai/api';
import { useStore } from './store';
import { Drawn } from './art';
import { Carousel, ProductCard, Sheet, Stars } from './ui';
import Spin360 from '../components/Spin360';
import SetBuilder from './SetBuilder';
import { Approx, AskChips, ReviewSummary, ServicesBox, SizeFinder, SpecTable } from './Textile';

export default function ProductPage({ id, colourId, price: wanted, design: wantedDesign }: { id: string; colourId: string; price: number; design: number | null }) {
  const s = useStore();
  const p = s.products!.find((x) => x.id === id);
  const full: Colour | undefined = p?.colours.find((x) => (x.colour_id ?? '-') === colourId) ?? p?.colours[0];
  const x = s.extra.get(id);
  // sold at several prices: each price is its own item, with its own sizes
  const allPrices = full ? pricesOf(full) : [];
  const live = full ? allPrices.filter((v) => full.sizes.some((z) => z.price === v && z.in_stock)) : [];
  const at = allPrices.length > 1 ? (allPrices.includes(wanted) ? wanted : live[0] ?? allPrices[0]) : 0;
  const now = at || allPrices[0];
  const designs = full ? designsAt(full, now) : [];
  const choices = full && (designs.length || hasCommon(full, now)) ? [...designs, 0].map((d) => ({ d, k: atPrice(full, now, d) })).filter((o) => o.k.sizes.length) : [];
  const design = choices.length ? (choices.find((o) => o.d === wantedDesign) ?? choices.find((o) => o.k.sizes.some((z) => z.in_stock)) ?? choices[0]).d : 0;
  const colour = useMemo(() => (full && (at || choices.length) ? atPrice(full, now, design) : full), [full, now, design]); // eslint-disable-line react-hooks/exhaustive-deps
  const tail = at || choices.length ? `/${now}${choices.length ? `/${design}` : ''}` : '';
  const wishKey = `${id}:${colour?.colour_id ?? ''}${at || choices.length ? `:${now}${design ? `:d${design}` : ''}` : ''}`;
  const [sizeId, setSizeId] = useState('');
  const [qty, setQty] = useState(1);
  const [warn, setWarn] = useState(false);
  const [chart, setChart] = useState(false);
  const [notify, setNotify] = useState<string | null>(null);
  const [pin, setPin] = useState(() => (localStorage.getItem('shop.pin') ?? ''));
  const [sticky, setSticky] = useState(false);
  const [peek, setPeek] = useState<Colour | null>(null);
  const btns = useRef<HTMLDivElement>(null);

  useEffect(() => { setSizeId(colour?.sizes.length === 1 && colour.sizes[0].in_stock ? colour.sizes[0].variant_id : ''); setQty(1); setWarn(false); if (p) s.seen(p.id); }, [id, colourId, now, design]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = btns.current; if (!el || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver(([e]) => setSticky(!e.isIntersecting && e.boundingClientRect.top < 0));
    io.observe(el); return () => io.disconnect();
  }, [id]);
  const lookIds = useLook(id);
  if (!p || !colour) return <p className="b-center">{s.t('notFound')}</p>;

  const shown = peek ?? colour;
  const photos = photosOf(shown, p);
  const mySet = (s.siteX.sets ?? []).find((st) => st.product_ids.includes(p.id) && st.product_ids.length > 1);
  const sz = colour.sizes.find((z) => z.variant_id === sizeId);
  const price = sz?.price ?? Math.min(...colour.sizes.map((z) => z.price));
  const mrp = sz?.mrp ?? colour.sizes.find((z) => z.price === price)?.mrp ?? p.mrp;
  const anyStock = colour.sizes.some((z) => z.in_stock);
  const chartText = s.siteX.size_charts[p.category] ?? s.siteX.size_charts[p.group] ?? '';
  const area = pin.length === 6 ? areaFor(pin, s.site!.delivery.areas) : null;
  const sameTag = (c: Card) => (s.extra.get(c.product.id)?.tags ?? []).some((t) => x?.tags?.includes(t));
  const aiLook = cardsFor(lookIds, s.cards);
  const look = aiLook.length ? aiLook.slice(0, 8) : s.cards.filter((c) => c.product.id !== p.id && c.product.category !== p.category && (x?.tags?.length ? sameTag(c) : c.product.group === p.group)).slice(0, 8);
  const similar = similarCards(s.cards, p.id, 12);
  const recent = s.recent.filter((r) => r !== p.id).map((r) => s.cards.find((c) => c.product.id === r)).filter(Boolean).slice(0, 10) as Card[];
  const url = `${location.origin}${location.pathname}#/p/${p.id}/${colour.colour_id ?? '-'}${tail}`;

  function add(then?: string) {
    if (!sz) { setWarn(true); document.querySelector('.b-sizes')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    s.setCart((cart) => addLine(cart, { variant_id: sz.variant_id, product_id: p!.id, colour_id: colour!.colour_id, name: p!.name, colour: colour!.name,
      size: sz.size, price: sz.price, mrp: sz.mrp, photo: photos[0] ?? null, qty, ...(design ? { design } : {}) }));
    s.toast(`✓ ${s.t('added')}`);
    if (then) go(then);
  }
  async function share() {
    const text = `${p!.name}${colour!.name ? ` (${colour!.name})` : ''} – ${rs(price)} at Sri Lashmi Narayana Silks`;
    if (navigator.share) { try { await navigator.share({ title: p!.name, text, url }); return; } catch { return; } }
    window.open(`https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`, '_blank', 'noopener');
  }

  return (
    <div className="b-page">
      <nav className="b-crumbs"><a href="#/">{s.t('home')}</a> › <a href={`#/c/${encodeURIComponent(p.group)}`}>{p.group}</a> › <span>{p.name}</span></nav>
      <div className="b-pdp">
        <Gallery photos={photos} spin={shown.spin ?? []} video={x?.video ?? null} alt={`${p.name} ${colour.name}`} text={`${p.name} ${p.category} ${p.group}`} hex={shown.hex} badge={x?.is_new ? s.t('newTag') : null} />
        <div className="b-pdp-info">
          {p.brand && <span className="b-brand">{p.brand}</span>}
          <h1 className="b-pdp-name">{p.name}{design ? ` · ${s.t('design')} ${design}` : ''}</h1>
          {x?.rating ? <a href="#reviews" className="b-rate" onClick={(e) => { e.preventDefault(); document.getElementById('reviews')?.scrollIntoView({ behavior: 'smooth' }); }}><Stars value={x.rating} /> {x.rating} · {x.reviews} {s.t('reviews').toLowerCase()}</a> : null}
          <p className="b-price big"><b>{rs(price)}</b>{mrp > price && <><s>{s.t('mrp')} {rs(mrp)}</s><em>{offPct(mrp, price)}% OFF</em></>}<Approx paise={price} /></p>
          <p className="b-muted small">{s.t('inclTaxes')}</p>

          {s.offers.length > 0 && (
            <div className="b-pdp-offers">
              {s.offers.slice(0, 3).map((o) => (
                <button key={o.title} onClick={() => { if (o.code) { void navigator.clipboard?.writeText(o.code); s.toast(`${s.t('copied')}: ${o.code}`); } }}>
                  <b>{offerBadge(o)}</b> {o.title} {o.code ? <code>{o.code}</code> : <i>{s.t('autoApplied')}</i>}
                </button>))}
            </div>
          )}

          {choices.length > 1 && (<>
            <h4>{s.t('designs')}</h4>
            <div className="m-designs">{choices.map(({ d, k }) => { const ph = photosOf(k, p)[0]; const href = `#/p/${p.id}/${full!.colour_id ?? '-'}/${now}/${d}`; return (
              <a key={d} href={href} className={`${d === design ? 'on' : ''} ${k.sizes.some((z) => z.in_stock) ? '' : 'oos'}`} aria-current={d === design} onClick={(e) => { e.preventDefault(); location.replace(href); }}>
                {ph ? <img src={img(ph)} alt="" /> : <Drawn text={`${p.name} ${p.category} ${p.group}`} hex={k.hex} />}<span>{d ? `${s.t('design')} ${d}` : s.t('all')}</span></a>); })}</div>
          </>)}

          {at > 0 && (<>
            <h4>{s.t('otherPrices')}</h4>
            <div className="m-prices">{allPrices.filter((v) => v === at || live.includes(v)).map((v) => (
              <a key={v} href={`#/p/${p.id}/${colour.colour_id ?? '-'}/${v}`} className={v === at ? 'on' : ''} aria-current={v === at}
                onClick={(e) => { e.preventDefault(); location.replace(`#/p/${p.id}/${colour.colour_id ?? '-'}/${v}`); }}>{rs(v)}</a>))}</div>
          </>)}

          {p.colours.length > 1 && (<>
            <h4>{s.t('colour')}: <span>{shown.name}</span>{peek && peek !== full && <small className="b-muted"> · {s.t('tapToChoose')}</small>}</h4>
            <div className="b-colours" onMouseLeave={() => setPeek(null)}>{p.colours.map((k) => (
              <a key={k.colour_id ?? '-'} href={`#/p/${p.id}/${k.colour_id ?? '-'}`} className={`${k === full ? 'on' : ''} ${k.sizes.some((z) => z.in_stock) ? '' : 'oos'}`} title={k.name} aria-label={k.name}
                onMouseEnter={() => setPeek(k)} onFocus={() => setPeek(k)} onBlur={() => setPeek(null)}
                onClick={(e) => { e.preventDefault(); setPeek(null); location.replace(`#/p/${p.id}/${k.colour_id ?? '-'}`); }}>
                {k.photos[0] ?? k.item_photos?.[0] ? <img src={img(k.photos[0] ?? k.item_photos![0].path)} alt="" /> : <i style={{ background: k.hex ?? '#ddd' }} />}</a>))}</div>
          </>)}

          {colour.sizes.some((z) => z.size) && (<>
            <h4 className="b-size-head">{s.t('size')} <span className="b-size-links"><SizeFinder p={p} onPick={(v) => { const z = colour.sizes.find((x) => x.size === v); if (z?.in_stock) { setSizeId(z.variant_id); setWarn(false); } else if (z) setNotify(z.variant_id); }} />
              <button className="b-link" onClick={() => setChart(true)}>📏 {s.t('sizeChart')}</button></span></h4>
            <div className={`b-sizes ${warn && !sz ? 'warn' : ''}`}>{colour.sizes.map((z) => {
              const left = x?.left?.[z.variant_id];
              return (
                <button key={z.variant_id} className={`${z.variant_id === sizeId ? 'on' : ''} ${z.in_stock ? '' : 'oos'}`}
                  onClick={() => { if (!z.in_stock) { setNotify(z.variant_id); return; } setSizeId(z.variant_id); setWarn(false); }}>
                  {z.size || '—'}{left ? <small>{left} left</small> : null}
                </button>
              );
            })}</div>
            {warn && !sz && <p className="b-bad small">{s.t('chooseSize')}</p>}
            {sz && x?.left?.[sz.variant_id] ? <p className="b-hurry">🔥 {s.t('onlyLeft', { n: x.left[sz.variant_id] })}</p> : null}
          </>)}

          {(s.siteX.services ?? []).length > 0 && <ServicesBox p={p} services={s.siteX.services!} />}
          <div className="b-qty"><span>{s.t('qty')}</span><button onClick={() => setQty(Math.max(1, qty - 1))} aria-label="−">−</button><b>{qty}</b><button onClick={() => setQty(Math.min(20, qty + 1))} aria-label="+">+</button></div>
          <div className="b-pdp-btns" ref={btns}>
            {anyStock ? <>
              <button className="b-btn ghost" onClick={() => add()}>👜 {s.t('addToCart')}</button>
              <button className="b-btn" onClick={() => add('#/checkout')}>{s.t('buyNow')}</button>
            </> : <button className="b-btn" onClick={() => setNotify(colour.sizes[0]?.variant_id ?? null)}>🔔 {s.t('notifyMe')}</button>}
            <button className={`b-icon-btn ${s.wish.includes(wishKey) ? 'on' : ''}`} aria-label={s.t('wishlist')} onClick={() => s.toggleWish(wishKey)}>{s.wish.includes(wishKey) ? '♥' : '♡'}</button>
          </div>

          <div className="b-deliv">
            <h4>🚚 {s.t('checkDelivery')}</h4>
            <div className="b-pin"><input inputMode="numeric" maxLength={6} placeholder={s.t('enterPincode')} value={pin} onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); setPin(v); if (v.length === 6) localStorage.setItem('shop.pin', v); }} /></div>
            {pin.length === 6 && (area
              ? <p className="b-ok small">✓ {s.t('deliverTo')} {area.name}{area.days ? ` · ${s.t('deliveryDays')} ${area.days}` : ''} · {s.t('deliveryFee')} {deliveryFee(price * qty, area, false) ? rs(deliveryFee(price * qty, area, false)) : s.t('free')}
                  {s.site!.payments.cod && <><br />✓ {s.t('codAvailable')}</>}</p>
              : <p className="b-bad small">{s.t('notDeliver')}</p>)}
          </div>

          <div className="b-pdp-actions">
            <button className="b-link" onClick={() => void share()}>↗ {s.t('share')}</button>
            {s.siteX.booking?.on !== false && s.siteX.booking?.video !== false && <a className="b-link" href={`#/book/${p.id}`}>📹 {s.t('seeOnVideo')}</a>}
            <a className="b-link" href={wa(s.site!.whatsapp, `Hello, I want to know about ${p.name}${colour.name ? ` (${colour.name})` : ''}${sz ? ` size ${sz.size}` : ''}. ${url}`)} target="_blank" rel="noreferrer">💬 {s.t('askWhatsapp')}</a>
          </div>

          <AskChips p={p} />
          <details className="b-acc" open><summary>{s.t('details')}</summary>
            <SpecTable attrs={p.attrs} />
            {p.description ? p.description.split(/\n+/).map((t, i) => <p key={i}>{t}</p>) : <p>{p.name}{p.brand ? ` by ${p.brand}` : ''} · {p.category}</p>}
            <p className="b-muted small">{colour.sizes.map((z) => z.sku).filter(Boolean).length ? `SKU ${sz?.sku ?? colour.sizes[0].sku}` : ''}</p>
          </details>
          <details className="b-acc"><summary>{s.t('deliveryExchange')}</summary>{[s.site!.policies.shipping, s.site!.policies.returns].flatMap((x) => x.split(/\n+/)).slice(0, 6).map((x, i) => <p key={i}>{x}</p>)}<p><a href="#/page/returns">{s.t('returns')} →</a></p></details>
          <details className="b-acc"><summary>{s.t('careTitle')}</summary><p>{s.t('careText')}</p></details>
        </div>
      </div>

      {mySet && <SetBuilder set={mySet} current={p} colourId={colour.colour_id ?? '-'} sizeId={sizeId} />}
      <ReviewsBlock productId={p.id} />
      {look.length > 0 && <Carousel title={s.t('completeLook')}>{look.map((c) => <ProductCard key={c.key} c={c} />)}</Carousel>}
      {similar.length > 0 && <Carousel title={s.t('similar')} link={`#/c/${encodeURIComponent(p.group)}`}>{similar.map((c) => <ProductCard key={c.key} c={c} />)}</Carousel>}
      {recent.length > 0 && <Carousel title={s.t('recentlyViewed')}>{recent.map((c) => <ProductCard key={c.key} c={c} />)}</Carousel>}

      {sticky && anyStock && (
        <div className="b-sticky only-m">
          <span><b>{rs(price)}</b>{mrp > price && <s>{rs(mrp)}</s>}</span>
          <button className="b-btn" onClick={() => add()}>{sz ? s.t('addToCart') : s.t('chooseSize')}</button>
        </div>
      )}

      <Sheet open={chart} onClose={() => setChart(false)} title={`${s.t('sizeChart')} · ${p.category}`}>
        {chartText ? <SizeTable text={chartText} /> : <p>{s.t('noSizeChart')}</p>}
        <a className="b-link" href={wa(s.site!.whatsapp, `Hello, please send the measurements for ${p.name}`)} target="_blank" rel="noreferrer">💬 {s.t('askWhatsapp')}</a>
      </Sheet>
      {notify && <NotifySheet variantId={notify} onClose={() => setNotify(null)} />}
    </div>
  );
}

/** Size chart text from the ERP: one row per line, columns split by "|" or tabs or commas. */
function SizeTable({ text }: { text: string }) {
  const rows = text.trim().split(/\n+/).map((r) => r.split(/\s*[|\t,]\s*/));
  if (rows.length < 2 || rows[0].length < 2) return <p style={{ whiteSpace: 'pre-line' }}>{text}</p>;
  return <table className="b-table"><thead><tr>{rows[0].map((h, i) => <th key={i}>{h}</th>)}</tr></thead><tbody>{rows.slice(1).map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table>;
}

function Gallery({ photos, spin, video, alt, badge, text, hex }: { text: string; hex: string | null; photos: string[]; spin: string[]; video: string | null; alt: string; badge: string | null }) {
  const s = useStore();
  const [i, setI] = useState(0);
  const [zoom, setZoom] = useState<number | null>(null);
  const [lens, setLens] = useState<{ x: number; y: number } | null>(null);
  const rail = useRef<HTMLDivElement>(null);
  const yt = video ? youtubeEmbed(video) : null;
  const spinUrls = spin.map(img);
  const labels = { drag: s.t('dragTurn'), zoomIn: s.t('zoomIn'), zoomOut: s.t('zoomOut'), reset: s.t('reset'), turn: s.t('turn') };
  const slides: ({ kind: 'img'; src: string } | { kind: 'video'; src: string } | { kind: 'spin'; src: string })[] = [
    ...(spin.length > 2 ? [{ kind: 'spin' as const, src: spin[0] }] : []), ...photos.map((src) => ({ kind: 'img' as const, src })), ...(video ? [{ kind: 'video' as const, src: video }] : [])];
  useEffect(() => { setI(0); rail.current?.scrollTo({ left: 0 }); }, [photos.join(), spin.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const goTo = (j: number) => { setI(j); rail.current?.scrollTo({ left: j * (rail.current?.clientWidth ?? 0), behavior: 'smooth' }); };
  if (!slides.length) return <div className="b-gallery"><div className="b-main-img m-drawn"><Drawn text={text} hex={hex} /><span className="m-soon">{s.t('photoSoon')}</span></div></div>;
  return (
    <div className="b-gallery">
      {slides.length > 1 && <div className="b-thumbs only-d">{slides.map((sl, j) => (
        <button key={j} className={`${j === i ? 'on' : ''} ${sl.kind === 'spin' ? 'b-th360' : ''}`} onClick={() => goTo(j)}>{sl.kind === 'video' ? <span>▶</span> : <img src={img(sl.src)} alt="" loading="lazy" />}{sl.kind === 'spin' && <em>360°</em>}</button>))}</div>}
      <div className="b-main-wrap">
        {badge && <span className="b-badges"><i className="new">{badge}</i></span>}
        <div className="b-main-img" ref={rail} onScroll={(e) => { const el = e.currentTarget; const j = Math.round(el.scrollLeft / el.clientWidth); if (j !== i) setI(j); }}>
          {slides.map((sl, j) => sl.kind === 'spin'
            ? <div key={j} className="b-slide-img spin"><Spin360 frames={spinUrls} alt={`${alt} 360°`} labels={labels} />
                <button className="b-full" aria-label={s.t('fullScreen')} onClick={() => setZoom(j)}>⛶</button></div>
            : sl.kind === 'img'
            ? <div key={j} className="b-slide-img" onClick={() => setZoom(j)}
                onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setLens({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 }); }}
                onMouseLeave={() => setLens(null)}>
                <img src={img(sl.src)} alt={alt} loading={j ? 'lazy' : 'eager'} />
                {lens && j === i && <span className="b-lens only-d" style={{ backgroundImage: `url(${img(sl.src)})`, backgroundPosition: `${lens.x}% ${lens.y}%` }} />}
              </div>
            : <div key={j} className="b-slide-img video">{yt ? <iframe src={yt} title={s.t('video')} allow="encrypted-media; picture-in-picture" allowFullScreen loading="lazy" /> : <video src={sl.src} controls playsInline preload="metadata" />}</div>)}
        </div>
        {slides.length > 1 && <div className="b-dots small only-m">{slides.map((_, j) => <button key={j} className={j === i ? 'on' : ''} aria-label={`${j + 1}`} onClick={() => goTo(j)} />)}</div>}
        <p className="b-muted small center only-m">{s.t('tapZoom')}</p>
      </div>
      {zoom != null && slides[zoom] && slides[zoom].kind !== 'video' && (
        <div className="b-zoom" role="dialog" aria-modal="true">
          <button className="b-x" aria-label="Close" onClick={() => setZoom(null)}>✕</button>
          <Spin360 className="b-zoom-view" frames={slides[zoom].kind === 'spin' ? spinUrls : [img(slides[zoom].src)]} alt={alt} labels={labels} autoTurn={false} />
          <p className="b-zoom-tip">{s.t('zoomTip')}</p>
          {slides.length > 1 && <div className="b-zoom-nav">
            <button onClick={() => setZoom((zoom - 1 + slides.length) % slides.length)}>‹</button><span>{zoom + 1} / {slides.length}</span><button onClick={() => setZoom((zoom + 1) % slides.length)}>›</button></div>}
        </div>
      )}
    </div>
  );
}

function ReviewsBlock({ productId }: { productId: string }) {
  const s = useStore();
  const [r, setR] = useState<Reviews | null>(null);
  const [missing, setMissing] = useState(false);
  const [write, setWrite] = useState(false);
  const [stars, setStars] = useState(5);
  const [body, setBody] = useState('');
  const [msg, setMsg] = useState('');
  const loadR = () => void call<Reviews>('shop_reviews', { p_product: productId }).then((x) => { setR(x.data); setMissing(x.missing); });
  useEffect(loadR, [productId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (missing) return null;
  async function submit() {
    setMsg('');
    const res = await call('add_review', { p: { token: s.session?.token, product_id: productId, rating: stars, body } });
    if (res.error) { setMsg(res.error); return; }
    setWrite(false); setBody(''); s.toast(s.t('reviewThanks')); loadR();
  }
  const total = r?.count ?? 0;
  return (
    <section className="b-sec b-reviews" id="reviews">
      <div className="b-sec-head"><h2 className="b-h2">{s.t('reviews')}</h2>
        {s.session ? <button className="b-btn ghost small" onClick={() => setWrite(!write)}>✎ {s.t('writeReview')}</button> : <a className="b-link" href="#/account">{s.t('reviewLogin')}</a>}</div>
      {total >= 3 && <ReviewSummary productId={productId} />}
      {total > 0 && r ? (
        <div className="b-rev-sum">
          <div className="b-rev-avg"><b>{r.avg}</b><Stars value={r.avg ?? 0} size={18} /><small>{s.t('basedOn', { n: total })}</small></div>
          <div className="b-rev-bars">{[5, 4, 3, 2, 1].map((k) => { const n = r.stars?.[String(k)] ?? 0; return <p key={k}><span>{k}★</span><i><em style={{ width: `${(100 * n) / total}%` }} /></i><span>{n}</span></p>; })}</div>
        </div>
      ) : <p className="b-muted">{s.t('noReviews')}</p>}
      {write && (
        <div className="b-rev-form">
          <h4>{s.t('yourRating')}</h4>
          <p className="b-star-pick">{[1, 2, 3, 4, 5].map((k) => <button key={k} className={k <= stars ? 'on' : ''} aria-label={`${k}`} onClick={() => setStars(k)}>★</button>)}</p>
          <textarea rows={3} maxLength={1000} placeholder={s.t('yourReview')} value={body} onChange={(e) => setBody(e.target.value)} />
          {msg && <p className="b-bad small">{msg}</p>}
          <button className="b-btn" onClick={() => void submit()}>{s.t('submit')}</button>
        </div>
      )}
      <div className="b-rev-list">{(r?.list ?? []).map((x, i) => (
        <div key={i} className="b-rev"><Stars value={x.rating} /><p>{x.body}</p><small>{x.name} · {x.at ? new Date(x.at).toLocaleDateString('en-IN', { dateStyle: 'medium' }) : ''} · ✓ Verified buyer</small></div>))}</div>
    </section>
  );
}

function NotifySheet({ variantId, onClose }: { variantId: string; onClose: () => void }) {
  const s = useStore();
  const [mobile, setMobile] = useState(s.session?.mobile ?? '');
  const [done, setDone] = useState(false);
  const [err, setErr] = useState('');
  async function send() {
    const r = await call('notify_me', { p: { variant_id: variantId, mobile, name: s.session?.name ?? '' } });
    if (r.missing) { window.open(wa(s.site!.whatsapp, `Hello, please tell me when this item is back in stock: ${location.href}`), '_blank', 'noopener'); onClose(); return; }
    if (r.error) { setErr(r.error); return; }
    setDone(true);
  }
  return (
    <Sheet open onClose={onClose} title={s.t('notifyTitle')}>
      {done ? <p className="b-ok">✓ {s.t('notifyDone')}</p> : (<>
        <label className="b-field">{s.t('mobile')}<input inputMode="tel" maxLength={13} value={mobile} onChange={(e) => setMobile(e.target.value)} /></label>
        {err && <p className="b-bad small">{err}</p>}
        <button className="b-btn wide" onClick={() => void send()}>🔔 {s.t('notifyMe')}</button>
      </>)}
    </Sheet>
  );
}
