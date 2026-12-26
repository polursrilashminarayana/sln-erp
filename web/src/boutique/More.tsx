// Marketplace extras: compare, help centre, orders made on this phone, delivery date, service promises.
import { useEffect, useState } from 'react';
import { areaFor, offPct, type CartLine } from '../shop/cart';
import { call, cardHref, img, load, LOGO, rs, wa } from './api';
import { compareAttrs, dayText, deliveryDates } from './extras';
import type { Key } from './i18n';
import { useStore } from './store';
import { addLine, type Product } from '../shop/cart';
import { Pic, Sheet, Stars } from './ui';

/** "Get it by Wed 30 Dec – Fri 1 Jan" for a delivery area. */
export function GetBy({ days }: { days?: string }) {
  const s = useStore();
  const d = deliveryDates(days);
  if (!d) return null;
  const [a, b] = d.map((x) => dayText(x, s.ui));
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

/** Every colour and size of a product with its own + and −, added to the bag together. */
export function ManyColours({ p }: { p: Product }) {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const [n, setN] = useState<Record<string, number>>({});
  const rows = p.colours.map((c) => ({ c, sizes: c.sizes.filter((z) => z.in_stock) })).filter((r) => r.sizes.length);
  // items sold by numbered design are chosen on their own page, so the right design is packed
  if (rows.length < 2 || p.colours.some((c) => c.item_photos?.length)) return null;
  const all = rows.flatMap((r) => r.sizes.map((z) => ({ ...r, z })));
  const pieces = all.reduce((a, r) => a + (n[r.z.variant_id] ?? 0), 0), money = all.reduce((a, r) => a + (n[r.z.variant_id] ?? 0) * r.z.price, 0);
  const manyPrices = new Set(all.map((r) => r.z.price)).size > 1;
  const max = (id: string) => Math.min(20, s.extra.get(p.id)?.left?.[id] ?? 20);
  const step = (id: string, d: number) => setN((o) => ({ ...o, [id]: Math.max(0, Math.min(max(id), (o[id] ?? 0) + d)) }));
  const add = () => {
    s.setCart((cart) => all.filter((r) => n[r.z.variant_id]).reduce((x, r) => addLine(x, { variant_id: r.z.variant_id, product_id: p.id, colour_id: r.c.colour_id, name: p.name, colour: r.c.name,
      size: r.z.size, price: r.z.price, mrp: r.z.mrp, photo: r.c.photos[0] ?? p.photos[0] ?? null, qty: n[r.z.variant_id] }), cart));
    s.toast(`✓ ${s.t('added')}`); setN({}); setOpen(false);
  };
  return (<>
    <button className="b-btn ghost x-many" onClick={() => setOpen(true)}>{s.t('manyTitle')}</button>
    <Sheet open={open} onClose={() => setOpen(false)} title={`${p.name} · ${s.t('manyTitle')}`}>
      <p className="b-muted small">{s.t('manyHelp')}</p>
      <div className="x-rows">{rows.map(({ c, sizes }) => (
        <div key={c.colour_id ?? '-'}><span className="nm">{c.photos[0] ? <img src={img(c.photos[0])} alt="" loading="lazy" /> : <i style={{ background: c.hex ?? '#ccc' }} />}{c.name}</span>
          <span className="zs">{sizes.map((z) => { const q = n[z.variant_id] ?? 0, l = `${c.name} ${z.size}`; return (
            <span key={z.variant_id} className={q ? 'on' : ''}><b>{z.size || '—'}{manyPrices && <small>{rs(z.price)}</small>}</b>
              <button aria-label={`− ${l}`} disabled={!q} onClick={() => step(z.variant_id, -1)}>−</button><em>{q}</em><button aria-label={`+ ${l}`} disabled={q >= max(z.variant_id)} onClick={() => step(z.variant_id, 1)}>+</button></span>); })}</span></div>))}</div>
      <div className="b-sheet-foot"><button className="b-btn wide" disabled={!pieces} onClick={add}>{pieces ? s.t('manyAdd', { n: pieces, x: rs(money) }) : s.t('manyPick')}</button></div>
    </Sheet>
  </>);
}

export interface Request { kind: 'cancel' | 'exchange'; reason: string; at: string; done?: boolean }
/** Cancel / exchange: goes to the shop's Online orders screen; WhatsApp when the database does not have it yet. */
export function AskShop({ kind, trackKey, orderNo, onDone }: { kind: 'cancel' | 'exchange'; trackKey: string; orderNo: string; onDone: (r: Request) => void }) {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [chat, setChat] = useState(false);
  const title = s.t(kind === 'cancel' ? 'askCancel' : 'askExchange');
  const link = wa(s.site!.whatsapp, `Hello, I want to ${kind === 'cancel' ? 'cancel' : 'exchange an item from'} my order ${orderNo}. ${why}`);
  async function send() {
    setBusy(true); setErr('');
    const r = await call<Request>('order_request', { p: { key: trackKey, kind, reason: why } });
    setBusy(false);
    if (r.missing) { setChat(true); return; }
    if (r.error || !r.data) { setErr(r.error ?? 'Error'); return; }
    setOpen(false); onDone(r.data);
  }
  return (<>
    <button className="b-btn ghost" onClick={() => setOpen(true)}>{title}</button>
    <Sheet open={open} onClose={() => setOpen(false)} title={`${title} · ${orderNo}`}>
      <label className="b-field">{s.t(kind === 'cancel' ? 'reqWhy' : 'reqWhyExchange')}<textarea rows={3} maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} /></label>
      {err && <p className="b-bad small">{err}</p>}
      {chat ? <a className="b-btn wa wide" href={link} target="_blank" rel="noreferrer">💬 {s.t('reqSend')} · WhatsApp</a>
        : <button className="b-btn wide" disabled={busy || !why.trim()} onClick={() => void send()}>{s.t('reqSend')}</button>}
    </Sheet>
  </>);
}

export function ToTop({ hidden }: { hidden: boolean }) {
  const s = useStore();
  const [on, setOn] = useState(false);
  useEffect(() => { const f = () => setOn(scrollY > 1600); addEventListener('scroll', f, { passive: true }); return () => removeEventListener('scroll', f); }, []);
  return on && !hidden ? <button className="x-top" onClick={() => scrollTo({ top: 0, behavior: 'smooth' })} aria-label={s.t('toTop')}>↑ <span>{s.t('toTop')}</span></button> : null;
}

/** Delivery area of the pincode this customer saved. */
export function savedArea(areas: Parameters<typeof areaFor>[1]) {
  try { return areaFor(localStorage.getItem('shop.pin') ?? '', areas); } catch { return null; }
}
