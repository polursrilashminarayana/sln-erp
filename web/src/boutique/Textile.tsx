// Features from big textile websites: product details table, "ask about this" AI, AI size finder, AI review summary,
// saree finishing services, approximate prices abroad, video-call / store-visit booking, "picked for you".
import { useEffect, useMemo, useState } from 'react';
import type { Product } from '../shop/cart';
import { askAi, shopAi } from '../shopai/api';
import { aiOn } from '../shopai/api';
import { call, go, load, rs, save, wa, type Currency, type Service } from './api';
import { useStore } from './store';
import { Sheet } from './ui';

/** Product facts shown as a table (fabric, weave, length, blouse piece, work, care …). */
export const ATTR_KEYS = ['fabric', 'weave', 'work', 'length', 'blouse', 'fit', 'occasion', 'care', 'origin', 'silk_mark'] as const;
export function SpecTable({ attrs }: { attrs?: Record<string, string> }) {
  const s = useStore();
  const rows = ATTR_KEYS.map((k) => [k, attrs?.[k]] as const).filter(([, v]) => v && String(v).trim());
  if (!rows.length) return null;
  return (
    <table className="b-spec"><tbody>{rows.map(([k, v]) => (
      <tr key={k}><th>{s.t(`attr_${k}` as never)}</th><td>{k === 'silk_mark' ? `✓ ${v}` : v}</td></tr>))}</tbody></table>
  );
}

function useAi(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => { void aiOn().then(setOn); }, []);
  return on;
}

/** Quick questions about this product → opens the website assistant with the product in mind. */
export function AskChips({ p }: { p: Product }) {
  const s = useStore();
  const on = useAi();
  if (!on) return null;
  const saree = /saree|silk|pattu|சேலை/i.test(`${p.group} ${p.category} ${p.name}`);
  const qs = saree ? [s.t('qPure'), s.t('qBlouse'), s.t('qOccasion')] : [s.t('qFit'), s.t('qFabric'), s.t('qOccasion')];
  return (
    <div className="b-ask">
      <span>✨ {s.t('askAboutThis')}</span>
      {qs.map((q) => <button key={q} onClick={() => askAi(q, p.id)}>{q}</button>)}
    </div>
  );
}

/** AI size finder: height, weight, usual size, fit → one size from this product, with a reason. */
export function SizeFinder({ p, onPick }: { p: Product; onPick: (size: string) => void }) {
  const s = useStore();
  const on = useAi();
  const [open, setOpen] = useState(false);
  const [me, setMe] = useState(() => load<Record<string, string>>('shop.body', { height_cm: '', weight_kg: '', bust_in: '', usual: '', fit: 'regular' }));
  const [res, setRes] = useState<{ size?: string; reason?: string; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const sized = p.colours.some((c) => c.sizes.some((z) => z.size));
  if (!on || !sized) return null;
  async function find() {
    setBusy(true); setRes(null); save('shop.body', me);
    const r = await shopAi('size', { product_id: p.id, lang: s.lang, me });
    setBusy(false);
    setRes(r.error ? { error: r.error === 'busy' ? s.t('aiBusy') : s.t('aiError') } : { size: r.size, reason: r.reason });
  }
  const f = (k: string, label: string, hint: string) => (
    <label className="b-field">{label}<input inputMode="decimal" placeholder={hint} value={me[k] ?? ''} onChange={(e) => setMe({ ...me, [k]: e.target.value })} /></label>);
  return (<>
    <button className="b-link" onClick={() => setOpen(true)}>🧵 {s.t('findSize')}</button>
    <Sheet open={open} onClose={() => setOpen(false)} title={`${s.t('findSize')} · ${p.name}`}>
      <div className="b-size-form">
        {f('height_cm', s.t('heightCm'), '160')}{f('weight_kg', s.t('weightKg'), '58')}{f('bust_in', s.t('bustIn'), '34')}
        <label className="b-field">{s.t('usualSize')}<input placeholder="M / 38 / 7-8Y" value={me.usual ?? ''} onChange={(e) => setMe({ ...me, usual: e.target.value })} /></label>
        <div className="b-chips">{(['snug', 'regular', 'loose'] as const).map((k) => <button key={k} className={me.fit === k ? 'on' : ''} onClick={() => setMe({ ...me, fit: k })}>{s.t(`fit_${k}` as never)}</button>)}</div>
      </div>
      <button className="b-btn wide" disabled={busy} onClick={() => void find()}>{busy ? s.t('thinkingDots') : `✨ ${s.t('suggestSize')}`}</button>
      {res?.size && <div className="b-size-res"><b>{s.t('trySize')} {res.size}</b><p>{res.reason}</p>
        <button className="b-btn gold" onClick={() => { onPick(res.size!); setOpen(false); }}>{s.t('chooseThis')} {res.size}</button></div>}
      {res?.error && <p className="b-bad small">{res.error}</p>}
      <p className="b-muted small">{s.t('sizeNote')}</p>
    </Sheet>
  </>);
}

/** What buyers say — AI summary of reviews (needs 3+ written reviews; cached on the server). */
export function ReviewSummary({ productId }: { productId: string }) {
  const s = useStore();
  const [r, setR] = useState<{ summary?: string; liked?: string[]; watch?: string[] } | null>(null);
  useEffect(() => { setR(null); void aiOn().then((on) => on && shopAi('reviews', { product_id: productId, lang: s.lang }).then((x) => !x.error && x.summary && setR(x))); }, [productId, s.lang]);
  if (!r?.summary) return null;
  return (
    <div className="b-revsum">
      <h4>✨ {s.t('buyersSay')}</h4>
      <p>{r.summary}</p>
      <div className="b-revsum-pts">
        {(r.liked ?? []).map((x) => <span key={x} className="ok">✓ {x}</span>)}
        {(r.watch ?? []).map((x) => <span key={x} className="warn">! {x}</span>)}
      </div>
      <small className="b-muted">{s.t('aiSummaryNote')}</small>
    </div>
  );
}

/** Services for this product (fall & pico, blouse stitching …). Choices are kept per item and added to the order note. */
export interface ServicePick { service: string; label: string; price: number; product: string; measures?: string }
export const getServices = () => load<ServicePick[]>('shop.services', []);
export function servicesNote(): string {
  const list = getServices();
  if (!list.length) return '';
  return `SERVICES: ${list.map((x) => `${x.label} for ${x.product}${x.price ? ` (${rs(x.price)})` : ' (free)'}${x.measures ? ` — measurements: ${x.measures}` : ''}`).join('; ')}`;
}
export function ServicesBox({ p, services }: { p: Product; services: Service[] }) {
  const s = useStore();
  const mine = services.filter((x) => !x.groups.length || x.groups.some((g) => [p.group, p.category].includes(g)));
  const [picks, setPicks] = useState<ServicePick[]>(getServices);
  const [measure, setMeasure] = useState<Service | null>(null);
  const [m, setM] = useState(() => load<Record<string, string>>('shop.blouse', { bust: '', waist: '', length: '', sleeve: '', neck: '' }));
  useEffect(() => save('shop.services', picks), [picks]);
  if (!mine.length) return null;
  const has = (sv: Service) => picks.some((x) => x.service === sv.id && x.product === p.name);
  const toggle = (sv: Service, measures?: string) => setPicks((ps) => has(sv) && measures == null ? ps.filter((x) => !(x.service === sv.id && x.product === p.name))
    : [...ps.filter((x) => !(x.service === sv.id && x.product === p.name)), { service: sv.id, label: sv.label, price: sv.price, product: p.name, measures }]);
  return (
    <div className="b-services">
      <h4>🪡 {s.t('services')}</h4>
      {mine.map((sv) => (
        <label key={sv.id} className="b-service">
          <input type="checkbox" checked={has(sv)} onChange={() => (sv.measure && !has(sv) ? setMeasure(sv) : toggle(sv))} />
          <span>{sv.label}</span><b>{sv.price ? `+ ${rs(sv.price)}` : s.t('free')}</b>
          {sv.measure && has(sv) && <button className="b-link" onClick={(e) => { e.preventDefault(); setMeasure(sv); }}>{s.t('editMeasure')}</button>}
        </label>))}
      <p className="b-muted small">{s.t('servicesNote')}</p>
      <Sheet open={!!measure} onClose={() => setMeasure(null)} title={`${measure?.label ?? ''} · ${s.t('measurements')}`}>
        <div className="b-size-form">{(['bust', 'waist', 'length', 'sleeve', 'neck'] as const).map((k) => (
          <label key={k} className="b-field">{s.t(`m_${k}` as never)}<input inputMode="decimal" placeholder={s.t('inches')} value={m[k] ?? ''} onChange={(e) => setM({ ...m, [k]: e.target.value })} /></label>))}</div>
        <button className="b-btn wide" onClick={() => {
          save('shop.blouse', m);
          toggle(measure!, Object.entries(m).filter(([, v]) => v).map(([k, v]) => `${k} ${v}"`).join(', ') || 'send later on WhatsApp');
          setMeasure(null);
        }}>{s.t('save')}</button>
        <p className="b-muted small">{s.t('measureHelp')}</p>
      </Sheet>
    </div>
  );
}

/** Approximate price in the customer's currency (orders are charged in rupees). */
export function useCurrency(): [Currency | null, (code: string) => void, Currency[]] {
  const s = useStore();
  const list = s.siteX.currencies ?? [];
  const [code, setCode] = useState(() => load<string>('shop.cur', ''));
  return [list.find((c) => c.code === code) ?? null, (c: string) => { setCode(c); save('shop.cur', c); }, list];
}
export function Approx({ paise }: { paise: number }) {
  const [cur] = useCurrency();
  if (!cur) return null;
  const v = (paise / 100) * cur.rate;
  return <span className="b-approx">≈ {cur.symbol}{v.toLocaleString('en', { maximumFractionDigits: v < 100 ? 2 : 0 })}</span>;
}
export function CurrencyPicker() {
  const s = useStore();
  const [cur, setCur, list] = useCurrency();
  if (!list.length) return null;
  return (
    <select className="b-cur" value={cur?.code ?? ''} onChange={(e) => setCur(e.target.value)} aria-label={s.t('currency')}>
      <option value="">₹ INR</option>{list.map((c) => <option key={c.code} value={c.code}>{c.symbol} {c.code}</option>)}
    </select>
  );
}

/** Book a video call to see sarees live, or a time to visit the shop. */
export function BookPage({ productId }: { productId?: string }) {
  const s = useStore();
  const b = s.siteX.booking ?? { on: true, video: true, visit: true, slots: ['10:00 – 11:00', '11:00 – 12:00', '12:00 – 1:00', '4:00 – 5:00', '5:00 – 6:00', '6:00 – 7:00'] };
  const p = productId ? s.products?.find((x) => x.id === productId) : undefined;
  const [kind, setKind] = useState<'video' | 'visit'>(b.video ? 'video' : 'visit');
  const days = useMemo(() => {
    const out: Date[] = []; const d = new Date();
    for (let i = 0; out.length < 10 && i < 30; i++) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i); if (!(b.days_off ?? []).includes(x.getDay())) out.push(x); }
    return out;
  }, [b.days_off]);
  const [day, setDay] = useState(0);
  const [slot, setSlot] = useState('');
  const [name, setName] = useState(s.session?.name ?? '');
  const [mobile, setMobile] = useState(s.session?.mobile ?? '');
  const [what, setWhat] = useState(p ? `${p.name}` : '');
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  async function book() {
    setErr('');
    const r = await call('book_appointment', { p: { kind, name, mobile, day: iso(days[day]), slot, looking_for: what, product_id: p?.id ?? null, lang: s.lang } });
    if (r.missing) { window.open(wa(s.site!.whatsapp, `Hello, I want a ${kind === 'video' ? 'video call' : 'store visit'} on ${days[day].toDateString()} ${slot}. ${what}`), '_blank', 'noopener'); return; }
    if (r.error) { setErr(r.error); return; }
    setDone(true);
  }
  if (b.on === false) return <p className="b-center">{s.t('notFound')}</p>;
  return (
    <div className="b-page b-book">
      <div className="b-book-head">
        <small>{s.t('bookKicker')}</small>
        <h1 className="b-h1">{kind === 'video' ? s.t('bookVideoTitle') : s.t('bookVisitTitle')}</h1>
        <p className="b-muted">{kind === 'video' ? s.t('bookVideoText') : s.t('bookVisitText')}</p>
      </div>
      {done ? (
        <div className="b-book-done">
          <p className="b-ok">✓ {s.t('bookDone', { day: days[day].toLocaleDateString(s.lang === 'ta' ? 'ta-IN' : 'en-IN', { weekday: 'long', day: 'numeric', month: 'long' }), slot })}</p>
          <a className="b-btn ghost" href={wa(s.site!.whatsapp, `Hello, I booked a ${kind === 'video' ? 'video call' : 'store visit'} for ${days[day].toDateString()} ${slot}. Name: ${name}`)} target="_blank" rel="noreferrer">💬 {s.t('askWhatsapp')}</a>
          <button className="b-btn" onClick={() => go('#/')}>{s.t('continueShopping')}</button>
        </div>
      ) : (
        <div className="b-book-form">
          {b.video && b.visit && <div className="b-seg">
            <button className={kind === 'video' ? 'on' : ''} onClick={() => setKind('video')}>📹 {s.t('videoCall')}</button>
            <button className={kind === 'visit' ? 'on' : ''} onClick={() => setKind('visit')}>🏬 {s.t('storeVisit')}</button></div>}
          <h4>{s.t('chooseDay')}</h4>
          <div className="b-days">{days.map((d, i) => (
            <button key={i} className={i === day ? 'on' : ''} onClick={() => setDay(i)}>
              <small>{d.toLocaleDateString(s.lang === 'ta' ? 'ta-IN' : 'en-IN', { weekday: 'short' })}</small><b>{d.getDate()}</b><small>{d.toLocaleDateString('en-IN', { month: 'short' })}</small></button>))}</div>
          <h4>{s.t('chooseTime')}</h4>
          <div className="b-chips">{b.slots.map((x) => <button key={x} className={slot === x ? 'on' : ''} onClick={() => setSlot(x)}>{x}</button>)}</div>
          <label className="b-field">{s.t('name')}<input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></label>
          <label className="b-field">{s.t('mobile')}<input inputMode="tel" maxLength={13} value={mobile} onChange={(e) => setMobile(e.target.value)} /></label>
          <label className="b-field">{s.t('lookingFor')}<textarea rows={2} maxLength={400} placeholder={s.t('lookingForHint')} value={what} onChange={(e) => setWhat(e.target.value)} /></label>
          {b.note && <p className="b-muted small">{b.note}</p>}
          {err && <p className="b-bad small">{err}</p>}
          <button className="b-btn gold wide" disabled={!slot || !name.trim() || mobile.replace(/\D/g, '').length < 10} onClick={() => void book()}>{kind === 'video' ? `📹 ${s.t('bookVideo')}` : `🏬 ${s.t('bookVisit')}`}</button>
          <p className="b-muted small">{s.t('bookPrivacy')}</p>
        </div>
      )}
    </div>
  );
}

/** Home band: shop on a video call. */
export function VideoBand() {
  const s = useStore();
  const b = s.siteX.booking;
  if (b && (b.on === false || !b.video)) return null;
  return (
    <section className="b-videoband">
      <div><small>{s.t('bookKicker')}</small><h2>{s.t('bookVideoTitle')}</h2><p>{s.t('bookVideoText')}</p></div>
      <a className="b-btn gold" href="#/book">📹 {s.t('bookVideo')}</a>
    </section>
  );
}

export { forYou } from './forYou';
