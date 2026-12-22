// The rich showroom look on the home page: sliding banner, arched collections, the shop story and the WhatsApp request form.
// Words, photos, order and on/off come from the ERP (Website › Home page look, see richCfg.ts); built-in pictures in public/rich are 3D illustrations.
import { useEffect, useRef, useState } from 'react';
import { img, wa } from './api';
import { placeFor, richOf, txt, type Txt } from './richCfg';
import { useStore } from './store';
import './rich.css';

const pic = (p: string, phone = false) => (p.startsWith('rich:') ? `${import.meta.env.BASE_URL}rich/${phone && p === 'rich:hero' ? 'herom' : p.slice(5)}.webp` : img(p));
/** Which part of a built-in picture stays in view on a narrow screen. */
const POS: Record<string, string> = { 'rich:line': '80% 50%', 'rich:family': '94% 50%', 'rich:silk': '65% 50%' };
type Pair = readonly [string, string];
const useL = () => { const ta = useStore().lang === 'ta' ? 1 : 0; return (p: Pair) => p[ta]; };
const OTHER: Txt = { en: 'Something else', ta: 'வேறு ஏதாவது' };
const useRich = () => { const s = useStore(); return { cfg: richOf(s.siteX.rich), T: (v?: Txt) => txt(v, s.lang), places: s.cards.map((c) => c.product) }; };
const COLS: [string, string, string][] = [['Any colour', 'எந்த நிறமும்', 'conic-gradient(#b3142c,#d9a02c,#146b45,#1c3f94,#5a2283,#b3142c)'], ['Red', 'சிவப்பு', '#b3142c'], ['Maroon', 'மெரூன்', '#5e0f26'], ['Pink', 'பிங்க்', '#d1357f'], ['Orange', 'ஆரஞ்சு', '#dd6a1f'], ['Gold', 'தங்க நிறம்', '#d9a02c'],
  ['Green', 'பச்சை', '#146b45'], ['Blue', 'நீலம்', '#1c3f94'], ['Purple', 'ஊதா', '#5a2283'], ['Black', 'கருப்பு', '#1b1418'], ['White', 'வெள்ளை', '#ffffff']];
const ask = (id?: string) => { if (id) dispatchEvent(new CustomEvent('sln-ask', { detail: id })); document.getElementById('ask')?.scrollIntoView({ block: 'start' }); };

export function RichHero() {
  const s = useStore(), L = useL(), { cfg, T } = useRich();
  const box = useRef<HTMLDivElement>(null), held = useRef(false);
  const [at, setAt] = useState(0);
  const slides = cfg.banner.slides.filter((x) => x.on);
  const askBtn = (label: string, line = false) => (cfg.ask.on
    ? <button className={`r-btn${line ? ' line' : ''}`} onClick={() => ask()}>{label}</button>
    : <a className={`r-btn${line ? ' line' : ''}`} href={wa(s.site!.whatsapp, 'Hello, please send photos')} target="_blank" rel="noreferrer">{label}</a>);
  const n = slides.length, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const to = (i: number) => { const el = box.current; el?.scrollTo({ left: ((i + n) % n) * el.clientWidth, behavior: calm ? 'auto' : 'smooth' }); };
  useEffect(() => {
    if (calm || n < 2) return;
    const id = setInterval(() => { const el = box.current; if (el && !held.current && !document.hidden && scrollY < innerHeight * 0.6) to(Math.round(el.scrollLeft / el.clientWidth) + 1); }, 6500);
    return () => clearInterval(id);
  }, [n]);
  const hold = () => { held.current = true; };
  if (!n) return null;
  return (
    <section className="r-hero r-wide" aria-label="Sri Lashmi Narayana Silks & Readymades">
      <div className="r-slides" ref={box} onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))} onPointerDown={hold} onWheel={hold} onFocus={hold}>
        {slides.map((x, i) => (
          <div key={x.id} className="r-slide">
            <picture><source media="(max-width: 760px)" srcSet={pic(x.photo, true)} /><img src={pic(x.photo)} alt="" style={{ objectPosition: POS[x.photo] ?? '50% 50%' }} loading={i ? 'lazy' : 'eager'} /></picture>
            <div>{i ? <h2>{T(x.a)} <em>{T(x.b)}</em></h2> : <h1>{T(x.a)} <em>{T(x.b)}</em></h1>}<p>{T(x.text)}</p>
              <div className="r-btns">{T(x.button) && (x.link === 'ask' ? askBtn(T(x.button)) : <a className="r-btn" href={x.link || '#/all'}>{T(x.button)}</a>)}{x.ask && askBtn(L(['Ask on WhatsApp', 'WhatsApp‑ல் கேட்க']), true)}</div></div>
          </div>))}
      </div>
      <Dust />
      {n > 1 && <div className="r-dots">{slides.map((x, i) => <button key={x.id} className={i === at ? 'on' : ''} aria-label={`Slide ${i + 1}`} onClick={() => { hold(); to(i); }}><i /></button>)}</div>}
    </section>
  );
}

/** Slow gold sparkles over the banner; none for people who switched motion off. */
function Dust() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current, x = c?.getContext('2d');
    if (!c || !x || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const P = Array.from({ length: 38 }, () => ({ x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 1.6, s: 0.0005 + Math.random() * 0.0011, p: Math.random() * 6 }));
    let id = 0, on = false;
    const fit = () => { c.width = c.clientWidth; c.height = c.clientHeight; };
    const draw = (t: number) => {
      x.clearRect(0, 0, c.width, c.height); x.fillStyle = '#f6dc9c';
      for (const p of P) { p.y -= p.s; if (p.y < 0) p.y = 1; x.globalAlpha = 0.25 + 0.45 * Math.abs(Math.sin(t / 1400 + p.p)); x.beginPath(); x.arc(p.x * c.width, p.y * c.height, p.r, 0, 7); x.fill(); }
      if (on) id = requestAnimationFrame(draw);
    };
    const io = new IntersectionObserver((e) => { on = e[e.length - 1].isIntersecting; cancelAnimationFrame(id); if (on) id = requestAnimationFrame(draw); });
    fit(); addEventListener('resize', fit); io.observe(c);
    return () => { on = false; cancelAnimationFrame(id); io.disconnect(); removeEventListener('resize', fit); };
  }, []);
  return <canvas ref={ref} className="r-dust" aria-hidden />;
}

const LEAVES = [[60, 27, 35], [95, 23, -40], [125, 19, 35], [160, 15, -35], [196, 12, 0], [28, 62, 55], [25, 98, 130], [21, 130, 55], [16, 168, 125], [12, 204, 90], [52, 48, 5], [62, 58, 85], [90, 80, 10], [96, 90, 85], [118, 112, 48]];
const FLOWERS = [[30, 30, 1.25], [84, 74, 0.75], [112, 22, 0.7], [22, 114, 0.7]];
const Jasmine = ({ at }: { at: string }) => (
  <svg className={`r-fl ${at}`} viewBox="0 0 230 230" aria-hidden>
    <path d="M0 26C60 30 110 20 200 12M26 0C32 60 22 120 12 206M10 10C50 50 80 66 118 112" fill="none" stroke="currentColor" strokeWidth="2" />
    {LEAVES.map(([x, y, r]) => <path key={`${x}-${y}`} transform={`translate(${x} ${y})rotate(${r})`} d="M0 0C8-9 22-9 32 0C22 9 8 9 0 0Z" fill="currentColor" opacity=".55" />)}
    {FLOWERS.map(([x, y, k]) => <g key={`${x}f${y}`} transform={`translate(${x} ${y})scale(${k})`}>{[0, 72, 144, 216, 288].map((a) => <path key={a} transform={`rotate(${a})`} d="M0 0C-9-8-8-20 0-25C8-20 9-8 0 0Z" fill="#fff" stroke="currentColor" strokeWidth="1.6" />)}<circle r="4.5" fill="currentColor" /></g>)}
  </svg>);

export function RichCollections() {
  const s = useStore(), L = useL(), { cfg, T, places } = useRich();
  const list = cfg.collections.items.filter((x) => x.on);
  if (!cfg.collections.on || !list.length) return null;
  return (
    <section className="r-col r-wide">
      <svg width="0" height="0" className="r-clip" aria-hidden><clipPath id="r-arch" clipPathUnits="objectBoundingBox"><path d="M.02 1Q0 1 0 .98V.3C0 .17 .13 .17 .2 .13C.24 .07 .4 .08 .5 0C.6 .08 .76 .07 .8 .13C.87 .17 1 .17 1 .3V.98Q1 1 .98 1Z" /></clipPath></svg>
      <Jasmine at="a" /><Jasmine at="b" />
      <h2>{T(cfg.collections.title)}</h2>
      <div className="r-arches">{list.map((x) => {
        const href = placeFor(x, places);
        const inner = <><span><img src={pic(x.photo)} alt="" loading="lazy" /></span><b>{T(x.name)}</b><small>{href ? L(['Shop now', 'வாங்க']) : L(['Ask for photos', 'படங்கள் கேட்க'])}</small></>;
        return href ? <a key={x.id} href={href}>{inner}</a> : cfg.ask.on ? <button key={x.id} onClick={() => ask(x.id)}>{inner}</button>
          : <a key={x.id} href={wa(s.site!.whatsapp, `Hello, please send photos: ${x.name.en}`)} target="_blank" rel="noreferrer">{inner}</a>;
      })}</div>
    </section>
  );
}

export function RichAsk() {
  const s = useStore(), L = useL(), { cfg, T } = useRich(), ta = s.lang === 'ta' ? 1 : 0;
  const items = [...cfg.collections.items.filter((x) => x.on).map((x) => ({ id: x.id, name: x.name })), { id: 'other', name: OTHER }];
  const [pick, setPick] = useState(''), [col, setCol] = useState(0), [size, setSize] = useState(''), [bud, setBud] = useState(''), [town, setTown] = useState('');
  useEffect(() => { const on = (e: Event) => setPick((e as CustomEvent<string>).detail); addEventListener('sln-ask', on); return () => removeEventListener('sln-ask', on); }, []);
  if (!cfg.ask.on) return null;
  const item = items.find((x) => x.id === pick) ?? items[0];
  const msg = [ta ? 'வணக்கம் SLN Silks,' : 'Vanakkam SLN Silks,', ta ? `${T(item.name)} வேண்டும்.` : `I am looking for: ${T(item.name)}`, `${L(['Colour', 'நிறம்'])}: ${COLS[col][ta]}`,
    size && `${L(['Size', 'அளவு'])}: ${size}`, bud && `${L(['Budget', 'பட்ஜெட்'])}: ${bud}`, town.trim() && `${L(['Town', 'ஊர்'])}: ${town.trim()}`, L(['Please send photos and prices.', 'படங்களும் விலையும் அனுப்பவும்.'])].filter(Boolean).join('\n');
  return (
    <section className="r-ask r-wide" id="ask"><div className="r-in">
      <div><h2>{T(cfg.ask.a)} <em>{T(cfg.ask.b)}</em></h2>
        <p>{T(cfg.ask.text)}</p></div>
      <form onSubmit={(e) => e.preventDefault()}>
        <label>{L(['What are you looking for?', 'என்ன வேண்டும்?'])}<select value={item.id} onChange={(e) => setPick(e.target.value)}>{items.map((x) => <option key={x.id} value={x.id}>{T(x.name)}</option>)}</select></label>
        <fieldset><legend>{L(['Colour', 'நிறம்'])}: {COLS[col][ta]}</legend><div className="r-cols">{COLS.map((c, i) => <label key={c[0]}><input type="radio" name="r-col" checked={i === col} onChange={() => setCol(i)} aria-label={c[ta]} /><i style={{ background: c[2] }} /></label>)}</div></fieldset>
        <label className="h">{L(['Size', 'அளவு'])}<select value={size} onChange={(e) => setSize(e.target.value)}><option value="">{L(['Not needed', 'தேவையில்லை'])}</option>{['M', 'L', 'XL', 'XXL', 'XXXL'].map((x) => <option key={x}>{x}</option>)}</select></label>
        <label className="h">{L(['Budget', 'பட்ஜெட்'])}<select value={bud} onChange={(e) => setBud(e.target.value)}><option value="">{L(['Any', 'எதுவானாலும்'])}</option>{['Under ₹500', '₹500 to ₹1,500', '₹1,500 to ₹5,000', 'Above ₹5,000'].map((x) => <option key={x}>{x}</option>)}</select></label>
        <label>{L(['Your town', 'உங்கள் ஊர்'])}<input value={town} maxLength={60} autoComplete="address-level2" onChange={(e) => setTown(e.target.value)} /></label>
        <p className="r-msg">{msg}</p>
        <a className="r-btn" href={wa(s.site!.whatsapp, msg)} target="_blank" rel="noreferrer">{L(['Send on WhatsApp', 'WhatsApp‑ல் அனுப்ப'])}</a>
      </form></div></section>
  );
}

export function RichShop() {
  const s = useStore(), L = useL(), { cfg, T } = useRich(), shop = s.site!.shop, st = cfg.story;
  if (!st.on) return null;
  return (
    <section className="r-shop r-wide"><img src={pic(st.photo)} alt="" loading="lazy" /><div>
      <h2>{T(st.a)} <em>{T(st.b)}</em></h2>
      <p>{T(st.text)}</p>
      <dl><div><dt>{L(['Address', 'முகவரி'])}</dt><dd>{shop?.address}{shop?.district ? `, ${shop.district}${/district/i.test(shop.district) ? '' : ' District'}` : ''}{shop?.pincode ? ` – ${shop.pincode}` : ''}</dd></div>
        {s.siteX.hours && <div><dt>{L(['Open', 'நேரம்'])}</dt><dd>{s.siteX.hours}</dd></div>}
        {T(st.parking) && <div><dt>{L(['Parking', 'பார்க்கிங்'])}</dt><dd>{T(st.parking)}</dd></div>}</dl>
      <div className="r-btns"><a className="r-btn" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('Sri Lashmi Narayana Silks Polur')}`} target="_blank" rel="noreferrer">{s.t('directions')}</a>
        {shop?.phone && <a className="r-btn line" href={`tel:+91${shop.phone.replace(/\D/g, '').slice(-10)}`}>{s.t('call')}</a>}
        <a className="r-btn line" href={wa(s.site!.whatsapp, 'Hello, please add me to your new arrivals & offers list')} target="_blank" rel="noreferrer">{s.t('joinWaBtn')}</a></div>
      {T(st.note) && <small>{T(st.note)}</small>}
    </div></section>
  );
}
