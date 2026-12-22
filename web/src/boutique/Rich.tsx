// The rich showroom look on the home page: sliding banner, arched collections, the shop story and the WhatsApp request form.
// The pictures in public/rich are 3D illustrations; banners the owner sets in the ERP replace the sliding banner.
import { useEffect, useRef, useState } from 'react';
import { wa } from './api';
import { cardText } from './art';
import { useStore } from './store';
import './rich.css';

const pic = (n: string) => `${import.meta.env.BASE_URL}rich/${n}.webp`;
type Pair = readonly [string, string];
const useL = () => { const ta = useStore().lang === 'ta' ? 1 : 0; return (p: Pair) => p[ta]; };
const ITEMS: Pair[] = [['Wedding silk saree', 'கல்யாணப் பட்டு'], ['Festival saree', 'பண்டிகைப் புடவை'], ['Churidar or top', 'சுடிதார், டாப்ஸ்'], ['Leggings or pants', 'லெக்கிங்ஸ், பேன்ட்'], ['Blouse material', 'பிளவுஸ் துணி'],
  ['Readymade blouse', 'ரெடிமேட் பிளவுஸ்'], ['Men’s wear', 'ஆண்கள் உடை'], ['Kids’ wear', 'குழந்தைகள் உடை'], ['Something else', 'வேறு ஏதாவது']];
const COLS: [string, string, string][] = [['Any colour', 'எந்த நிறமும்', 'conic-gradient(#b3142c,#d9a02c,#146b45,#1c3f94,#5a2283,#b3142c)'], ['Red', 'சிவப்பு', '#b3142c'], ['Maroon', 'மெரூன்', '#5e0f26'], ['Pink', 'பிங்க்', '#d1357f'], ['Orange', 'ஆரஞ்சு', '#dd6a1f'], ['Gold', 'தங்க நிறம்', '#d9a02c'],
  ['Green', 'பச்சை', '#146b45'], ['Blue', 'நீலம்', '#1c3f94'], ['Purple', 'ஊதா', '#5a2283'], ['Black', 'கருப்பு', '#1b1418'], ['White', 'வெள்ளை', '#ffffff']];
const ask = (item: number) => { dispatchEvent(new CustomEvent('sln-ask', { detail: item })); document.getElementById('ask')?.scrollIntoView({ block: 'start' }); };
/** Category page of the first product that fits, or null when the shop has none online. */
const useFind = () => { const s = useStore(); return (re: RegExp) => { const c = s.cards.find((x) => re.test(cardText(x).toLowerCase())); return c ? `#/k/${encodeURIComponent(c.product.category)}` : null; }; };
const SAREE = /saree|sari\b|pattu/;

export function RichHero() {
  const L = useL(), find = useFind(), sarees = find(SAREE);
  const box = useRef<HTMLDivElement>(null), held = useRef(false);
  const [at, setAt] = useState(0);
  const askBtn = <button className="r-btn" onClick={() => ask(0)}>{L(['Ask on WhatsApp', 'WhatsApp‑ல் கேட்க'])}</button>;
  const slides = [
    { img: 'hero', phone: 'herom', pos: '50% 50%', a: ['Silks for your most', 'உங்கள் பொன்னான நாளுக்கு'], b: ['precious day.', 'பட்டுப் புடவைகள்'], p: ['Silks, sarees and readymades for the whole family, in Polur.', 'பட்டு, புடவை, குடும்பத்தில் அனைவருக்கும் ரெடிமேட் உடைகள். போளூரில்.'],
      btn: <><a className="r-btn" href="#/all">{L(['Shop online', 'ஆன்லைனில் வாங்க'])}</a><button className="r-btn line" onClick={() => ask(0)}>{L(['Ask on WhatsApp', 'WhatsApp‑ல் கேட்க'])}</button></> },
    { img: 'line', phone: 'line', pos: '80% 50%', a: ['From muhurtham', 'முகூர்த்தப் புடவை முதல்'], b: ['to reception.', 'வரவேற்பு வரை'], p: ['Tell us the colour and budget. We send saree photos to you on WhatsApp.', 'நிறமும் பட்ஜெட்டும் சொல்லுங்கள். புடவைப் படங்களை WhatsApp‑ல் அனுப்புகிறோம்.'],
      btn: sarees ? <a className="r-btn" href={sarees}>{L(['See sarees', 'புடவைகள் பார்க்க'])}</a> : askBtn },
    { img: 'silk', phone: 'silk', pos: '65% 50%', a: ['Every colour,', 'எல்லா நிறங்களும்'], b: ['sent to your home.', 'உங்கள் வீட்டுக்கே'], p: ['Choose online and receive it by courier.', 'ஆன்லைனில் தேர்வு செய்யுங்கள், கூரியரில் பெறுங்கள்.'],
      btn: <a className="r-btn" href="#/new">{L(['New arrivals', 'புதிய வரவுகள்'])}</a> },
  ] as { img: string; phone: string; pos: string; a: Pair; b: Pair; p: Pair; btn: JSX.Element }[];
  const n = slides.length, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const to = (i: number) => { const el = box.current; el?.scrollTo({ left: ((i + n) % n) * el.clientWidth, behavior: calm ? 'auto' : 'smooth' }); };
  useEffect(() => {
    if (calm) return;
    const id = setInterval(() => { const el = box.current; if (el && !held.current && !document.hidden && scrollY < innerHeight * 0.6) to(Math.round(el.scrollLeft / el.clientWidth) + 1); }, 6500);
    return () => clearInterval(id);
  }, []);
  const hold = () => { held.current = true; };
  return (
    <section className="r-hero r-wide" aria-label="Sri Lashmi Narayana Silks & Readymades">
      <div className="r-slides" ref={box} onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))} onPointerDown={hold} onWheel={hold} onFocus={hold}>
        {slides.map((x, i) => (
          <div key={x.img} className="r-slide">
            <picture><source media="(max-width: 760px)" srcSet={pic(x.phone)} /><img src={pic(x.img)} alt="" style={{ objectPosition: x.pos }} loading={i ? 'lazy' : 'eager'} /></picture>
            <div>{i ? <h2>{L(x.a)} <em>{L(x.b)}</em></h2> : <h1>{L(x.a)} <em>{L(x.b)}</em></h1>}<p>{L(x.p)}</p><div className="r-btns">{x.btn}</div></div>
          </div>))}
      </div>
      <Dust />
      <div className="r-dots">{slides.map((x, i) => <button key={x.img} className={i === at ? 'on' : ''} aria-label={`Slide ${i + 1}`} onClick={() => { hold(); to(i); }}><i /></button>)}</div>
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
  const L = useL(), find = useFind(), sarees = find(SAREE);
  const list: { img: string; name: Pair; href: string | null; item: number }[] = [
    { img: 'c0', name: ['Wedding silks', 'கல்யாணப் பட்டு'], href: sarees, item: 0 },
    { img: 'c1', name: ['Festival sarees', 'பண்டிகைப் புடவை'], href: sarees, item: 1 },
    { img: 'c2', name: ['Churidars and tops', 'சுடிதார், டாப்ஸ்'], href: find(/kurti|churidar|chudi/), item: 2 },
    { img: 'c3', name: ['Leggings and pants', 'லெக்கிங்ஸ், பேன்ட்'], href: find(/legging|palazzo|patiala|pant/), item: 3 },
    { img: 'c4', name: ['Blouse materials', 'பிளவுஸ் துணி'], href: find(/blouse|lining/), item: 4 },
  ];
  return (
    <section className="r-col r-wide">
      <svg width="0" height="0" className="r-clip" aria-hidden><clipPath id="r-arch" clipPathUnits="objectBoundingBox"><path d="M.02 1Q0 1 0 .98V.3C0 .17 .13 .17 .2 .13C.24 .07 .4 .08 .5 0C.6 .08 .76 .07 .8 .13C.87 .17 1 .17 1 .3V.98Q1 1 .98 1Z" /></clipPath></svg>
      <Jasmine at="a" /><Jasmine at="b" />
      <h2>{L(['Explore our collections', 'எங்கள் கலெக்‌ஷன்'])}</h2>
      <div className="r-arches">{list.map((x) => {
        const inner = <><span><img src={pic(x.img)} alt="" loading="lazy" /></span><b>{L(x.name)}</b><small>{x.href ? L(['Shop now', 'வாங்க']) : L(['Ask for photos', 'படங்கள் கேட்க'])}</small></>;
        return x.href ? <a key={x.img} href={x.href}>{inner}</a> : <button key={x.img} onClick={() => ask(x.item)}>{inner}</button>;
      })}</div>
    </section>
  );
}

export function RichAsk() {
  const s = useStore(), L = useL(), ta = s.lang === 'ta' ? 1 : 0;
  const [item, setItem] = useState(0), [col, setCol] = useState(0), [size, setSize] = useState(''), [bud, setBud] = useState(''), [town, setTown] = useState('');
  useEffect(() => { const on = (e: Event) => setItem((e as CustomEvent<number>).detail); addEventListener('sln-ask', on); return () => removeEventListener('sln-ask', on); }, []);
  const msg = [ta ? 'வணக்கம் SLN Silks,' : 'Vanakkam SLN Silks,', ta ? `${ITEMS[item][1]} வேண்டும்.` : `I am looking for: ${ITEMS[item][0]}`, `${L(['Colour', 'நிறம்'])}: ${COLS[col][ta]}`,
    size && `${L(['Size', 'அளவு'])}: ${size}`, bud && `${L(['Budget', 'பட்ஜெட்'])}: ${bud}`, town.trim() && `${L(['Town', 'ஊர்'])}: ${town.trim()}`, L(['Please send photos and prices.', 'படங்களும் விலையும் அனுப்பவும்.'])].filter(Boolean).join('\n');
  return (
    <section className="r-ask r-wide" id="ask"><div className="r-in">
      <div><h2>{L(['Can’t find it?', 'கிடைக்கவில்லையா?'])} <em>{L(['Ask us.', 'எங்களிடம் கேளுங்கள்'])}</em></h2>
        <p>{L(['We have much more in the shop than online. Choose what you want, and we reply on WhatsApp with photos and prices.', 'ஆன்லைனில் இருப்பதை விடக் கடையில் அதிகம் உள்ளது. வேண்டியதைத் தேர்வு செய்யுங்கள்; படங்களும் விலையும் WhatsApp‑ல் அனுப்புகிறோம்.'])}</p></div>
      <form onSubmit={(e) => e.preventDefault()}>
        <label>{L(['What are you looking for?', 'என்ன வேண்டும்?'])}<select value={item} onChange={(e) => setItem(Number(e.target.value))}>{ITEMS.map((x, i) => <option key={x[0]} value={i}>{L(x)}</option>)}</select></label>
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
  const s = useStore(), L = useL(), shop = s.site!.shop;
  return (
    <section className="r-shop r-wide"><img src={pic('shelf')} alt="" loading="lazy" /><div>
      <h2>{L(['Your family’s', 'போளூரின்'])} <em>{L(['silk shop in Polur.', 'குடும்பத் துணிக்கடை'])}</em></h2>
      <p>{L(['From wedding silks to everyday leggings, all under one roof. Come in, feel the fabric and take your time choosing.', 'கல்யாணப் பட்டு முதல் தினமும் அணியும் லெக்கிங்ஸ் வரை ஒரே இடத்தில். நேரில் வந்து, துணியைத் தொட்டுப் பார்த்து, நிதானமாகத் தேர்வு செய்யுங்கள்.'])}</p>
      <dl><div><dt>{L(['Address', 'முகவரி'])}</dt><dd>{shop?.address}{shop?.district ? `, ${shop.district}${/district/i.test(shop.district) ? '' : ' District'}` : ''}{shop?.pincode ? ` – ${shop.pincode}` : ''}</dd></div>
        {s.siteX.hours && <div><dt>{L(['Open', 'நேரம்'])}</dt><dd>{s.siteX.hours}</dd></div>}
        <div><dt>{L(['Parking', 'பார்க்கிங்'])}</dt><dd>{L(['Free, in front of the shop', 'இலவசம், கடைக்கு முன்பே'])}</dd></div></dl>
      <div className="r-btns"><a className="r-btn" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('Sri Lashmi Narayana Silks Polur')}`} target="_blank" rel="noreferrer">{s.t('directions')}</a>
        {shop?.phone && <a className="r-btn line" href={`tel:+91${shop.phone.replace(/\D/g, '').slice(-10)}`}>{s.t('call')}</a>}
        <a className="r-btn line" href={wa(s.site!.whatsapp, 'Hello, please add me to your new arrivals & offers list')} target="_blank" rel="noreferrer">{s.t('joinWaBtn')}</a></div>
      <small>{L(['Showroom and collection pictures are illustrations.', 'ஷோரூம், கலெக்‌ஷன் படங்கள் மாதிரிக் காட்சிகள்.'])}</small>
    </div></section>
  );
}
