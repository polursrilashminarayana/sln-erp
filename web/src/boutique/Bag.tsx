import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { addLine, areaFor, deliveryFee, itemsCount, itemsTotal, lineId, orderMessage, setQty, type CartLine } from '../shop/cart';
import type { SKey } from '../shop/i18n';
import { call, go, img, load, LOGO, rs, save, wa, type Me } from './api';
import { bestAuto, freeGap, nextAuto, offerBadge } from './offers';
import { getServices, servicesNote } from './Textile';
import { useStore } from './store';
import { Carousel, ProductCard } from './ui';
import { AskShop, GetBy, keptOrders, savedArea, type Request } from './More';
import { checkCart, rememberAddress, type Address } from './extras';

interface Disc { discount: number; free: boolean; title: string | null; code: string | null; error: string | null }

/** Coupon typed by the customer (checked by the server) or the best automatic offer. */
function useDiscount(fee: number): Disc {
  const s = useStore();
  const items = itemsTotal(s.cart), qty = itemsCount(s.cart);
  const [q, setQ] = useState<Disc>({ discount: 0, free: false, title: null, code: null, error: null });
  const key = `${s.coupon}|${s.cart.map((l) => `${l.variant_id}x${l.qty}`).join(',')}|${fee}`;
  useEffect(() => {
    if (!s.coupon) {
      const b = bestAuto(s.offers, items, qty, fee);
      setQ(b ? { discount: b.discount, free: b.free, title: b.offer.title, code: null, error: null } : { discount: 0, free: false, title: null, code: null, error: null });
      return;
    }
    let live = true;
    void call<{ ok: boolean; error: string | null; title: string; discount: number; free_delivery: boolean; code: string }>('quote_coupon',
      { p: { code: s.coupon, items: s.cart.map((l) => ({ variant_id: l.variant_id, qty: l.qty })), fee, mobile: s.session?.mobile } }).then((r) => {
      if (!live) return;
      if (r.missing || !r.data) setQ({ discount: 0, free: false, title: null, code: s.coupon, error: r.missing ? 'Coupons are not switched on yet' : r.error });
      else setQ({ discount: r.data.discount, free: r.data.free_delivery, title: r.data.title, code: r.data.code, error: r.data.ok ? null : r.data.error });
    });
    return () => { live = false; };
  }, [key, s.offers]); // eslint-disable-line react-hooks/exhaustive-deps
  return q;
}

function Steps({ at }: { at: number }) {
  const s = useStore();
  return <ol className="b-steps">{[s.t('stepBag'), s.t('stepDetails'), s.t('stepPay')].map((x, i) => <li key={x} className={i <= at ? 'on' : ''}><span>{i + 1}</span>{x}</li>)}</ol>;
}

function CouponBox({ d }: { d: Disc }) {
  const s = useStore();
  const [code, setCode] = useState(s.coupon);
  const shown = s.offers.filter((o) => o.code);
  return (
    <div className="b-coupon">
      <h4>🏷 {s.t('offersTitle')}</h4>
      {s.coupon ? (
        <p className={d.error ? 'b-bad' : 'b-ok'}>{d.error ? `✕ ${d.error}` : `✓ ${s.t('couponApplied')}: ${d.code ?? s.coupon} · ${d.title ?? ''}`}
          <button className="b-link" onClick={() => { s.setCoupon(''); setCode(''); }}>{s.t('removeCoupon')}</button></p>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); if (code.trim()) s.setCoupon(code.trim().toUpperCase()); }}>
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} placeholder={s.t('couponCode')} maxLength={20} />
          <button className="b-btn small" disabled={!code}>{s.t('applyCoupon')}</button>
        </form>
      )}
      {!s.coupon && d.title && <p className="b-ok small">✓ {d.title} · {s.t('autoApplied')}</p>}
      {!s.coupon && shown.length > 0 && <div className="b-coupon-list">{shown.map((o) => (
        <button key={o.code} onClick={() => { setCode(o.code!); s.setCoupon(o.code!); }}><b>{offerBadge(o)}</b><span>{o.title}</span><code>{o.code}</code></button>))}</div>}
    </div>
  );
}

function Totals({ items, mrpTotal, fee, cod, d }: { items: number; mrpTotal: number; fee: number | null; cod: number; d: Disc }) {
  const s = useStore();
  const disc = d.error ? 0 : d.discount;
  const f = fee == null ? null : d.free && !d.error ? 0 : fee;
  const total = items - disc + (f ?? 0) + cod;
  const saved = mrpTotal - items + disc + (d.free && !d.error && fee ? fee : 0);
  return (
    <div className="b-totals">
      <h4>{s.t('priceDetails')}</h4>
      {mrpTotal > items ? <><p><span>{s.t('mrpTotal')}</span><b>{rs(mrpTotal)}</b></p><p className="green"><span>{s.t('mrpOff')}</span><b>− {rs(mrpTotal - items)}</b></p></>
        : <p><span>{s.t('items')}</span><b>{rs(items)}</b></p>}
      {disc > 0 && <p className="green"><span>{s.t('discount')}{d.title ? ` · ${d.title}` : ''}</span><b>− {rs(disc)}</b></p>}
      <p><span>{s.t('deliveryFee')}</span><b>{f == null ? '—' : f === 0 ? <span className="green">{s.t('free')}</span> : rs(f)}</b></p>
      {cod > 0 && <p><span>{s.t('codFee')}</span><b>{rs(cod)}</b></p>}
      <p className="grand"><span>{s.t('total')}</span><b>{rs(total)}</b></p>
      {saved > 0 && <p className="b-saved">🎉 {s.t('youSave')} {rs(saved)}</p>}
    </div>
  );
}

export function CartPage() {
  const s = useStore();
  const mine = savedArea(s.site!.delivery.areas);
  const area = mine ?? s.site!.delivery.areas[0];
  const items = itemsTotal(s.cart);
  const fee = area ? deliveryFee(items, area, false) : 0;
  const d = useDiscount(fee);
  if (!s.cart.length) return <><div className="b-empty"><p>👜</p><p>{s.t('emptyCart')}</p><a className="b-btn" href="#/">{s.t('continueShopping')}</a></div><Later /></>;
  const gap = freeGap(items, area);
  const next = !s.coupon ? nextAuto(s.offers, items, itemsCount(s.cart)) : null;
  const mrpTotal = s.cart.reduce((a, l) => a + Math.max(l.mrp, l.price) * l.qty, 0);
  const more = s.cards.filter((c) => c.anyInStock && !s.cart.some((l) => l.product_id === c.product.id)).slice(0, 10);
  return (
    <section className="b-page">
      <Steps at={0} />
      <h1 className="b-h1">{s.t('bag')} <small>{itemsCount(s.cart)} {s.t('items').toLowerCase()}</small></h1>
      {gap != null && (
        <div className="b-progress">
          <p>{gap > 0 ? s.t('freeDeliveryGap', { x: rs(gap) }) : `🎉 ${s.t('freeDeliveryYes')}`}</p>
          <i><em style={{ width: `${Math.min(100, (100 * items) / (area!.free_above ?? 1))}%` }} /></i>
        </div>
      )}
      {next && <p className="b-note">✨ {next.err === 'min_qty' ? `Add ${next.need} more piece${next.need > 1 ? 's' : ''}` : `Add ${rs(next.need)} more`} → {next.offer.title}</p>}
      {s.gone.length > 0 && <p className="b-note b-bad">{s.t('goneNote')}</p>}
      <div className="b-bag">
        <div className="f-lines">
          {s.cart.map((l) => <BagLine key={lineId(l)} l={l} />)}
        </div>
        <aside className="b-bag-side">
          <CouponBox d={d} />
          <Totals items={items} mrpTotal={mrpTotal} fee={fee} cod={0} d={d} />
          {mine && <p className="small"><GetBy days={mine.days} /></p>}
          {s.gone.length ? <button className="b-btn wide" disabled>{s.t('checkout')} →</button> : <a className="b-btn wide" href="#/checkout">{s.t('checkout')} →</a>}
          <a className="b-link center" href="#/">{s.t('continueShopping')}</a>
        </aside>
      </div>
      <Later />
      {more.length > 0 && <Carousel title={s.t('similar')}>{more.map((c) => <ProductCard key={c.key} c={c} />)}</Carousel>}
    </section>
  );
}

/** Items put aside; one tap brings them back to the bag. */
function Later() {
  const s = useStore();
  if (!s.later.length) return null;
  const off = checkCart(s.later, s.products ?? []).gone;
  return (
    <section className="x-later"><h2 className="b-h2">{s.t('savedLater')} ({s.later.length})</h2>
      {s.later.map((l) => { const id = lineId(l), out = off.includes(id); return (
        <div key={id} className={`b-line ${out ? 'gone' : ''}`}>
          <a href={`#/p/${l.product_id}/${l.colour_id ?? '-'}/${l.price}${l.design ? `/${l.design}` : ''}`}>{l.photo ? <img src={img(l.photo)} alt="" /> : <img src={LOGO} alt="" className="ph" />}</a>
          <div><b>{l.name}</b><span className="b-muted">{[l.colour, l.size, l.design && `${s.t('design')} ${l.design}`].filter(Boolean).join(' · ')}</span><span className="b-price"><b>{rs(l.price)}</b></span>
            {out && <span className="b-bad small">{s.t('outOfStock')}</span>}
            <div className="x-links">{!out && <button className="b-link" onClick={() => { s.setCart((x) => addLine(x, l)); s.setLater((x) => x.filter((y) => lineId(y) !== id)); s.toast(s.t('added')); }}>{s.t('moveToBag')}</button>}
              <button className="b-link" onClick={() => s.setLater((x) => x.filter((y) => lineId(y) !== id))}>{s.t('remove')}</button></div></div>
        </div>); })}
    </section>
  );
}

function BagLine({ l }: { l: CartLine }) {
  const s = useStore();
  const id = lineId(l), gone = s.gone.includes(id), was = s.changed[id];
  return (
    <div className={`b-line ${gone ? 'gone' : ''}`}>
      <a href={`#/p/${l.product_id}/${l.colour_id ?? '-'}/${l.price}${l.design ? `/${l.design}` : ''}`}>{l.photo ? <img src={img(l.photo)} alt="" /> : <img src={LOGO} alt="" className="ph" />}</a>
      <div>
        <b>{l.name}</b>
        <span className="b-muted">{[l.colour, l.size, l.design && `${s.t('design')} ${l.design}`].filter(Boolean).join(' · ')}</span>
        <span className="b-price"><b>{rs(l.price)}</b>{l.mrp > l.price && <s>{rs(l.mrp)}</s>}</span>
        {gone ? <span className="b-bad small">{s.t('outOfStock')}</span> : was ? <span className={`small ${was > l.price ? 'b-ok' : 'b-bad'}`}>{s.t(was > l.price ? 'priceDown' : 'priceUp', { a: rs(was), b: rs(l.price) })}</span> : null}
        <div className="b-qty small">
          <button onClick={() => s.setCart((x) => setQty(x, lineId(l), l.qty - 1))} aria-label="−">−</button><b>{l.qty}</b>
          <button onClick={() => s.setCart((x) => setQty(x, lineId(l), l.qty + 1))} aria-label="+">+</button>
        </div>
        <div className="x-links">
          <button className="b-link" onClick={() => { s.setLater((x) => [l, ...x.filter((y) => lineId(y) !== id)].slice(0, 30)); s.setCart((x) => setQty(x, id, 0)); s.toast(s.t('savedLater')); }}>{s.t('saveLater')}</button>
          <button className="b-link" onClick={() => s.setCart((x) => setQty(x, id, 0))}>{s.t('remove')}</button>
        </div>
      </div>
      <b className="b-line-total">{rs(l.price * l.qty)}</b>
    </div>
  );
}

export function Checkout() {
  const s = useStore();
  const site = s.site!;
  const [f, setF] = useState(() => load('shop.me', { name: '', mobile: '', address: '', city: '', pincode: '' }));
  const [book, setBook] = useState<Address[]>(() => load('shop.addresses', []));
  const abroadOn = !!site.delivery.abroad?.on && (site.delivery.abroad?.countries.length ?? 0) > 0;
  const [country, setCountry] = useState('');
  const intl = abroadOn && country !== '';
  const [how, setHow] = useState<'courier' | 'pickup'>('courier');
  const [payIn, setPay] = useState<'upi' | 'cod'>(site.payments.upi ? 'upi' : 'cod');
  const pay: 'upi' | 'cod' | 'bank' = intl ? 'bank' : payIn;
  const [note, setNote] = useState('');
  const [gift, setGift] = useState(false);
  const [giftMsg, setGiftMsg] = useState('');
  const inCart = new Set(s.cart.map((l) => l.name));
  const services = getServices().filter((x) => inCart.has(x.product));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {   // logged in: fill name, mobile and saved address
    if (!s.session) return;
    void call<Me>('shop_me', { p_token: s.session.token }).then((r) => {
      if (!r.data) return;
      setF((x) => ({ ...x, name: x.name || r.data!.name, mobile: x.mobile || r.data!.mobile, address: x.address || r.data!.address?.address || '',
        city: x.city || r.data!.address?.city || '', pincode: x.pincode || r.data!.address?.pincode || '' }));
    });
  }, [s.session?.token]); // eslint-disable-line react-hooks/exhaustive-deps

  const items = itemsTotal(s.cart);
  const ctry = intl ? site.delivery.abroad!.countries.find((x) => x.name === country) ?? null : null;
  const area = intl ? (ctry ? { code: 'WORLD', name: ctry.name, fee: ctry.fee ?? 0, free_above: null, days: ctry.days } : null)
    : how === 'courier' ? areaFor(f.pincode, site.delivery.areas) : null;
  const fee = !intl && how === 'pickup' ? 0 : area ? deliveryFee(items, area, false) : null;
  const d = useDiscount(fee ?? 0);
  if (!s.cart.length) return <div className="b-empty"><p>{s.t('emptyCart')}</p><a className="b-btn" href="#/">{s.t('continueShopping')}</a></div>;
  const cod = pay === 'cod' ? site.payments.cod_fee : 0;
  const codTooHigh = pay === 'cod' && items > site.payments.cod_max;
  const mrpTotal = s.cart.reduce((a, l) => a + Math.max(l.mrp, l.price) * l.qty, 0);
  const total = items - (d.error ? 0 : d.discount) + (d.free && !d.error ? 0 : fee ?? 0) + cod;

  async function place() {
    setBusy(true); setErr(''); save('shop.me', f);
    const base = { ...f, country: intl ? country : null, delivery: intl ? 'courier' : how, payment: pay, note: [services.length ? servicesNote() : '', gift ? `GIFT WRAP${giftMsg.trim() ? `: "${giftMsg.trim()}"` : ''}` : '', note.trim()].filter(Boolean).join(' | ').slice(0, 500), items: s.cart.map((l) => ({ variant_id: l.variant_id, qty: l.qty, design: l.design })) };
    let r = await call<{ order_no: string; track_key: string; total: number; discount?: number }>('place_order_v2', { p: { ...base, coupon: s.coupon || null, token: s.session?.token ?? null } });
    if (r.missing) r = await call('place_order', { p: base });   // database not updated yet: order without coupon
    setBusy(false);
    if (r.error || !r.data) { setErr(r.error ?? 'Error'); return; }
    if (how === 'courier' && !intl) save('shop.addresses', rememberAddress(book, { name: f.name, mobile: f.mobile, address: f.address, city: f.city, pincode: f.pincode }));
    save(`shop.order.${r.data.track_key}`, { ...r.data, payment: pay, name: f.name, lines: s.cart });
    s.setCart(() => []); s.setCoupon(''); save('shop.services', []);
    go(`#/done/${r.data.track_key}`);
  }
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v });
  return (
    <section className="b-page">
      <Steps at={1} />
      <h1 className="b-h1">{s.t('checkout')}</h1>
      {!s.session && <a className="b-note link" href="#/account">👤 {s.t('loginNudge')} →</a>}
      <div className="b-bag">
        <div className="b-form">
          {book.length > 0 && !intl && <><h3>{s.t('savedAddresses')}</h3><div className="x-addr">{book.map((a, i) => (
            <div key={`${a.name}${a.address}${a.pincode}`}><button type="button" className={a.address === f.address && a.pincode === f.pincode && a.name === f.name ? 'on' : ''} onClick={() => { setF({ ...a }); setHow('courier'); }}><b>{a.name}</b>{a.address}, {a.city} {a.pincode}</button>
              <button type="button" className="b-x" aria-label={`${s.t('remove')} ${a.name}, ${a.address}`} onClick={() => { const n = book.filter((_, j) => j !== i); setBook(n); save('shop.addresses', n); }}>✕</button></div>))}</div></>}
          <h3>{s.t('yourDetails')}</h3>
          <label className="b-field">{s.t('name')}<input value={f.name} autoComplete="name" onChange={(e) => set('name', e.target.value)} /></label>
          {abroadOn && <label className="b-field">{s.t('country')}<select value={country} onChange={(e) => { setCountry(e.target.value); if (e.target.value) setHow('courier'); }}>
            <option value="">{s.t('india')}</option>{site.delivery.abroad!.countries.map((x) => <option key={x.name}>{x.name}</option>)}</select></label>}
          <label className="b-field">{intl ? s.t('mobileIntl') : s.t('mobile')}<input value={f.mobile} inputMode="tel" autoComplete="tel" maxLength={18} onChange={(e) => set('mobile', e.target.value)} /></label>
          {intl && <p className="b-muted small">{s.t('abroadNote')}</p>}
          <h3>{s.t('howGet')}</h3>
          <div className="b-radios">
            <label className={how === 'courier' ? 'on' : ''}><input type="radio" checked={how === 'courier'} onChange={() => setHow('courier')} /> 🚚 {s.t('courier')}</label>
            {site.delivery.pickup && !intl && <label className={how === 'pickup' ? 'on' : ''}><input type="radio" checked={how === 'pickup'} onChange={() => setHow('pickup')} /> 🏬 {s.t('pickup')}</label>}
          </div>
          {how === 'courier' && (<>
            <label className="b-field">{s.t('address')}<textarea rows={2} value={f.address} autoComplete="street-address" onChange={(e) => set('address', e.target.value)} /></label>
            <div className="b-two">
              <label className="b-field">{s.t('city')}<input value={f.city} autoComplete="address-level2" onChange={(e) => set('city', e.target.value)} /></label>
              {intl ? <label className="b-field">{s.t('postal')}<input value={f.pincode} maxLength={12} onChange={(e) => set('pincode', e.target.value.toUpperCase().replace(/[^A-Z0-9 -]/g, ''))} /></label>
                : <label className="b-field">{s.t('pincode')}<input value={f.pincode} inputMode="numeric" maxLength={6} autoComplete="postal-code" onChange={(e) => set('pincode', e.target.value.replace(/\D/g, ''))} /></label>}
            </div>
            {!intl && f.pincode.length === 6 && !area && <p className="b-bad small">{s.t('notDeliver')}</p>}
            {intl && ctry?.fee == null && <p className="b-muted small">{s.t('feeLater')}</p>}
            {area?.days && <p className="b-muted small">🕒 {intl ? <>{s.t('deliveryDays')} {area.days}</> : <GetBy days={area.days} />}</p>}
          </>)}
          <h3>{s.t('payment')}</h3>
          <div className="b-radios">
            {intl && <label className="on"><input type="radio" checked readOnly /> 🏦 {s.t('bank')}</label>}
            {!intl && site.payments.upi && <label className={pay === 'upi' ? 'on' : ''}><input type="radio" checked={pay === 'upi'} onChange={() => setPay('upi')} /> 📱 {s.t('upi')}</label>}
            {!intl && site.payments.cod && <label className={pay === 'cod' ? 'on' : ''}><input type="radio" checked={pay === 'cod'} onChange={() => setPay('cod')} /> 💵 {s.t('cod')}{site.payments.cod_fee > 0 ? ` (+${rs(site.payments.cod_fee)})` : ''}</label>}
          </div>
          {codTooHigh && <p className="b-bad small">COD ≤ {rs(site.payments.cod_max)}</p>}
          {services.length > 0 && <div className="b-svc-list"><h4>🪡 {s.t('services')}</h4>{services.map((x) => <p key={x.service + x.product} className="small">{x.label} · {x.product} — {x.price ? rs(x.price) : s.t('free')}{x.measures ? ` · ${x.measures}` : ''}</p>)}<p className="b-muted small">{s.t('servicesNote')}</p></div>}
          <label className="b-check"><input type="checkbox" checked={gift} onChange={(e) => setGift(e.target.checked)} /> 🎁 {s.t('giftWrap')}</label>
          {gift && <label className="b-field">{s.t('giftMsg')}<input value={giftMsg} maxLength={120} onChange={(e) => setGiftMsg(e.target.value)} /></label>}
          <label className="b-field">{s.t('note')}<input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>
        </div>
        <aside className="b-bag-side">
          {s.cart.map((l) => <p key={lineId(l)} className="b-mini"><span>{l.name} {[l.colour, l.size, l.design && `${s.t('design')} ${l.design}`].filter(Boolean).join(' / ')} × {l.qty}</span><b>{rs(l.price * l.qty)}</b></p>)}
          <CouponBox d={d} />
          <Totals items={items} mrpTotal={mrpTotal} fee={fee} cod={cod} d={d} />
          {s.gone.length > 0 && <p className="b-bad small">{s.t('goneNote')} <a className="b-link" href="#/cart">{s.t('bag')} →</a></p>}
          {err && <p className="b-bad">{err}</p>}
          <button className="b-btn wide" disabled={busy || s.gone.length > 0 || codTooHigh || (how === 'courier' && !area) || (!!s.coupon && !!d.error)} onClick={() => void place()}>
            {busy ? s.t('placing') : `🔒 ${s.t('placeOrderSecure')} · ${rs(total)}`}</button>
          <p className="b-muted small center"><a href="#/page/terms">{s.t('terms')}</a> · <a href="#/page/returns">{s.t('returns')}</a> · <a href="#/page/privacy">{s.t('privacy')}</a></p>
        </aside>
      </div>
    </section>
  );
}

export function Done({ keyId }: { keyId: string }) {
  const s = useStore();
  const o = load<{ order_no: string; total: number; payment: string; name: string; lines: CartLine[]; discount?: number } | null>(`shop.order.${keyId}`, null);
  const [qr, setQr] = useState('');
  const site = s.site!;
  const trackUrl = `${location.origin}${location.pathname}#/track/${keyId}`;
  const upi = o && site.upi_id ? `upi://pay?pa=${site.upi_id}&pn=${encodeURIComponent(site.upi_name || 'Sri Lashmi Narayana')}&am=${(o.total / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent(o.order_no)}` : '';
  useEffect(() => { if (upi && o?.payment === 'upi') void QRCode.toDataURL(upi, { margin: 1, width: 240 }).then(setQr); }, [upi]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!o) return <Track keyId={keyId} />;
  return (
    <section className="b-page b-done">
      <div className="b-confetti" aria-hidden>{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 8) * 0.12}s` }} />)}</div>
      <Steps at={2} />
      <div className="b-card-box center">
        <p className="b-done-tick">✓</p>
        <h1 className="b-h1">{s.t('thanks')}</h1>
        <p>{s.t('orderNo')}: <b>{o.order_no}</b> · {s.t('total')}: <b>{rs(o.total)}</b>{o.discount ? <> · <span className="green">{s.t('youSave')} {rs(o.discount)}</span></> : null}</p>
        {o.payment === 'upi' && (
          <div className="b-upi">
            <h3>{s.t('payNow')}</h3>
            {qr ? <img src={qr} alt="UPI QR" width={220} height={220} /> : !site.upi_id ? <p className="b-muted">UPI ID: ask on WhatsApp</p> : null}
            <p className="b-muted small">{s.t('scanQr')}</p>
            {upi && <a className="b-btn ghost" href={upi}>{s.t('openUpi')}</a>}
          </div>
        )}
        {o.payment === 'cod' && <p>💵 {s.t('codPay')}</p>}
        {o.payment === 'bank' && <div className="b-upi"><h3>{s.t('bank')}</h3><p className="b-muted small">{s.t('bankPay')}</p><p style={{ whiteSpace: 'pre-line' }}><b>{site.payments.bank_note || 'Ask on WhatsApp'}</b></p></div>}
        <p className="b-muted">{s.t('sendWhatsappHelp')}</p>
        <a className="b-btn wa" target="_blank" rel="noreferrer" href={wa(site.whatsapp, orderMessage({ order_no: o.order_no, total: o.total, payment: o.payment, track: trackUrl }, o.lines, o.name))}>💬 {s.t('sendWhatsapp')}</a>
        <p><a className="b-link" href={`#/track/${keyId}`}>{s.t('track')} →</a></p>
      </div>
    </section>
  );
}

interface TrackData { order_no: string; status: string; payment: string; payment_status: string; total: number; items_total: number; delivery_fee: number; cod_fee: number; discount?: number; coupon_code?: string | null;
  delivery: string; courier: string | null; tracking_no: string | null; created_at: string; name: string; timeline: { at: string; status: string }[];
  items: { description: string; qty: number; price: number }[]; bill_no: string | null; request?: Request | null }
const STEPS = ['new', 'confirmed', 'packed', 'shipped', 'delivered'];

export function Track({ keyId }: { keyId: string }) {
  const s = useStore();
  const [d, setD] = useState<TrackData | null | undefined>(undefined);
  useEffect(() => { void call<TrackData>('track_order', { p_key: keyId }).then((r) => setD(r.data ?? null)); }, [keyId]);
  if (d === undefined) return <p className="b-center">{s.t('loading')}</p>;
  if (!d) return <p className="b-center">{s.t('notFound')}</p>;
  const at = STEPS.indexOf(d.status);
  const mine = keptOrders().find((o) => o.key === keyId)?.lines ?? [];
  const again = () => {
    const now = checkCart(mine, s.products ?? []);
    const ok = now.cart.filter((l) => !now.gone.includes(lineId(l)));
    if (!ok.length) { s.toast(s.t('outOfStock')); return; }
    s.setCart((c) => ok.reduce(addLine, c)); go('#/cart');
  };
  const ask = (t: string) => wa(s.site!.whatsapp, `Hello, ${t} my order ${d.order_no}`);
  return (
    <section className="b-page">
      <div className="b-card-box">
        <h1 className="b-h1">{s.t('track')} · {d.order_no}</h1>
        {d.status === 'cancelled' ? <p className="b-bad"><b>{s.t('status_cancelled')}</b></p>
          : <ol className="b-track">{STEPS.map((x, i) => <li key={x} className={i <= at ? 'on' : ''}><span>{i < at ? '✓' : i + 1}</span>{s.t(`status_${x}` as SKey)}</li>)}</ol>}
        {d.courier && <p>{s.t('courierName')}: <b>{d.courier}</b>{d.tracking_no && <> · {s.t('trackingNo')}: <b>{d.tracking_no}</b> <button className="b-link" onClick={() => { void navigator.clipboard?.writeText(d.tracking_no!); s.toast(`${s.t('copied')}: ${d.tracking_no}`); }}>{s.t('copyNo')}</button></>}</p>}
        {d.request && <p className={d.request.done ? 'b-ok' : 'b-note'}><b>{s.t(d.request.kind === 'cancel' ? 'askCancel' : 'askExchange')}:</b> {s.t(d.request.done ? 'reqDone' : 'reqOpen')}</p>}
        <p>{d.payment === 'cod' ? s.t('codPay') : d.payment_status === 'paid' ? `✓ ${s.t('paid')}` : s.t('paymentPending')}</p>
        {d.items.map((l, i) => <p key={i} className="b-mini"><span>{l.description} × {l.qty}</span><b>{rs(l.price * l.qty)}</b></p>)}
        {d.discount ? <p className="b-mini green"><span>{s.t('discount')}{d.coupon_code && d.coupon_code.length < 21 ? ` · ${d.coupon_code}` : ''}</span><b>− {rs(d.discount)}</b></p> : null}
        <p className="b-mini"><span>{s.t('deliveryFee')}</span><b>{d.delivery_fee ? rs(d.delivery_fee) : s.t('free')}</b></p>
        <p className="b-mini grand"><span>{s.t('total')}</span><b>{rs(d.total)}</b></p>
        <ul className="b-timeline">{d.timeline.map((e, i) => <li key={i}>{new Date(e.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} — {s.t(`status_${e.status}` as SKey) ?? e.status}</li>)}</ul>
        <div className="x-acts">
          <a className="b-btn wa" target="_blank" rel="noreferrer" href={wa(s.site!.whatsapp, `Hello, about my order ${d.order_no}`)}>💬 WhatsApp</a>
          {mine.length > 0 && <button className="b-btn ghost" onClick={again}>{s.t('buyAgain')}</button>}
          {(!d.request || d.request.done) && ['new', 'confirmed', 'packed'].includes(d.status) && <AskShop kind="cancel" trackKey={keyId} orderNo={d.order_no} onDone={(request) => setD({ ...d, request })} />}
          {(!d.request || d.request.done) && d.status === 'delivered' && <AskShop kind="exchange" trackKey={keyId} orderNo={d.order_no} onDone={(request) => setD({ ...d, request })} />}
          <button className="b-btn ghost" onClick={() => window.print()}>{s.t('printSlip')}</button>
          {d.bill_no && <a className="b-btn ghost" target="_blank" rel="noreferrer" href={ask(`please send the GST bill (${d.bill_no}) for`)}>{s.t('askBill')}</a>}
        </div>
      </div>
    </section>
  );
}
