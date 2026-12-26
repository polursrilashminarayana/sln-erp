// Marketplace extras: compare, help centre, orders made on this phone, delivery date, service promises.
import { useEffect, useState } from 'react';
import { areaFor, offPct, type CartLine } from '../shop/cart';
import { cardHref, img, load, LOGO, rs, wa } from './api';
import { compareAttrs, dayText, deliveryDates } from './extras';
import type { Key } from './i18n';
import { useStore } from './store';
import { Pic, Stars } from './ui';

/** "Get it by Wed 30 Dec – Fri 1 Jan" for a delivery area. */
export function GetBy({ days }: { days?: string }) {
  const s = useStore();
  const d = deliveryDates(days);
  if (!d) return null;
  const [a, b] = d.map((x) => dayText(x, s.lang));
  return <span className="x-by">{s.t('getBy')} <b>{a === b ? a : `${a} – ${b}`}</b></span>;
}

/** Four short promises under the price, each opening the rule behind it. */
export function Promises() {
  const s = useStore();
  const site = s.site!;
  const list: [string, string, string][] = [['↺', s.t('pExchange'), '#/page/returns'], ...(site.payments.cod ? [['₹', s.t('codAvailable'), '#/help'] as [string, string, string]] : []),
    ['✓', s.t('pBill'), '#/page/terms'], ...(site.delivery.pickup ? [['⌂', s.t('pPickup'), '#/page/shipping'] as [string, string, string]] : [])];
  return <div className="x-promise">{list.map(([i, t, h]) => <a key={t} href={h}><i aria-hidden>{i}</i>{t}</a>)}</div>;
}

export function CompareBar({ hidden }: { hidden: boolean }) {
  const s = useStore();
  const list = s.compare.map((k) => s.cards.find((c) => c.key === k)).filter((c) => !!c);
  if (hidden || !list.length) return null;
  return (
    <div className="x-cbar" role="region" aria-label={s.t('compare')}>
      <div>{list.map((c) => <button key={c.key} aria-label={`${s.t('remove')} ${c.product.name} ${c.colour.name}`} onClick={() => s.toggleCompare(c.key)}><Pic c={c} /><i aria-hidden>✕</i></button>)}</div>
      {list.length < 2 ? <span>{s.t('compareMore')}</span> : <a className="b-btn small" href="#/compare">{s.t('compare')} ({list.length})</a>}
      <button className="b-link" onClick={s.clearCompare}>{s.t('clearAll')}</button>
    </div>
  );
}

export function ComparePage() {
  const s = useStore();
  const list = s.compare.map((k) => s.cards.find((c) => c.key === k)).filter((c) => !!c);
  if (!list.length) return <div className="b-empty"><p>{s.t('compareEmpty')}</p><a className="b-btn" href="#/all">{s.t('exploreAll')}</a></div>;
  const x = (id: string) => s.extra.get(id);
  const low = Math.min(...list.map((c) => c.price));
  const oneLow = list.filter((c) => c.price === low).length < list.length;
  const sizes = (c: (typeof list)[0]) => [...new Set(c.colour.sizes.filter((z) => z.in_stock).map((z) => z.size).filter(Boolean))].join(', ');
  const name = (k: string) => { const t = s.t(`attr_${k}` as Key); return t ?? k; };
  return (
    <section className="b-page x-compare"><h1 className="b-h1">{s.t('compare')} <small>{list.length}</small></h1>
      <div className="x-scroll"><table>
        <thead><tr><td />{list.map((c) => (
          <th key={c.key} scope="col"><button className="b-x" aria-label={`${s.t('remove')} ${c.product.name}`} onClick={() => s.toggleCompare(c.key)}>✕</button>
            <a href={cardHref(c)}><span className="ph"><Pic c={c} /></span>{c.product.name}</a></th>))}</tr></thead>
        <tbody>
          <tr><th scope="row">{s.t('price')}</th>{list.map((c) => <td key={c.key}><b className="big">{rs(c.price)}</b>{c.mrp > c.price && <> <s>{rs(c.mrp)}</s><br /><span className="green">{offPct(c.mrp, c.price)}% {s.t('off')}</span></>}{oneLow && c.price === low && <em>{s.t('lowest')}</em>}</td>)}</tr>
          <tr><th scope="row">{s.t('brand')}</th>{list.map((c) => <td key={c.key}>{c.product.brand ?? '—'}</td>)}</tr>
          <tr><th scope="row">{s.t('categories')}</th>{list.map((c) => <td key={c.key}>{c.product.category}</td>)}</tr>
          <tr><th scope="row">{s.t('colour')}</th>{list.map((c) => <td key={c.key}>{c.colour.name || '—'}{c.product.colours.length > 1 && <small>{s.t('nColours', { n: c.product.colours.length })}</small>}</td>)}</tr>
          <tr><th scope="row">{s.t('size')}</th>{list.map((c) => <td key={c.key}>{sizes(c) || (c.anyInStock ? '—' : s.t('outOfStock'))}</td>)}</tr>
          {compareAttrs(list).map((k) => <tr key={k}><th scope="row">{name(k)}</th>{list.map((c) => <td key={c.key}>{c.product.attrs?.[k]?.trim() || '—'}</td>)}</tr>)}
          {list.some((c) => x(c.product.id)?.rating) && <tr><th scope="row">{s.t('reviews')}</th>{list.map((c) => { const r = x(c.product.id); return <td key={c.key}>{r?.rating ? <><Stars value={r.rating} /> {r.rating}<small>{r.reviews} {s.t('reviews').toLowerCase()}</small></> : '—'}</td>; })}</tr>}
          <tr><td />{list.map((c) => <td key={c.key}><button className="b-btn small wide" disabled={!c.anyInStock} onClick={() => s.setQuick(c)}>{c.anyInStock ? s.t('addToCart') : s.t('outOfStock')}</button></td>)}</tr>
        </tbody></table></div>
    </section>
  );
}

interface Kept { key: string; order_no: string; total: number; lines: CartLine[] }
/** Orders placed from this phone, also without a login. */
export function keptOrders(): Kept[] {
  try {
    return Object.keys(localStorage).filter((k) => k.startsWith('shop.order.')).map((k) => ({ ...load<Kept | null>(k, null)!, key: k.slice(11) }))
      .filter((o) => o.order_no && Array.isArray(o.lines)).sort((a, b) => b.order_no.localeCompare(a.order_no, 'en', { numeric: true }));
  } catch { return []; }
}
export function KeptOrders() {
  const s = useStore();
  const list = keptOrders();
  if (!list.length) return null;
  return <div className="b-card-box"><h3>{s.t('ordersHere')}</h3>{list.map((o) => (
    <a key={o.key} className="x-order" href={`#/track/${o.key}`}>{o.lines[0]?.photo ? <img src={img(o.lines[0].photo)} alt="" loading="lazy" /> : <img src={LOGO} alt="" />}
      <span><b>{o.order_no}</b><small>{o.lines.map((l) => `${l.name} × ${l.qty}`).join(', ')}</small></span><b>{rs(o.total)}</b><span className="b-link">{s.t('track')} →</span></a>))}</div>;
}

export function HelpPage() {
  const s = useStore();
  const site = s.site!;
  const w = (t: string) => wa(site.whatsapp, t);
  const phone = (site.shop?.phone ?? '').split(/[,/]/)[0].replace(/\D/g, '');
  const areas = site.delivery.areas.map((a) => `${a.name}: ${a.fee ? rs(a.fee) : s.t('free')}${a.free_above != null ? ` (${s.t('hFreeAbove', { x: rs(a.free_above) })})` : ''}${a.days ? `, ${a.days}` : ''}`);
  const pays = [site.payments.upi && 'UPI', site.payments.cod && s.t('hCod', { x: rs(site.payments.cod_max) })].filter(Boolean).join(' · ');
  const faq: [string, string[], string?, string?][] = [
    [s.t('hqDeliver'), areas, '#/page/shipping', s.t('shipping')],
    [s.t('hqPay'), [pays], '#/page/terms', s.t('terms')],
    [s.t('hqExchange'), [s.t('haExchange')], '#/page/returns', s.t('returns')],
    [s.t('hqCancel'), [s.t('haCancel')], w('Hello, I want to cancel my order. Order number: '), 'WhatsApp'],
    [s.t('hqTrack'), [s.t('haTrack')], '#/account', s.t('myOrders')],
    [s.t('hqSize'), [s.t('haSize')], w('Hello, please help me choose a size.'), 'WhatsApp'],
    [s.t('hqBill'), [s.t('haBill')]],
  ];
  return (
    <section className="b-page x-help"><h1 className="b-h1">{s.t('help')}</h1>
      <div className="x-tiles">
        <a href="#/account"><b>{s.t('myOrders')}</b>{s.t('hTrackSub')}</a>
        <a href={w('Hello, I want to exchange an item. Order number: ')} target="_blank" rel="noreferrer"><b>{s.t('askExchange')}</b>{s.t('hExSub')}</a>
        <a href={w('Hello, I need help')} target="_blank" rel="noreferrer"><b>WhatsApp</b>{s.t('hWaSub')}</a>
        {phone && <a href={`tel:+91${phone.slice(-10)}`}><b>{s.t('hCall')}</b>{phone} · {s.siteX.hours}</a>}
      </div>
      <KeptOrders />
      <div className="b-card-box">{faq.map(([q, a, h, l]) => <details key={q} className="b-acc"><summary>{q}</summary>{a.map((t) => <p key={t}>{t}</p>)}{h && <p><a className="b-link" href={h} {...(h[0] === '#' ? {} : { target: '_blank', rel: 'noreferrer' })}>{l} →</a></p>}</details>)}</div>
    </section>
  );
}

export function ToTop({ hidden }: { hidden: boolean }) {
  const s = useStore();
  const [on, setOn] = useState(false);
  useEffect(() => { const f = () => setOn(scrollY > 1600); addEventListener('scroll', f, { passive: true }); return () => removeEventListener('scroll', f); }, []);
  return on && !hidden ? <button className="x-top" onClick={() => scrollTo({ top: 0, behavior: 'smooth' })}>↑ {s.t('toTop')}</button> : null;
}

/** Delivery area of the pincode this customer saved. */
export function savedArea(areas: Parameters<typeof areaFor>[1]) {
  try { return areaFor(localStorage.getItem('shop.pin') ?? '', areas); } catch { return null; }
}
