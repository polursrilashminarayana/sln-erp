import { useEffect, useMemo, useState } from 'react';
import { offPct, type Card } from '../shop/cart';
import { matches } from './api';
import { useStore } from './store';
import { Grid, Sheet } from './ui';
import { useAiSearch } from '../shopai/widgets';
import { cardsFor } from '../shopai/api';
import { aiT } from '../shopai/text';

// last "search by photo" result
let photoHit: { ids: string[]; seen: string } = { ids: [], seen: '' };
export const setPhotoHit = (ids: string[], seen: string) => { photoHit = { ids, seen }; };

type Sort = 'f' | 'new' | 'lo' | 'hi' | 'best' | 'disc';
const PRICES = [50000, 100000, 200000, 500000];

export default function Listing({ mode, value }: { mode: string; value: string }) {
  const s = useStore();
  const [sort, setSort] = useState<Sort>(mode === 'best' ? 'best' : mode === 'new' ? 'new' : mode === 'sale' ? 'disc' : 'f');
  const [sub, setSub] = useState<string[]>([]);
  const [sizes, setSizes] = useState<string[]>([]);
  const [colours, setColours] = useState<string[]>([]);
  const [fabrics, setFabrics] = useState<string[]>([]);
  const [max, setMax] = useState<number | null>(null);
  const [stock, setStock] = useState(false);
  const [rated, setRated] = useState(false);
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(24);
  useEffect(() => { setSub([]); setSizes([]); setColours([]); setMax(null); setLimit(24); setSort(mode === 'best' ? 'best' : mode === 'new' ? 'new' : mode === 'sale' ? 'disc' : 'f'); }, [mode, value]);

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
  const allColours = [...new Map(pool.filter((c) => c.colour.name).map((c) => [c.colour.name, c.colour.hex])).entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const tog = (arr: string[], set: (v: string[]) => void, v: string) => set(arr.includes(v) ? arr.filter((a) => a !== v) : [...arr, v]);

  let list = pool.filter((c) => (!sub.length || sub.includes(c.product.category)) && (!fabrics.length || fabrics.includes((c.product.attrs?.fabric ?? '').trim())) && (!colours.length || colours.includes(c.colour.name))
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
  if (sort === 'f') list = [...list].sort((a, b) => Number(b.anyInStock) - Number(a.anyInStock));
  const active = fabrics.length + sub.length + sizes.length + colours.length + (max != null ? 1 : 0) + (stock ? 1 : 0) + (rated ? 1 : 0);
  const clear = () => { setSub([]); setSizes([]); setColours([]); setMax(null); setStock(false); setRated(false); };
  const title = mode === 'photo' ? `📷 ${aiT(s.lang)('photo')}` : mode === 'c' || mode === 'k' || mode === 'o' ? value : mode === 'under' ? `${s.t('under')} ₹${(Number(value) / 100).toLocaleString('en-IN')}` : mode === 's' ? `“${value}”` : mode === 'new' ? s.t('newArrivals') : mode === 'sale' ? s.t('offers') : mode === 'best' ? s.t('bestsellers') : s.t('exploreAll');

  const filters = (
    <div className="b-filters">
      {subs.length > 1 && <div><h4>{s.t('categories')}</h4><p className="b-chips">{subs.map((v) => <button key={v} className={sub.includes(v) ? 'on' : ''} onClick={() => tog(sub, setSub, v)}>{v}</button>)}</p></div>}
      {allFabrics.length > 1 && <div><h4>{s.t('fabric')}</h4><p className="b-chips">{allFabrics.map((v) => <button key={v} className={fabrics.includes(v) ? 'on' : ''} onClick={() => tog(fabrics, setFabrics, v)}>{v}</button>)}</p></div>}
      {allSizes.length > 0 && <div><h4>{s.t('size')}</h4><p className="b-chips">{allSizes.map((v) => <button key={v} className={sizes.includes(v) ? 'on' : ''} onClick={() => tog(sizes, setSizes, v)}>{v}</button>)}</p></div>}
      {allColours.length > 1 && <div><h4>{s.t('colour')}</h4><p className="b-chips">{allColours.map(([v, hex]) => <button key={v} className={colours.includes(v) ? 'on' : ''} onClick={() => tog(colours, setColours, v)}><i style={{ background: hex ?? '#ccc' }} />{v}</button>)}</p></div>}
      <div><h4>{s.t('price')}</h4><p className="b-chips">{PRICES.map((p) => <button key={p} className={max === p ? 'on' : ''} onClick={() => setMax(max === p ? null : p)}>{s.t('under')} ₹{(p / 100).toLocaleString('en-IN')}</button>)}</p></div>
      <div><p className="b-chips"><button className={stock ? 'on' : ''} onClick={() => setStock(!stock)}>✓ {s.t('inStockOnly')}</button><button className={rated ? 'on' : ''} onClick={() => setRated(!rated)}>{s.t('rating4')}</button></p></div>
    </div>
  );

  return (
    <section className="b-page b-list">
      <nav className="b-crumbs"><a href="#/">{s.t('home')}</a> › <span>{title}</span></nav>
      <h1 className="b-h1">{title} <small>{list.length} {s.t('results')}</small></h1>
      {!base.length && ['o', 'new', 'sale'].includes(mode) && <p className="b-note">{s.t('comingSoon')}</p>}
      <div className="b-list-bar">
        <button className="b-btn ghost small only-m" onClick={() => setOpen(true)}>⚙ {s.t('filters')}{active ? ` (${active})` : ''}</button>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label={s.t('sort')}>
          <option value="f">{s.t('sortNew')}</option><option value="new">{s.t('newest')}</option><option value="best">{s.t('sortBest')}</option>
          <option value="lo">{s.t('sortLow')}</option><option value="hi">{s.t('sortHigh')}</option><option value="disc">{s.t('sortDiscount')}</option>
        </select>
        {active > 0 && <button className="b-link" onClick={clear}>{s.t('clearAll')}</button>}
      </div>
      <div className="b-list-body">
        <aside className="only-d">{filters}</aside>
        <div>
          {mode === 'photo' && photoHit.seen && <p className="ai-understood">{aiT(s.lang)('photoSeen')}: {photoHit.seen}</p>}
          {list.length ? <Grid list={list.slice(0, limit)} /> : !aiCards.length && !ai.busy ? <p className="b-center">{mode === 'photo' ? aiT(s.lang)('photoNone') : s.t('noResults')}</p> : null}
          {aiCards.length > 0 && <div className="ai-strip"><h2>✨ {aiT(s.lang)('aiResults')}</h2>{ai.res?.understood && <p className="ai-understood">{aiT(s.lang)('youMeant')}: {ai.res.understood}</p>}<Grid list={aiCards} /></div>}
          {list.length > limit && <p className="b-center-row"><button className="b-btn ghost" onClick={() => setLimit(limit + 24)}>{s.t('viewAll')} ({list.length - limit})</button></p>}
        </div>
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title={s.t('filters')}>
        {filters}
        <div className="b-sheet-foot"><button className="b-link" onClick={clear}>{s.t('clearAll')}</button><button className="b-btn" onClick={() => setOpen(false)}>{s.t('showResults', { n: list.length })}</button></div>
      </Sheet>
    </section>
  );
}
