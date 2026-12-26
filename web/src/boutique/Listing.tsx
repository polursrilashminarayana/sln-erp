import { useEffect, useMemo, useRef, useState } from 'react';
import { offPct, type Card } from '../shop/cart';
import { matches } from './api';
import { useStore } from './store';
import { Grid, mixed, Sheet, Tabs } from './ui';
import { useAiSearch } from '../shopai/widgets';
import { cardsFor } from '../shopai/api';
import { aiT } from '../shopai/text';

// last "search by photo" result
let photoHit: { ids: string[]; seen: string } = { ids: [], seen: '' };
export const setPhotoHit = (ids: string[], seen: string) => { photoHit = { ids, seen }; };

type Sort = 'f' | 'new' | 'lo' | 'hi' | 'best' | 'disc';
const PRICES = [20000, 30000, 50000, 100000, 200000, 500000];

/** One group of tick-box filters; a long list starts with 8. */
function Ticks({ title, all, on, toggle }: { title: string; all: [string, string?, (string | null)?][]; on: string[]; toggle: (v: string) => void }) {
  const s = useStore();
  const [more, setMore] = useState(false);
  const show = more ? all : all.filter(([v], i) => i < 8 || on.includes(v));
  return (
    <details open><summary>{title}</summary>
      {show.map(([v, label, hex]) => <label key={v}><input type="checkbox" checked={on.includes(v)} onChange={() => toggle(v)} />{hex !== undefined && <i style={{ background: hex ?? '#ccc' }} />}{label ?? v}</label>)}
      {all.length > 8 && <button className="b-link" onClick={() => setMore(!more)}>{more ? s.t('less') : s.t('moreN', { n: all.length - show.length })}</button>}
    </details>
  );
}

export default function Listing({ mode, value }: { mode: string; value: string }) {
  const s = useStore();
  const [sort, setSort] = useState<Sort>(mode === 'best' ? 'best' : mode === 'new' ? 'new' : mode === 'sale' ? 'disc' : 'f');
  const [sub, setSub] = useState<string[]>([]);
  const [sizes, setSizes] = useState<string[]>([]);
  const [colours, setColours] = useState<string[]>([]);
  const [fabrics, setFabrics] = useState<string[]>([]);
  const [brands, setBrands] = useState<string[]>([]);
  const [off, setOff] = useState<number | null>(null);
  const [max, setMax] = useState<number | null>(null);
  const [stock, setStock] = useState(false);
  const [rated, setRated] = useState(false);
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(24);
  useEffect(() => { setSub([]); setSizes([]); setColours([]); setFabrics([]); setBrands([]); setOff(null); setMax(null); setLimit(24); setSort(mode === 'best' ? 'best' : mode === 'new' ? 'new' : mode === 'sale' ? 'disc' : 'f'); }, [mode, value]);

  // the next items load by themselves near the end of the list; after 96 the button stays, so the footer can be reached
  const more = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = more.current; if (!el || limit >= 96 || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) setLimit((n) => n + 24); }, { rootMargin: '0px 0px 500px 0px' });
    io.observe(el); return () => io.disconnect();
  });

  const x = (c: Card) => s.extra.get(c.product.id);
  const base = useMemo(() => s.cards.filter((c) => {
    if (mode === 'c') return c.product.group === value;
    if (mode === 'k') return c.product.category === value;
    if (mode === 'under') return c.price <= Number(value);
    if (mode === 's') return matches(c, value, x(c));
    if (mode === 'photo') return photoHit.ids.includes(c.product.id);
    if (mode === 'o') return (x(c)?.tags ?? []).some((t) => t.toLowerCase() === value.toLowerCase());
    if (mode === 'new') return x(c)?.is_new ?? false;
    if (mode === 'sale') return offPct(c.mrp, c.price) > 0;
    return true;
  }), [s.cards, s.extra, mode, value]); // eslint-disable-line react-hooks/exhaustive-deps
  const pool = base.length || !['o', 'new', 'sale'].includes(mode) ? base : s.cards;   // empty collection → show everything, with a note

  const subs = [...new Set(pool.map((c) => c.product.category))];
  const allSizes = [...new Set(pool.flatMap((c) => c.colour.sizes.map((z) => z.size)).filter(Boolean))];
  const allFabrics = [...new Set(pool.map((c) => (c.product.attrs?.fabric ?? '').trim()).filter(Boolean))].sort();
  const allBrands = [...new Set(pool.map((c) => c.product.brand ?? '').filter(Boolean))].sort();
  const allColours = [...new Map(pool.filter((c) => c.colour.name).map((c) => [c.colour.name, c.colour.hex])).entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const tog = (arr: string[], set: (v: string[]) => void, v: string) => set(arr.includes(v) ? arr.filter((a) => a !== v) : [...arr, v]);

  let list = pool.filter((c) => (!brands.length || brands.includes(c.product.brand ?? '')) && (off == null || offPct(c.mrp, c.price) >= off) && (!sub.length || sub.includes(c.product.category)) && (!fabrics.length || fabrics.includes((c.product.attrs?.fabric ?? '').trim())) && (!colours.length || colours.includes(c.colour.name))
    && (!sizes.length || c.colour.sizes.some((z) => sizes.includes(z.size) && (!stock || z.in_stock)))
    && (!stock || c.anyInStock) && (max == null || c.price <= max) && (!rated || (x(c)?.rating ?? 0) >= 4));
  const by: Record<Sort, ((a: Card, b: Card) => number) | null> = {
    f: null, new: (a, b) => Number(x(b)?.is_new ?? 0) - Number(x(a)?.is_new ?? 0), lo: (a, b) => a.price - b.price, hi: (a, b) => b.price - a.price,
    best: (a, b) => (x(b)?.sold ?? 0) - (x(a)?.sold ?? 0), disc: (a, b) => offPct(b.mrp, b.price) - offPct(a.mrp, a.price),
  };
  const ai = useAiSearch(mode === 's' ? value : '', list.length);
  const seenIds = new Set(list.map((c) => c.product.id));
  const aiCards = mode === 's' ? cardsFor(ai.res?.ids, s.cards).filter((c) => !seenIds.has(c.product.id)) : [];
  if (mode === 'photo' && sort === 'f') list = cardsFor(photoHit.ids, list);
    if (by[sort]) list = [...list].sort(by[sort]!);
  if (sort === 'f') list = (mode === 'photo' ? [...list] : mixed(list)).sort((a, b) => Number(b.anyInStock) - Number(a.anyInStock));
  const active = brands.length + (off != null ? 1 : 0) + fabrics.length + sub.length + sizes.length + colours.length + (max != null ? 1 : 0) + (stock ? 1 : 0) + (rated ? 1 : 0);
  const clear = () => { setSub([]); setSizes([]); setColours([]); setFabrics([]); setBrands([]); setOff(null); setMax(null); setStock(false); setRated(false); };
  const title = mode === 'photo' ? `📷 ${aiT(s.lang)('photo')}` : mode === 'c' || mode === 'k' || mode === 'o' ? value : mode === 'under' ? `${s.t('under')} ₹${(Number(value) / 100).toLocaleString('en-IN')}` : mode === 's' ? `“${value}”` : mode === 'new' ? s.t('newArrivals') : mode === 'sale' ? s.t('offers') : mode === 'best' ? s.t('bestsellers') : s.t('exploreAll');

  const prices = PRICES.filter((p) => pool.some((c) => c.price <= p) && pool.some((c) => c.price > p));   // only limits that change the list
  const offs = [10, 20, 30, 40, 50].filter((n) => pool.some((c) => offPct(c.mrp, c.price) >= n) && pool.some((c) => offPct(c.mrp, c.price) < n));
  const under = (p: number) => `${s.t('under')} ₹${(p / 100).toLocaleString('en-IN')}`;
  const chips: [string, () => void][] = [
    ...([[sub, setSub], [brands, setBrands], [sizes, setSizes], [colours, setColours], [fabrics, setFabrics]] as [string[], (v: string[]) => void][]).flatMap(([a, set]) => a.map((v): [string, () => void] => [v, () => tog(a, set, v)])),
    ...(max != null ? [[under(max), () => setMax(null)] as [string, () => void]] : []), ...(off != null ? [[s.t('offMin', { n: off }), () => setOff(null)] as [string, () => void]] : []),
    ...(stock ? [[s.t('inStockOnly'), () => setStock(false)] as [string, () => void]] : []), ...(rated ? [[s.t('rating4'), () => setRated(false)] as [string, () => void]] : [])];
  const filters = (
    <div className="f-filters">
      {subs.length > 1 && <Ticks title={s.t('categories')} all={subs.map((v) => [v])} on={sub} toggle={(v) => tog(sub, setSub, v)} />}
      {prices.length > 0 && <Ticks title={s.t('price')} all={prices.map((p) => [String(p), `${s.t('under')} ₹${(p / 100).toLocaleString('en-IN')}`])} on={max == null ? [] : [String(max)]} toggle={(v) => setMax(max === Number(v) ? null : Number(v))} />}
      {allSizes.length > 0 && <Ticks title={s.t('size')} all={allSizes.map((v) => [v])} on={sizes} toggle={(v) => tog(sizes, setSizes, v)} />}
      {allBrands.length > 1 && <Ticks title={s.t('brand')} all={allBrands.map((v) => [v])} on={brands} toggle={(v) => tog(brands, setBrands, v)} />}
      {offs.length > 0 && <Ticks title={s.t('discount')} all={offs.map((n) => [String(n), s.t('offMin', { n })])} on={off == null ? [] : [String(off)]} toggle={(v) => setOff(off === Number(v) ? null : Number(v))} />}
      {allColours.length > 1 && <Ticks title={s.t('colour')} all={allColours.map(([v, hex]) => [v, v, hex])} on={colours} toggle={(v) => tog(colours, setColours, v)} />}
      {allFabrics.length > 1 && <Ticks title={s.t('fabric')} all={allFabrics.map((v) => [v])} on={fabrics} toggle={(v) => tog(fabrics, setFabrics, v)} />}
      <Ticks title={s.t('availability')} all={[['stock', s.t('inStockOnly')], ['rated', s.t('rating4')]]} on={[stock ? 'stock' : '', rated ? 'rated' : '']} toggle={(v) => (v === 'stock' ? setStock(!stock) : setRated(!rated))} />
    </div>
  );
  const sorts: [Sort, string][] = [['f', s.t('sortNew')], ['best', s.t('sortBest')], ['lo', s.t('sortLow')], ['hi', s.t('sortHigh')], ['new', s.t('newest')], ['disc', s.t('sortDiscount')]];

  return (
    <section className="b-page b-list">
      {!base.length && ['o', 'new', 'sale'].includes(mode) && <p className="b-note">{s.t('comingSoon')}</p>}
      <div className="f-bar only-m">
        <label>⇅ <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label={s.t('sort')}>{sorts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <button onClick={() => setOpen(true)}>{s.t('filters')}{active ? ` (${active})` : ''}</button>
      </div>
      <div className="b-list-body">
        <aside className="only-d f-side"><h2>{s.t('filters')}{active > 0 && <button className="b-link" onClick={clear}>{s.t('clearAll')}</button>}</h2>{filters}</aside>
        <div className="f-results">
          <nav className="b-crumbs"><a href="#/">{s.t('home')}</a> › <span>{title}</span></nav>
          <h1>{title} <small>{list.length} {s.t('results')}</small></h1>
          <div className="f-sort only-d" role="group" aria-label={s.t('sort')}><b>{s.t('sort')}</b>{sorts.map(([k, l]) => <button key={k} aria-pressed={sort === k} onClick={() => setSort(k)}>{l}</button>)}</div>
          {subs.length > 1 && <Tabs label={s.t('categories')} on={sub.length === 1 ? sub[0] : sub.length ? '-' : ''} pick={(v) => setSub(v ? [v] : [])} all={[['', s.t('all')], ...subs.map((v): [string, string] => [v, v])]} />}
          {chips.length > 0 && <div className="x-on">{chips.map(([l, rm]) => <button key={l} onClick={rm} aria-label={`${s.t('remove')} ${l}`}>{l} ✕</button>)}{chips.length > 1 && <button onClick={clear}>{s.t('clearAll')}</button>}</div>}
          {mode === 'photo' && photoHit.seen && <p className="ai-understood">{aiT(s.lang)('photoSeen')}: {photoHit.seen}</p>}
          {list.length ? <Grid list={list.slice(0, limit)} /> : !aiCards.length && !ai.busy ? <p className="b-center">{mode === 'photo' ? aiT(s.lang)('photoNone') : s.t('noResults')}</p> : null}
          {aiCards.length > 0 && <div className="ai-strip"><h2>✨ {aiT(s.lang)('aiResults')}</h2>{ai.res?.understood && <p className="ai-understood">{aiT(s.lang)('youMeant')}: {ai.res.understood}</p>}<Grid list={aiCards} /></div>}
          {list.length > limit && <p className="b-center-row"><button ref={more} className="b-btn ghost" onClick={() => setLimit(limit + 24)}>{s.t('viewAll')} ({list.length - limit})</button></p>}
        </div>
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title={s.t('filters')}>
        {filters}
        <div className="b-sheet-foot"><button className="b-link" onClick={clear}>{s.t('clearAll')}</button><button className="b-btn" onClick={() => setOpen(false)}>{s.t('showResults', { n: list.length })}</button></div>
      </Sheet>
    </section>
  );
}
