import { useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from '../lib/session';
import { useAiCfg } from '../lib/aiCfg';
import { askJson, fileToPart } from '../lib/ai';
import { loadCards, type CardSetup } from '../lib/cards';
import { supabase } from '../lib/supabase';
import { cardNum, cellQty, chartCards, chartRows, qtyKey, writtenCards, type ChartHead, type SizePrices } from '../lib/chartGrid';
import { colourHex } from '../lib/colourNames';
import type { QRow } from '../lib/quickEntry';
import CardsPanel from './CardsPanel';
import CameraSnap from './CameraSnap';

const KEEP = 'sln.chartHead';
const KEEP_SP = 'sln.chartSizePrices';
const blank: ChartHead = { brand: '', name: '', category: '', mrp: '', price: '', cost: '' };
const NOTE_SCHEMA = { type: 'OBJECT', properties: { lines: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
  size: { type: 'STRING' }, card: { type: 'STRING', description: 'card number; if only a colour name is written, the card number of that colour from the chart' }, qty: { type: 'STRING', description: 'exactly as written, e.g. "9" or "9+5"' } }, required: ['size', 'card', 'qty'] } },
  prices: { type: 'ARRAY', description: 'only if a price is written for a size (e.g. "XXL MRP 320 / 260")', items: { type: 'OBJECT', properties: {
    size: { type: 'STRING' }, mrp: { type: 'STRING' }, price: { type: 'STRING', description: 'selling price' }, cost: { type: 'STRING' } }, required: ['size'] } } }, required: ['lines'] };

/** Colour-chart bulk add: type the product once, fill pieces per card × size; only the cards written in your notes are made. Prices can differ by size. */
export default function ChartGrid({ categories, sizeSets, catSizes, onCheck, onAddCategory, newCategory }: { onAddCategory?: () => void; newCategory?: string; categories: string[]; sizeSets: { name: string; sizes: string[] }[]; catSizes: Record<string, string[]>; onCheck: (rows: QRow[], opts?: { count?: boolean; zeroNew?: boolean }) => void }) {
  const { t, isOwner } = useSession();
  const { cfg } = useAiCfg();
  const [setup, setSetup] = useState<CardSetup | null>(null);
  const [head, setHead] = useState<ChartHead>(() => { try { return { ...blank, ...JSON.parse(localStorage.getItem(KEEP) ?? '{}') }; } catch { return blank; } });
  const [sizes, setSizes] = useState<string[]>([]);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [showCards, setShowCards] = useState(false);
  const [busy, setBusy] = useState('');
  const [cam, setCam] = useState(false);
  const [count, setCount] = useState(() => localStorage.getItem('sln.chartMode') !== 'add');
  const [showAll, setShowAll] = useState(false);
  const [sp, setSp] = useState<SizePrices>(() => { try { return JSON.parse(localStorage.getItem(KEEP_SP) ?? '{}'); } catch { return {}; } });
  const [spOn, setSpOn] = useState(() => Object.values(sp).some((o) => Object.values(o).some((v) => String(v ?? '').trim())));
  const keepSp = (n: SizePrices) => { setSp(n); try { localStorage.setItem(KEEP_SP, JSON.stringify(n)); } catch { /* */ } };
  const setSizePrice = (size: string, k: 'mrp' | 'price' | 'cost', v: string) => keepSp({ ...sp, [size]: { ...sp[size], [k]: v } });
  const setMode = (c: boolean) => { setCount(c); try { localStorage.setItem('sln.chartMode', c ? 'count' : 'add'); } catch { /* */ } };
  const [prefixes, setPrefixes] = useState<Record<string, string>>({});
  const [chart, setChart] = useState(() => localStorage.getItem('sln.chartUse') ?? '');
  const [msg, setMsg] = useState('');
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => { void loadCards().then((s) => { setSetup(s); setPrefixes(s.rule.prefixes); }); }, []);
  const ruleSizes = Object.keys(setup?.rule.prefixes ?? {});
  useEffect(() => { if (!sizes.length && ruleSizes.length) setSizes(ruleSizes); }, [ruleSizes.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  // every size from your size sets (and any size that has a prefix), in order
  const allSizes = [...new Set([...sizeSets.flatMap((z) => z.sizes.map((x) => x.toUpperCase())), ...ruleSizes])];
  const order = (l: string[]) => allSizes.filter((x) => l.includes(x));
  const toggle = (l: string[], on: boolean) => setSizes(order(on ? [...new Set([...sizes, ...l])] : sizes.filter((x) => !l.includes(x))));
  const pre = (sz: string) => prefixes[sz] ?? '';
  const dupPrefix = sizes.filter((a, i) => pre(a) && sizes.some((b, j) => j !== i && pre(b) === pre(a)));
  const noPrefix = sizes.filter((x) => !pre(x));
  const withPrefixes: CardSetup | null = setup ? { ...setup, rule: { ...setup.rule, prefixes } } : null;
  async function savePrefixes() {
    if (!isOwner || !setup) return;
    const clean = Object.fromEntries(Object.entries(prefixes).filter(([, v]) => v.trim() !== '').map(([k, v]) => [k.toUpperCase(), v.trim()]));
    if (JSON.stringify(clean) === JSON.stringify(setup.rule.prefixes)) return;
    const { error } = await supabase.from('setting').update({ value: { on: setup.rule.on, prefixes: clean } }).eq('key', 'sku_rule');
    if (error) setMsg(error.message); else setSetup({ ...setup, rule: { ...setup.rule, prefixes: clean } });
  }
  const keepHead = (h: ChartHead) => { setHead(h); try { localStorage.setItem(KEEP, JSON.stringify(h)); } catch { /* */ } };

  const charts = [...new Set((setup?.cards ?? []).map((c) => c.brand))];
  // the product's own brand chart if there is one, else the chart you picked
  const useChart = charts.some((b) => b.toLowerCase() === head.brand.trim().toLowerCase()) ? head.brand.trim() : chart;
  const cards = useMemo(() => (charts.some((b) => b.toLowerCase() === useChart.toLowerCase()) ? chartCards(setup, useChart) : []), [setup, useChart, charts.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickCategory = (c: string) => { keepHead({ ...head, category: c }); const l = (catSizes[c] ?? []).map((x) => x.toUpperCase()); if (l.length) setSizes(l); };
  // a category just added from here → choose it
  useEffect(() => { if (newCategory && categories.includes(newCategory)) pickCategory(newCategory); }, [newCategory, categories.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const brands = [...new Set((setup?.cards ?? []).map((c) => c.brand).filter(Boolean))];
  // only one brand chart saved → fill it in automatically
  useEffect(() => { if (!head.brand.trim() && brands.length === 1) keepHead({ ...head, brand: brands[0] }); }, [brands.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = chartRows(head, sizes, cards, qty, withPrefixes, spOn ? sp : {});
  const inNote = writtenCards(cards, sizes, qty);
  // only the cards written in your notes; all chart colours when nothing is written yet, or when you ask
  const shown = showAll || !inNote.length ? cards : inNote;
  const pcs = rows.reduce((a, r) => a + (Number(r.qty) || 0), 0);
  const sizeTotal = (s: string) => cards.reduce((a, c) => a + cellQty(qty[qtyKey(c.card, s)] ?? ''), 0);
  const missing = [!head.brand.trim() && t('brand'), !head.name.trim() && t('productName'), !head.category && t('category'), !head.mrp && t('mrp'),
    !sizes.length && t('size'), noPrefix.length > 0 && `${t('chartNeedPrefix')}: ${noPrefix.join(', ')}`,
    dupPrefix.length > 0 && `${t('chartSamePrefix')}: ${[...new Set(dupPrefix)].join(', ')}`].filter(Boolean) as string[];

  async function readNote(f: File) {
    if (!cfg?.gemini_key) { setMsg(t('aiNeedsKey')); return; }
    setBusy(t('readingPhoto')); setMsg('');
    try {
      const r = await askJson<{ lines: { size: string; card: string; qty: string }[] }>(cfg, [await fileToPart(f, 2200), { text: [
        'This is a handwritten stock notebook page (it may be rotated). It has one block per size, headed like "L-0", "XL-00", "XXL-000" or just L / XL / XXL.',
        'Under each heading there are two columns: CARD NO (colour card number) and quantity. Read every line of every block, in order.',
        `Sizes to use: ${sizes.join(', ')}. Copy card numbers exactly as written; copy the quantity exactly as written (keep "9+5" as it is).`,
        'Some lines may name a colour instead of a card number (e.g. "Black 5", "மெரூன் 3"): find that colour in this chart and use its card number.',
        `Chart (card → colour): ${cards.map((c) => `${c.card} ${c.colour}`).join(', ')}`,
        'Only give the lines actually written on the page — never add chart colours that are not written, never invent lines. If a number is blotted or unclear, give your best reading.',
        'If a price is written for a size (MRP, selling price or cost), put it in "prices" for that size; otherwise leave "prices" empty.'].join('\n') }], NOTE_SCHEMA);
      const next = { ...qty }; let n = 0;
      for (const l of r.lines ?? []) {
        const s = l.size.trim().toUpperCase().replace(/-0+$/, '');
        if (!sizes.includes(s) || !cardNum(l.card)) continue;
        next[qtyKey(l.card, s)] = String(l.qty).trim(); n++;
      }
      setQty(next); setShowAll(false);
      const ps = (r as { prices?: { size: string; mrp?: string; price?: string; cost?: string }[] }).prices ?? [];
      if (ps.length) {
        const nsp = { ...sp };
        for (const p of ps) {
          const s = p.size.trim().toUpperCase().replace(/-0+$/, '');
          if (!sizes.includes(s)) continue;
          const d = (v?: string) => String(v ?? '').replace(/[^\d.]/g, '');
          nsp[s] = { ...nsp[s], ...(d(p.mrp) && { mrp: d(p.mrp) }), ...(d(p.price) && { price: d(p.price) }), ...(d(p.cost) && { cost: d(p.cost) }) };
        }
        keepSp(nsp); setSpOn(true);
      }
      const unknown = [...new Set((r.lines ?? []).map((l) => cardNum(l.card)).filter((c) => c && !cards.some((x) => x.card === c)))];
      setMsg(`${t('rowsAdded')}: ${n}${unknown.length ? ` · ⚠ ${t('issUnknownCard')}: ${unknown.join(', ')}` : ''} — ${t('checkThenSave')}`);
    } catch (e) { setMsg((e as Error).message); }
    setBusy('');
  }

  return (
    <div className="card chart-grid">
      <div className="row between wrap">
        <h3>🎨 {t('chartEntry')}</h3>
        {isOwner && <button className="btn ghost mini" onClick={() => setShowCards(!showCards)}>🔢 {t('cardsAndSku')}{setup?.rule.on ? ' ✓' : ''}</button>}
      </div>
      <p className="small muted">{t('chartEntryHelp')}</p>
      {showCards && setup && <CardsPanel setup={setup} onSaved={(s) => { setSetup(s); setSizes(Object.keys(s.rule.prefixes)); }} />}

      <div className="row gap wrap">
        <label className="small">{t('brand')}<input list="cg-brands" value={head.brand} onChange={(e) => keepHead({ ...head, brand: e.target.value })} placeholder="Fly Feel" /></label>
        <datalist id="cg-brands">{brands.map((b) => <option key={b} value={b} />)}</datalist>
        <label className="small">{t('productName')}<input value={head.name} onChange={(e) => keepHead({ ...head, name: e.target.value })} placeholder="Full Length Leggings" /></label>
        <label className="small">{t('category')}
          <select value={head.category} onChange={(e) => (e.target.value === '+' ? onAddCategory?.() : pickCategory(e.target.value))}>
            <option value="">—</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}
            {onAddCategory && <option value="+">{t('addCategoryBtn')}</option>}</select></label>
        <label className="small">{t('mrp')}<input className="tiny" inputMode="decimal" value={head.mrp} onChange={(e) => keepHead({ ...head, mrp: e.target.value })} placeholder="280" /></label>
        <label className="small">{t('sellingPrice')}<input className="tiny" inputMode="decimal" value={head.price} onChange={(e) => keepHead({ ...head, price: e.target.value })} placeholder="220" /></label>
        <label className="small">{t('cost')}<input className="tiny" inputMode="decimal" value={head.cost} onChange={(e) => keepHead({ ...head, cost: e.target.value })} placeholder="130" /></label>
      </div>

      <div className="cg-sizes small">
        <div className="row gap wrap"><b>{t('size')}:</b>
          {sizeSets.map((z) => { const l = z.sizes.map((x) => x.toUpperCase()); const all = l.every((x) => sizes.includes(x)); return (
            <button key={z.name} className={`btn mini ${all ? 'primary' : 'ghost'}`} onClick={() => toggle(l, !all)}>{z.name}</button>); })}
          {sizes.length > 0 && <button className="btn ghost mini" onClick={() => setSizes([])}>✕</button>}
        </div>
        <div className="row gap wrap">
          {allSizes.map((sz) => (
            <label key={sz} className={`inline cg-size ${sizes.includes(sz) ? 'on' : ''}`}>
              <input type="checkbox" style={{ width: 'auto' }} checked={sizes.includes(sz)} onChange={(e) => toggle([sz], e.target.checked)} />{sz}
            </label>))}
        </div>
        {sizes.length > 0 && <div className="row gap wrap">
          <span className="muted">{t('chartSkuStart')}:</span>
          {sizes.map((sz) => (
            <label key={sz} className="inline">{sz}
              <input className={`tiny ${pre(sz) ? '' : 'bad'}`} style={{ width: 64 }} value={pre(sz)} placeholder="—" disabled={!isOwner}
                onChange={(e) => setPrefixes({ ...prefixes, [sz]: e.target.value.trim() })} onBlur={() => void savePrefixes()} />
            </label>))}
        </div>}
      </div>

      {sizes.length > 0 && <div className="small">
        <label className="inline"><input type="checkbox" style={{ width: 'auto' }} checked={spOn} onChange={(e) => setSpOn(e.target.checked)} /> <b>{t('chartSizePrices')}</b></label>
        {spOn && <>
          <p className="muted">{t('chartSizePricesHelp')}</p>
          <div className="scroll-x"><table className="list compact">
            <thead><tr><th>{t('size')}</th><th className="num">{t('mrp')}</th><th className="num">{t('sellingPrice')}</th>{isOwner && <th className="num">{t('cost')}</th>}</tr></thead>
            <tbody>{sizes.map((sz) => (
              <tr key={sz}><td><b>{sz}</b></td>
                {(isOwner ? ['mrp', 'price', 'cost'] as const : ['mrp', 'price'] as const).map((k) => (
                  <td key={k} className="num"><input className="tiny" inputMode="decimal" value={sp[sz]?.[k] ?? ''} placeholder={head[k] || '—'}
                    onChange={(e) => setSizePrice(sz, k, e.target.value)} /></td>))}
              </tr>))}</tbody>
          </table></div>
          <button className="btn ghost mini" onClick={() => keepSp({})}>{t('clearAll')}</button>
        </>}
      </div>}

      <div className="row gap wrap small">
        <label className="inline">{t('colourChart')}:
          <select value={useChart} disabled={charts.some((b) => b.toLowerCase() === head.brand.trim().toLowerCase())}
            onChange={(e) => { setChart(e.target.value); try { localStorage.setItem('sln.chartUse', e.target.value); } catch { /* */ } }} style={{ width: 'auto' }}>
            <option value="">—</option>{charts.map((b) => <option key={b} value={b}>{b || t('anyBrand')}</option>)}</select></label>
        {cards.length > 0 && <span className="muted">{cards.length} {t('colour').toLowerCase()}</span>}
      </div>
      {cards.length === 0 && <p className="warn-text small">{t('chartNoCards')}</p>}

      {cards.length > 0 && sizes.length > 0 && (<>
        <p className="small muted">{t('chartPlusHelp')}</p>
        <div className="row gap wrap small">
          <label className="inline"><input type="radio" style={{ width: 'auto' }} checked={count} onChange={() => setMode(true)} /> <b>{t('chartModeCount')}</b></label>
          <label className="inline"><input type="radio" style={{ width: 'auto' }} checked={!count} onChange={() => setMode(false)} /> {t('chartModeAdd')}</label>
          {inNote.length > 0 && <label className="inline muted"><input type="checkbox" style={{ width: 'auto' }} checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> {t('chartShowAll')} ({cards.length})</label>}
        </div>
        <div className="row gap wrap">
          <button className="btn" disabled={!!busy} onClick={() => setCam(true)}>📸 {t('camera')}</button>
          <button className="btn" disabled={!!busy} onClick={() => file.current?.click()}>🖼 {t('readNotebook')}</button>
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void readNote(f); e.target.value = ''; }} />
          <button className="btn ghost mini" onClick={() => setQty({})}>{t('clearAll')}</button>
          {(busy || msg) && <span className="small muted">{busy ? `${busy}…` : msg}</span>}
        </div>
        {cam && <CameraSnap onDone={(fs) => { setCam(false); if (fs[0]) void readNote(fs[0]); }} onClose={() => setCam(false)} />}
        <div className="scroll-x">
          <table className="list compact cg-table">
            <thead><tr><th>{t('cardNo')}</th><th>{t('colour')}</th>{sizes.map((s) => <th key={s} className="num">{s}</th>)}</tr></thead>
            <tbody>{shown.map((c) => (
              <tr key={c.card} className={sizes.some((s) => cellQty(qty[qtyKey(c.card, s)] ?? '') > 0) ? '' : 'muted'}>
                <td className="mono">{c.card.padStart(2, '0')}</td>
                <td className="nowrap"><span className="dot" style={{ background: colourHex(c.colour) ?? '#ccc' }} />{c.colour}</td>
                {sizes.map((s) => { const k = qtyKey(c.card, s); const sku = rows.find((r) => r.card === c.card && r.size === s)?.sku ?? (pre(s) ? pre(s) + c.card : ''); return (
                  <td key={s} className="num">
                    <input className="tiny" inputMode="numeric" value={qty[k] ?? ''} placeholder="0" onChange={(e) => setQty({ ...qty, [k]: e.target.value })} />
                    {(qty[k] ?? '').includes('+') && <div className="small ok-text">= {cellQty(qty[k] ?? '')}</div>}
                    <div className="mono small muted">{sku}</div>
                  </td>); })}
              </tr>))}</tbody>
            <tfoot><tr><td /><td><b>{t('total')}</b></td>{sizes.map((s) => <td key={s} className="num"><b>{sizeTotal(s)}</b></td>)}</tr></tfoot>
          </table>
        </div>
        <div className="row gap wrap">
          <button className="btn primary" disabled={missing.length > 0 || !rows.length} onClick={() => onCheck(rows, { count, zeroNew: true })}>
            ✓ {t('checkRows')} ({inNote.length} {t('chartInNote')} · {rows.length} {t('rows')} · {pcs} {t('pieces')})</button>
          {missing.length > 0 && <span className="small warn-text">⚠ {missing.join(', ')}</span>}
        </div>
      </>)}
    </div>
  );
}
