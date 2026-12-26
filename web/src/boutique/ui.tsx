// Building blocks for the boutique website: product card, stars, carousel, sheets, quick view, icons.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { addLine, offPct, photosOf, type Card } from '../shop/cart';
import { cardHref, img, rs } from './api';
import { useStore } from './store';
import { cardText, Drawn } from './art';

export function Stars({ value, size = 14 }: { value: number; size?: number }) {
  const full = Math.round(value * 2) / 2;
  return (
    <span className="stars" style={{ fontSize: size }} aria-label={`${value} / 5`}>
      {[1, 2, 3, 4, 5].map((i) => <span key={i} className={i <= full ? 'on' : i - 0.5 === full ? 'half' : ''}>★</span>)}
    </span>
  );
}

export function ProductCard({ c }: { c: Card }) {
  const s = useStore();
  const x = s.extra.get(c.product.id);
  const off = offPct(c.mrp, c.price);
  const photos = photosOf(c.colour, c.product);
  const live = c.colour.sizes.filter((z) => z.in_stock);
  const left = live.reduce((a, z) => a + (x?.left?.[z.variant_id] ?? 99), 0);   // pieces left in all sizes of this card
  const best = (x?.sold ?? 0) >= 5;
  // "New" says nothing when nearly everything is new
  const isNew = !!x?.is_new && s.fewNew;
  const href = cardHref(c);
  const wished = s.wish.includes(c.key);
  return (
    <article className={`b-card ${c.anyInStock ? '' : 'oos'}`}>
      <div className="m-pic"><a href={href} className="b-img">
        {photos[0] ? <img src={img(photos[0])} alt={`${c.product.name} ${c.colour.name}`} loading="lazy" /> : <><Drawn text={cardText(c)} hex={c.colour.hex} /><span className="m-soon">{s.t('photoSoon')}</span></>}
        {photos[1] && <img src={img(photos[1])} alt="" loading="lazy" className="alt" />}
        <span className="b-badges">
          {isNew && <i className="new">{s.t('newTag')}</i>}
          {best && !isNew && <i className="best">{s.t('bestsellerTag')}</i>}
          {off > 0 && <i className="off">{off}% OFF</i>}
        </span>
        {!c.anyInStock ? <span className="b-oos">{s.t('outOfStock')}</span> : left <= 3 && <span className="b-left">{s.t('onlyLeft', { n: left })}</span>}
      </a>
        {c.anyInStock && <button className="m-plus" aria-label={`${s.t('addToCart')}: ${c.product.name} ${c.colour.name}`} onClick={() => s.setQuick(c)}><Icon name="plus" size={20} /></button>}</div>
      <button className={`b-heart ${wished ? 'on' : ''}`} aria-label={s.t('wishlist')} aria-pressed={wished}
        onClick={() => { s.toggleWish(c.key); if (!wished) s.toast(s.t('saved') + ' ♥'); }}>{wished ? '♥' : '♡'}</button>
      <button className={`x-cmp ${s.compare.includes(c.key) ? 'on' : ''}`} aria-label={`${s.t('compare')}: ${c.product.name} ${c.colour.name}`} title={s.t('compare')} aria-pressed={s.compare.includes(c.key)} onClick={() => s.toggleCompare(c.key)}><Icon name="compare" size={18} /></button>
      <a href={href} className="b-info">
        {c.product.brand && <span className="b-brand">{c.product.brand}</span>}
        <span className="b-name">{c.product.name}{c.colour.name ? ` · ${c.colour.name}` : ''}{c.design ? ` · ${s.t('design')} ${c.design}` : ''}</span>
        {live.some((z) => z.size) && <span className="m-sizes">{[...new Set(live.map((z) => z.size).filter(Boolean))].join(' · ')}</span>}
        {x?.rating ? <span className="b-rate"><Stars value={x.rating} size={12} /> <small>({x.reviews})</small></span> : null}
        <span className="b-price"><b>{rs(c.price)}</b>{c.mrp > c.price && <><s>{rs(c.mrp)}</s><em>{off}% {s.t('off')}</em></>}</span>
        {wished && s.wishPrice[c.key] > c.price && <span className="x-less">{s.t('lessNow', { x: rs(s.wishPrice[c.key] - c.price) })}</span>}
        {c.product.colours.length > 1 && <span className="b-swatch">{c.product.colours.slice(0, 5).map((k) => <i key={k.colour_id ?? '-'} style={{ background: k.hex ?? '#ccc' }} title={k.name} />)}
          {c.product.colours.length > 5 && <small>{s.t('moreColours', { n: c.product.colours.length - 5 })}</small>}</span>}
      </a>
      <button className="b-btn ghost m-add" disabled={!c.anyInStock} onClick={() => s.setQuick(c)}>{c.anyInStock ? s.t('addToCart') : s.t('outOfStock')}</button>
    </article>
  );
}

/** Different products first, then their other colours, so one product in 24 colours does not fill a whole row. */
export function mixed(list: Card[]): Card[] {
  const n = new Map<string, number>();
  return list.map((c, i) => { const k = n.get(c.product.id) ?? 0; n.set(c.product.id, k + 1); return { c, k, i }; }).sort((a, b) => a.k - b.k || a.i - b.i).map((x) => x.c);
}

/** Photo of a card, or the drawing until a photo is added. */
export const Pic = ({ c }: { c: Card }) => (c.photo ? <img src={img(c.photo)} alt="" loading="lazy" /> : <Drawn text={cardText(c)} hex={c.colour.hex} />);

/** A row of pill tabs. */
export function Tabs({ all, on, pick, label }: { all: [string, string][]; on: string; pick: (k: string) => void; label: string }) {
  return <div className="m-tabs" role="group" aria-label={label}>{all.map(([k, l]) => (
    <button key={k} aria-pressed={on === k} onClick={(e) => { pick(k); e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); }}>{l}</button>))}</div>;
}

export function Grid({ list }: { list: Card[] }) {
  return <div className="b-grid">{list.map((c) => <ProductCard key={c.key} c={c} />)}</div>;
}

export function Carousel({ title, link, children }: { title: string; link?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const s = useStore();
  const scroll = (d: number) => ref.current?.scrollBy({ left: d * ref.current.clientWidth * 0.8, behavior: 'smooth' });
  return (
    <section className="b-sec">
      <div className="b-sec-head">
        <h2 className="b-h2">{title}</h2>
        <span className="b-sec-tools">
          {link && <a href={link} className="b-link">{s.t('viewAll')} →</a>}
          <button className="b-arrow" aria-label="Previous" onClick={() => scroll(-1)}>‹</button>
          <button className="b-arrow" aria-label="Next" onClick={() => scroll(1)}>›</button>
        </span>
      </div>
      <div className="b-rail" ref={ref}>{children}</div>
    </section>
  );
}

export function Sheet({ open, onClose, title, children, side = 'bottom' }: { open: boolean; onClose: () => void; title?: string; children: ReactNode; side?: 'bottom' | 'left' | 'center' }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', k); document.body.style.overflow = 'hidden';
    return () => { removeEventListener('keydown', k); document.body.style.overflow = ''; };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="b-overlay" onClick={onClose}>
      <div className={`b-sheet ${side}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="b-sheet-head">{title && <h3>{title}</h3>}<button className="b-x" aria-label="Close" onClick={onClose}>✕</button></div>
        <div className="b-sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function QuickView() {
  const s = useStore();
  const c = s.quick;
  const [size, setSize] = useState('');
  useEffect(() => { setSize(c?.colour.sizes.length === 1 && c.colour.sizes[0].in_stock ? c.colour.sizes[0].variant_id : ''); }, [c]);
  if (!c) return null;
  const photos = photosOf(c.colour, c.product);
  const sz = c.colour.sizes.find((z) => z.variant_id === size);
  const add = () => {
    if (!sz) return;
    s.setCart((cart) => addLine(cart, { variant_id: sz.variant_id, product_id: c.product.id, colour_id: c.colour.colour_id, name: c.product.name, colour: c.colour.name,
      size: sz.size, price: sz.price, mrp: sz.mrp, photo: photos[0] ?? null, qty: 1, ...(c.design ? { design: c.design } : {}) }));
    s.toast(s.t('added')); s.setQuick(null);
  };
  return (
    <Sheet open onClose={() => s.setQuick(null)} side="center" title={s.t('quickView')}>
      <div className="b-qv-body">
        <div className="b-qv-img">{photos[0] ? <img src={img(photos[0])} alt="" /> : <Drawn text={cardText(c)} hex={c.colour.hex} />}</div>
        <div>
          {c.product.brand && <span className="b-brand">{c.product.brand}</span>}
          <h3 className="b-qv-name">{c.product.name}</h3>
          <p className="b-price big"><b>{rs(sz?.price ?? c.price)}</b>{(sz?.mrp ?? c.mrp) > (sz?.price ?? c.price) && <s>{rs(sz?.mrp ?? c.mrp)}</s>}</p>
          {c.design ? <p className="b-muted">{s.t('design')} {c.design}</p> : null}
          {c.colour.name && <p className="b-muted">{s.t('colour')}: {c.colour.name}</p>}
          <div className="b-sizes">{c.colour.sizes.map((z) => <button key={z.variant_id} disabled={!z.in_stock} className={z.variant_id === size ? 'on' : ''} onClick={() => setSize(z.variant_id)}>{z.size || '—'}</button>)}</div>
          <button className="b-btn wide" disabled={!sz} onClick={add}>{sz ? s.t('addToCart') : s.t('chooseSize')}</button>
          <a className="b-link" href={cardHref(c)} onClick={() => s.setQuick(null)}>{s.t('viewDetails')} →</a>
        </div>
      </div>
    </Sheet>
  );
}

/** Fade-in when a section scrolls into view. */
export function Reveal({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    if (!('IntersectionObserver' in window)) { setOn(true); return; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setOn(true); io.disconnect(); } }, { rootMargin: '0px 0px -40px 0px' });
    io.observe(el); return () => io.disconnect();
  }, []);
  return <div ref={ref} className={`reveal ${on ? 'in' : ''} ${className}`}>{children}</div>;
}

const PATHS: Record<string, string> = {
  search: 'M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Zm5.3-2.2L21 21',
  user: 'M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm-8 9c.6-4 4-6.5 8-6.5s7.4 2.5 8 6.5',
  heart: 'M12 20.5s-7.5-4.6-9.2-9.4C1.6 7.7 4 4.5 7.3 4.5c2 0 3.5 1.1 4.7 2.8 1.2-1.7 2.7-2.8 4.7-2.8 3.3 0 5.7 3.2 4.5 6.6-1.7 4.8-9.2 9.4-9.2 9.4Z',
  bag: 'M5 8h14l-1 12.5H6L5 8Zm3.5 0V6.5a3.5 3.5 0 0 1 7 0V8',
  home: 'M3.5 11 12 4l8.5 7M6 9.5V20h12V9.5',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  plus: 'M12 5v14M5 12h14',
  compare: 'M7 4 3.5 7.5 7 11M3.5 7.5H17M17 13l3.5 3.5L17 20M20.5 16.5H7',
  menu: 'M3.5 7h17M3.5 12h17M3.5 17h17',
};
export function Icon({ name, size = 22 }: { name: keyof typeof PATHS | string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={PATHS[name]} /></svg>;
}
