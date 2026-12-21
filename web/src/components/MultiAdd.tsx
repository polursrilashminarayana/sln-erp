import { useEffect, useRef, useState } from 'react';
import { useSession } from '../lib/session';
import { useAiCfg } from '../lib/aiCfg';
import { askJson, fileToPart, type Part } from '../lib/ai';
import CameraSnap from './CameraSnap';
import { supabase } from '../lib/supabase';
import { fetchAll } from '../lib/fetchAll';
import { applyRules, arrange, ruleValue, skuByPrice, fillSkus, guessCategory, multiRows, nextSkuNumber, parseMulti, parseRule, ruleText, type AiProduct, type MaProduct, type PriceRule, type RoundOff } from '../lib/multiAdd';
import { normSize, type QRow } from '../lib/quickEntry';

const KEEP = 'sln.multiText';
const RULES = 'sln.priceRules';
const loadRules = (): PriceRule[] => { try { return JSON.parse(localStorage.getItem(RULES) ?? '[]') as PriceRule[]; } catch { return []; } };
const RULE = { type: 'OBJECT', properties: {
  price: { type: 'NUMBER', description: 'the selling price this rule is for; 0 = every price (only for percentage rules)' },
  mrp: { type: 'STRING', description: 'MRP: rupees ("265") or a percentage of the selling price: "+15%" = price plus 15% (also written "215*15%"), "55%" = 55% of price, "-10%" = price less 10%. Empty if not said' },
  cost: { type: 'STRING', description: 'cost: rupees ("125") or a percentage: "/55%" = price ÷ 1.55 (cost plus 55% gives the price; written "215/55%"), "55%" = 55% of price, "-40%" = price less 40%. Empty if not said' }, sizes: { type: 'ARRAY', items: { type: 'STRING' }, description: 'only these sizes; empty = all sizes' },
  product: { type: 'STRING', description: 'only products whose name has these words; empty = every product at that price' } }, required: ['price'] };
const SCHEMA = { type: 'OBJECT', properties: {
  products: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
    brand: { type: 'STRING', description: 'brand only if written, else empty' },
    name: { type: 'STRING', description: 'product name as written, spelling corrected (e.g. "jeen pant" → "Jeans Pant"), without brand, size or price' },
    category: { type: 'STRING', description: 'the closest category from the list, copied exactly; empty if none fits' },
    mrp: { type: 'NUMBER', description: 'MRP / tag price if written, else 0' },
    price: { type: 'NUMBER', description: 'selling price if written (a single price = selling price), else 0' },
    cost: { type: 'NUMBER', description: 'cost / purchase price if written, else 0' },
    sizes: { type: 'ARRAY', items: { type: 'OBJECT', properties: { size: { type: 'STRING' },
      price: { type: 'NUMBER', description: 'selling price of THIS line when sizes/pieces carry their own prices (e.g. "L 335-1, 445-2" with an SKU like optL = L at 335 ×1 and L at 445 ×2), else 0' },
      mrp: { type: 'NUMBER', description: 'only if this size has its own MRP different from the product, else 0' },
      cost: { type: 'NUMBER', description: 'only if this size has its own cost different from the product, else 0' },
      sku: { type: 'STRING', description: 'SKU / item code / barcode number written for this size, exactly as written (keep leading zeros); empty if none — never make one up' }, qty: { type: 'NUMBER', description: 'pieces; dozens × 12; "9+5" → 14' } }, required: ['size', 'qty'] } } },
    required: ['name', 'sizes'] } },
  doubts: { type: 'STRING', description: 'short note of anything unclear or blotted, in the owner\'s language; empty if all clear' } }, required: ['products'] };
const CHECK = { type: 'OBJECT', properties: {
  reply: { type: 'STRING', description: 'short answer to the owner in their language: what you checked / changed' },
  questions: { type: 'ARRAY', items: { type: 'STRING' }, description: 'each thing you are NOT sure about, as a short clear question to the owner (quote the line from the notes). Empty if everything matches.' },
  changed: { type: 'BOOLEAN', description: 'true only if the table must change' },
  products: { type: 'ARRAY', items: (SCHEMA.properties.products as { items: unknown }).items, description: 'when changed: the FULL corrected table (every product, every size, keep SKUs); else empty' },
  rules: { type: 'ARRAY', items: RULE, description: 'price rules the owner stated in this message (e.g. "215 price is MRP 265 cost 125"); else empty' } },
  required: ['reply', 'questions', 'changed'] };
interface Msg { who: 'you' | 'ai'; text: string }

/** Many products at once, each with its own price and sizes + pieces: "open top price 215 size m-10 l-20 …". */
export default function MultiAdd({ categories, sizes, brands = [], onCheck, onAddCategory }: { categories: string[]; sizes: string[]; brands?: string[]; onCheck: (rows: QRow[]) => void; onAddCategory?: () => void }) {
  const { t, isOwner } = useSession();
  const [text, setText] = useState(() => localStorage.getItem(KEEP) ?? '');
  const [list, setList] = useState<MaProduct[]>([]);
  const [used, setUsed] = useState<Set<string>>(new Set());
  const [from, setFrom] = useState('');
  const { cfg } = useAiCfg();
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [cam, setCam] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const [rules, setRules] = useState<PriceRule[]>(loadRules);
  const [ruleDraft, setRuleDraft] = useState('');
  // slider rule builder: selling price ('' = all prices), MRP +%, cost by %
  const [bPrice, setBPrice] = useState('');
  const [bMrp, setBMrp] = useState(15);
  const [bCost, setBCost] = useState(55);
  const [bCostMode, setBCostMode] = useState<'/' | 'of' | '-'>('/');
  const [bSizes, setBSizes] = useState('');
  const [bUse, setBUse] = useState({ mrp: true, cost: true });
  const bRule = (): PriceRule => ({ price: bPrice.replace(/\D/g, ''), mrp: bUse.mrp ? `+${bMrp}%` : '', cost: bUse.cost && isOwner ? (bCostMode === 'of' ? `${bCost}%` : `${bCostMode}${bCost}%`) : '',
    sizes: bSizes.split(/[\s,]+/).filter(Boolean).map((z) => normSize(z)), product: '' });
  const addBuilt = () => { const r = bRule(); if (!r.mrp && !r.cost) return; const rs = mergeRules(rules, [r]); keepRules(rs); setTable(list, rs); setMsg(`✓ ${ruleText(r, round)}`); };
  const [round, setRound] = useState<{ mrp: RoundOff; cost: RoundOff }>(() => { try { return { mrp: '1', cost: '1', ...JSON.parse(localStorage.getItem('sln.roundOff') ?? '{}') }; } catch { return { mrp: '1', cost: '1' }; } });
  const keepRound = (o: Partial<{ mrp: RoundOff; cost: RoundOff }>) => { const n = { ...round, ...o }; setRound(n); try { localStorage.setItem('sln.roundOff', JSON.stringify(n)); } catch { /* */ } setList(skuByPrice(applyRules(list, rules, n))); };
  const [pics, setPics] = useState<File[]>([]);        // the notes photos, kept for the double-check
  const [chat, setChat] = useState<Msg[]>([]);
  const [questions, setQuestions] = useState<string[]>([]);
  const [answer, setAnswer] = useState('');
  const [readLines, setReadLines] = useState<string[]>([]);   // what the AI copied from the photos, line by line

  const keepRules = (rs: PriceRule[]) => { setRules(rs); try { localStorage.setItem(RULES, JSON.stringify(rs)); } catch { /* */ } };
  /** new or changed rules replace an older rule for the same price + product + sizes */
  const mergeRules = (old: PriceRule[], add: PriceRule[]) => {
    const k = (r: PriceRule) => `${r.price}|${r.product}|${[...r.sizes].sort().join(',')}`;
    const m = new Map(old.map((r) => [k(r), r])); for (const r of add) m.set(k(r), r); return [...m.values()];
  };
  const fromAi = (x: Record<string, unknown>): PriceRule | null => {
    const n = (v: unknown) => (Number(v) > 0 ? String(Number(v)) : '');
    const f = (v: unknown) => { const t = String(v ?? '').replace(/\s+/g, '').replace(/[x×]/g, '*').replace(/÷/g, '/').replace(/^₹/, '');
      return /^\d+(\.\d+)?$/.test(t) ? n(t) : /^[*+\/-]?\d+(\.\d+)?%$/.test(t) ? t : ''; };
    const r: PriceRule = { price: n(x.price), mrp: f(x.mrp), cost: f(x.cost), sizes: ((x.sizes as string[]) ?? []).map((z) => String(z).toUpperCase()).filter(Boolean), product: String(x.product ?? '').toLowerCase().trim() };
    return (r.mrp || r.cost) && (r.price || r.mrp.includes('%') || r.cost.includes('%')) ? r : null;
  };
  const setTable = (next: MaProduct[], rs = rules) => setList(skuByPrice(applyRules(next, rs, round)));

  async function addRule() {
    const txt = ruleDraft.trim(); if (!txt) return;
    let found: PriceRule[] = [];
    const one = parseRule(txt, sizes);
    if (one) found = [one];
    else if (cfg?.gemini_key) {
      setBusy(t('multiAiReading'));
      try {
        const r = await askJson<{ rules: Record<string, unknown>[] }>(cfg, [{ text: `Turn the clothing shop owner's price instruction into rules (Tamil, English or Tanglish). Sizes used: ${sizes.join(', ')}.\nInstruction: ${txt}` }],
          { type: 'OBJECT', properties: { rules: { type: 'ARRAY', items: RULE } }, required: ['rules'] });
        found = (r.rules ?? []).map(fromAi).filter((x): x is PriceRule => !!x);
      } catch (e) { setMsg((e as Error).message); }
      setBusy('');
    }
    if (!found.length) { setMsg(`⚠ ${t('multiRuleNotRead')}`); return; }
    const rs = mergeRules(rules, found); keepRules(rs); setTable(list, rs); setRuleDraft('');
    setMsg(`✓ ${found.map((x) => ruleText(x, round)).join(' · ')}`);
  }

  /** AI compares the table with the notes (photos / text) and the rules, fixes what is clearly wrong, and asks about anything unclear. */
  async function askAi(say: string) {
    if (!cfg?.gemini_key) { setMsg(t('aiNeedsKey')); return; }
    const history = [...chat, { who: 'you' as const, text: say }];
    setChat(history); setBusy(t('multiAiChecking')); setMsg('');
    try {
      const parts: Part[] = [];
      for (const f of pics) parts.push(await fileToPart(f, 3000, 0.92));
      parts.push({ text: [
        'You double-check a clothing shop\'s bulk stock entry. Compare the TABLE with the owner\'s NOTES (photos above and/or text) line by line: every product, price, size, SKU and pieces.',
        'Fix only what is clearly a reading mistake. For anything unclear (blotted number, size or pieces you cannot tell apart, a price that does not match a rule, a product in the notes missing from the table), do NOT guess: ask a short question.',
        'When the owner answers or gives an instruction, apply it exactly. Price rules like "215 price is MRP 265, cost 125" (all sizes) or "… for XL, XXL" go in "rules"; the app applies them.',
        `Categories: ${categories.join(' | ')}`, `Sizes: ${sizes.join(', ')}`,
        rules.length ? `Saved price rules (already applied): ${rules.map((x) => ruleText(x, round)).join(' ; ')}` : '',
        text.trim() ? `NOTES (typed):\n${text.trim()}` : '',
        readLines.length ? `LINES copied from the photos earlier (check them against the photos too):\n${readLines.map((l, k) => `${k + 1}. ${l}`).join('\n')}` : '',
        `TABLE now:\n${JSON.stringify(list.map((p) => ({ brand: p.brand, name: p.name, category: p.category, mrp: Number(p.mrp) || 0, price: Number(p.price) || 0, cost: Number(p.cost) || 0,
          sizes: p.sizes.map((z) => ({ size: z.size, sku: z.sku, qty: Number(z.qty) || 0, ...(z.mrp ? { mrp: Number(z.mrp) } : {}), ...(z.cost ? { cost: Number(z.cost) } : {}) })) })))}`,
        `CONVERSATION:\n${history.map((m) => `${m.who === 'you' ? 'Owner' : 'You'}: ${m.text}`).join('\n')}`,
      ].filter(Boolean).join('\n') });
      const r = await askJson<{ reply: string; questions: string[]; changed: boolean; products?: AiProduct[]; rules?: Record<string, unknown>[] }>(cfg, parts, CHECK, undefined, { careful: true });
      const newRules = (r.rules ?? []).map(fromAi).filter((x): x is PriceRule => !!x);
      const rs = newRules.length ? mergeRules(rules, newRules) : rules;
      if (newRules.length) keepRules(rs);
      const next = r.changed && r.products?.length ? arrange([], r.products, categories, brands) : list;
      // keep typed SKUs the AI left empty
      for (const p of next) for (const z of p.sizes) if (!z.sku) {
        const old = list.find((o) => o.name.toLowerCase() === p.name.toLowerCase())?.sizes.find((o) => o.size === z.size && o.sku);
        if (old && !p.sizes.some((y) => y.sku === old.sku)) z.sku = old.sku;
      }
      setTable(next, rs);
      setQuestions(r.questions ?? []);
      setChat([...history, { who: 'ai', text: [r.reply, newRules.length ? `✓ ${newRules.map((x) => ruleText(x, round)).join(' · ')}` : ''].filter(Boolean).join(' ') }]);
    } catch (e) { setMsg((e as Error).message); }
    setBusy('');
  }

  /** Photos / messy text → table, in three careful steps:
   *  1. AI copies the page line by line exactly as written (shown to you, unclear bits marked [?]);
   *  2. AI arranges those lines into products, prices, sizes, SKUs and pieces, looking at the photo again;
   *  3. fixed rules tidy it (names, size order, repeats, price rules), then the app checks the totals against step 1 and lists questions. */
  async function aiRead(files: File[]) {
    if (!cfg?.gemini_key) { setMsg(t('aiNeedsKey')); return; }
    if (!files.length && !text.trim()) return;
    setMsg(''); setQuestions([]);
    try {
      const photos: Part[] = [];
      for (const f of files) photos.push(await fileToPart(f, 3000, 0.92));
      let lines: string[] = []; let unclear: string[] = [];
      if (files.length) {
        setBusy(`${t('readingPhoto')} (1/2)`);
        const tr = await askJson<{ lines: string[]; unclear: string[] }>(cfg, [...photos, { text: [
          'Copy this clothing shop page (handwritten notes, supplier bill or price list; Tamil, English or Tanglish; may be rotated or have several columns) EXACTLY as written, one line per written line/row, top to bottom.',
          'Keep every number, dash, slash, size and word just as written — do not correct, total, convert or explain. For a table, join the cells of a row with " | ". Ditto marks (") and arrows: write what they repeat in [brackets].',
          'Anything you cannot read for sure: write your best reading followed by [?]. Crossed-out text: leave out. Do not add lines that are not on the page.',
        ].join('\n') }], { type: 'OBJECT', properties: {
          lines: { type: 'ARRAY', items: { type: 'STRING' } },
          unclear: { type: 'ARRAY', items: { type: 'STRING' }, description: 'each unclear word/number with its line, e.g. "line 4: 445 or 446?"' } }, required: ['lines'] }, undefined, { careful: true });
        lines = (tr.lines ?? []).map((x) => x.trim()).filter(Boolean); unclear = tr.unclear ?? [];
        setReadLines((old) => [...old, ...lines]);
      }
      setBusy(files.length ? `${t('readingPhoto')} (2/2)` : t('multiAiReading'));
      const r = await askJson<{ products: AiProduct[]; doubts?: string; questions?: string[] }>(cfg, [...photos, { text: [
        'Arrange this clothing shop stock list into products. Use the LINES (copied from the photo) and look at the photo again to confirm each number.',
        'Make ONE entry per brand + product + selling price, with every size, its pieces and its SKU if written. Columns may be Brand, Product, SKU, Size, Qty, Price in any order.',
        'Reading rules: "open top 215 m-10 l-20" = product Open Top, price 215, M 10 pcs, L 20 pcs. Numbers like 28, 30, 36 next to pants/jeans are waist sizes. A size followed by number-number pairs, like "L 335-1, 445-2", usually means PRICE-pieces: size L, ₹335 × 1 piece and ₹445 × 2 pieces — make one size entry per price with its own "price" and the SKU of the size (e.g. optL) if written. Only when the product has ONE price written and no SKU code for the size is the first number an SKU. NEVER add up pieces of different prices. A heading (brand, product or price) applies to the lines under it until the next heading. Dozens × 12.',
        'Copy numbers exactly. Never invent products, sizes, pieces, SKUs or prices. Anything marked [?] or that you cannot tell for sure: still put your best reading in the table AND ask a short question in "questions" quoting the line.',
        `Categories (copy the closest exactly): ${categories.join(' | ')}`,
        `Sizes used in the shop: ${sizes.join(', ')}`,
        brands.length ? `Brands the shop has (use the same spelling): ${brands.join(', ')}` : '',
        lines.length ? `LINES from the photo:\n${lines.map((l, k) => `${k + 1}. ${l}`).join('\n')}` : '',
        unclear.length ? `Unclear when copying: ${unclear.join('; ')}` : '',
        text.trim() ? `${lines.length ? 'Also typed by the owner (use it too)' : 'Text'}:\n${text.trim()}` : '',
      ].filter(Boolean).join('\n') }], { ...SCHEMA, properties: { ...SCHEMA.properties, questions: { type: 'ARRAY', items: { type: 'STRING' } } } }, undefined, { careful: true });
      const before = list.length;
      const next = skuByPrice(applyRules(arrange(files.length ? list : [], r.products ?? [], categories, brands), rules, round));
      setList(next);
      if (files.length) setPics([...pics, ...files]);
      // the app's own check: every number-pair / size-qty the page shows should be in the table
      const pcs = next.reduce((a, p) => a + p.sizes.reduce((b, s) => b + (Number(s.qty) || 0), 0), 0);
      const qs = [...(r.questions ?? []), ...unclear.map((u) => `${t('multiUnclear')}: ${u}`)];
      const empty = next.filter((p) => !p.sizes.length || !(p.price || p.mrp)).map((p) => `${p.name}: ${t('multiNoPriceOrSize')}`);
      setQuestions([...new Set([...qs, ...empty])]);
      setMsg(`✓ ${next.length} ${t('products').toLowerCase()} · ${pcs} ${t('pieces')}${files.length && before ? ` (+${next.length - before})` : ''}${r.doubts?.trim() ? ` · ⚠ ${r.doubts.trim()}` : ''} — ${qs.length ? t('multiAnswerQs') : t('checkThenSave')}`);
    } catch (e) { setMsg((e as Error).message); }
    setBusy('');
  }

  useEffect(() => {
    void fetchAll<{ sku: string }>((a, b) => supabase.from('catalogue').select('sku').order('variant_id').range(a, b) as never)
      .then((r) => { const s = new Set(r.data.map((x) => String(x.sku).toUpperCase())); setUsed(s); setFrom(String(nextSkuNumber(s))); });
  }, []);

  const keepText = (v: string) => { setText(v); try { localStorage.setItem(KEEP, v); } catch { /* */ } };
  const read = () => { setTable(parseMulti(text, sizes, brands).map((p) => ({ ...p, category: guessCategory(p.name, categories) }))); setPics([]); setChat([]); setQuestions([]); setReadLines([]); };
  const edit = (i: number, o: Partial<MaProduct>) => setList(list.map((p, k) => (k === i ? { ...p, ...o } : p)));
  const editSize = (i: number, j: number, o: Partial<MaProduct['sizes'][number]>) =>
    edit(i, { sizes: list[i].sizes.map((s, k) => (k === j ? { ...s, ...o } : s)) });
  const rows = multiRows(list);
  const pcs = rows.reduce((a, r) => a + (Number(r.qty) || 0), 0);
  const missing = [
    list.some((p) => !p.name.trim()) && t('productName'), list.some((p) => !p.category) && t('category'),
    list.some((p) => !p.price && !p.mrp && p.sizes.some((z) => !z.price)) && t('sellingPrice'), list.some((p) => !p.sizes.length) && t('size'),
    rows.some((r) => !r.sku) && t('sku'),
  ].filter(Boolean) as string[];

  return (
    <div className="card chart-grid">
      <h3>🧾 {t('multiAdd')}</h3>
      <p className="small muted">{t('multiAddHelp')}</p>
      <textarea rows={4} value={text} onChange={(e) => keepText(e.target.value)}
        placeholder={'open top price 215 size m-10, l-20, xl-5, xxl-2\njeen pant price 325 cost 240 size 28-1, 30-2, 36-7, 40-1'} />
      <div className="row gap wrap">
        <button className="btn primary" disabled={!text.trim() || !!busy} onClick={read}>↓ {t('multiRead')}</button>
        <button className="btn" disabled={!text.trim() || !!busy} onClick={() => void aiRead([])}>✨ {t('multiAiRead')}</button>
        <button className="btn" disabled={!!busy} onClick={() => setCam(true)}>📸 {t('camera')}</button>
        <button className="btn" disabled={!!busy} onClick={() => file.current?.click()}>🖼 {t('multiPhoto')}</button>
        <input ref={file} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => { const fs = [...(e.target.files ?? [])]; if (fs.length) void aiRead(fs); e.target.value = ''; }} />
        {list.length > 0 && <button className="btn ghost mini" onClick={() => { setList([]); setMsg(''); setPics([]); setChat([]); setQuestions([]); setReadLines([]); }}>{t('clearAll')}</button>}
      </div>
      {(busy || msg) && <p className="small muted">{busy ? `${busy}…` : msg}</p>}
      {readLines.length > 0 && <details className="small">
        <summary>📄 {t('multiReadLines')} ({readLines.length})</summary>
        <ol className="mono">{readLines.map((l, k) => <li key={k} className={l.includes('[?]') ? 'warn-text' : ''}>{l}</li>)}</ol>
        <button className="btn mini" onClick={() => keepText([text.trim(), ...readLines].filter(Boolean).join('\n'))}>✎ {t('multiLinesToText')}</button>
      </details>}
      {cam && <CameraSnap onDone={(fs) => { setCam(false); if (fs.length) void aiRead(fs); }} onClose={() => setCam(false)} />}

      <details className="small" open={rules.length > 0}>
        <summary><b>💰 {t('multiRules')}</b> ({rules.length})</summary>
        <p className="muted">{t('multiRulesHelp')}</p>
        <div className="row gap wrap">
          <input style={{ flex: 1, minWidth: 220 }} value={ruleDraft} onChange={(e) => setRuleDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void addRule(); }}
            placeholder="215 price mrp 265 cost 125  /  215 mrp 215*15% cost 215/55%  /  all prices mrp +15% cost /55%" />
          <button className="btn mini" disabled={!ruleDraft.trim() || !!busy} onClick={() => void addRule()}>+ {t('multiAddRule')}</button>
        </div>
        <div className="card soft">
          <b>🎚 {t('multiSlider')}</b>
          <div className="row gap wrap">
            <label className="inline">{t('sellingPrice')} ₹<input className="tiny" inputMode="numeric" style={{ width: 70 }} value={bPrice} placeholder={t('multiAllPrices')} onChange={(e) => setBPrice(e.target.value.replace(/\D/g, ''))} /></label>
            <label className="inline">{t('size')} <input style={{ width: 110 }} value={bSizes} placeholder={t('multiAllSizes')} onChange={(e) => setBSizes(e.target.value)} /></label>
          </div>
          <div className="row gap wrap" style={{ alignItems: 'center' }}>
            <label className="inline"><input type="checkbox" checked={bUse.mrp} onChange={(e) => setBUse({ ...bUse, mrp: e.target.checked })} /> MRP = {t('sellingPrice')} +</label>
            <input type="range" min={0} max={100} step={1} value={bMrp} disabled={!bUse.mrp} onChange={(e) => setBMrp(Number(e.target.value))} style={{ flex: 1, minWidth: 140 }} />
            <b className="mono" style={{ minWidth: 48 }}>{bMrp}%</b>
            <button className="btn ghost mini" onClick={() => setBMrp(Math.max(0, bMrp - 1))}>−</button><button className="btn ghost mini" onClick={() => setBMrp(Math.min(100, bMrp + 1))}>+</button>
          </div>
          {isOwner && <div className="row gap wrap" style={{ alignItems: 'center' }}>
            <label className="inline"><input type="checkbox" checked={bUse.cost} onChange={(e) => setBUse({ ...bUse, cost: e.target.checked })} /> {t('cost')}</label>
            <select value={bCostMode} onChange={(e) => setBCostMode(e.target.value as typeof bCostMode)} style={{ width: 'auto' }} disabled={!bUse.cost}>
              <option value="/">{t('multiCostMarkup')}</option><option value="of">{t('multiCostOf')}</option><option value="-">{t('multiCostLess')}</option></select>
            <input type="range" min={0} max={100} step={1} value={bCost} disabled={!bUse.cost} onChange={(e) => setBCost(Number(e.target.value))} style={{ flex: 1, minWidth: 140 }} />
            <b className="mono" style={{ minWidth: 48 }}>{bCost}%</b>
            <button className="btn ghost mini" onClick={() => setBCost(Math.max(0, bCost - 1))}>−</button><button className="btn ghost mini" onClick={() => setBCost(Math.min(100, bCost + 1))}>+</button>
          </div>}
          {(() => { const r = bRule(); const ex = Number(r.price) || 215;
            return <p className="muted">{r.price ? '' : `${t('multiExample')} `}₹{ex} → {[r.mrp && `MRP ${ruleValue(r.mrp, ex, round.mrp)}`, isOwner && r.cost && `${t('cost')} ${ruleValue(r.cost, ex, round.cost)}`].filter(Boolean).join(' · ')}
              {' '}<button className="btn primary mini" disabled={!r.mrp && !r.cost} onClick={addBuilt}>+ {t('multiAddRule')}</button></p>; })()}
        </div>
        <div className="row gap wrap">
          <label className="inline">{t('multiRoundMrp')} <select value={round.mrp} onChange={(e) => keepRound({ mrp: e.target.value as RoundOff })} style={{ width: 'auto' }}>
            <option value="1">₹1</option><option value="5">₹5</option><option value="10">₹10</option><option value="9">{t('multiEnds9')}</option></select></label>
          {isOwner && <label className="inline">{t('multiRoundCost')} <select value={round.cost} onChange={(e) => keepRound({ cost: e.target.value as RoundOff })} style={{ width: 'auto' }}>
            <option value="1">₹1</option><option value="5">₹5</option><option value="10">₹10</option></select></label>}
        </div>
        {rules.map((r, i) => <div key={i} className="row gap"><span>• {isOwner ? ruleText(r, round) : ruleText({ ...r, cost: '' }, round)}</span>
          {isOwner && <button className="btn ghost mini" onClick={() => { const rs = rules.filter((_, k) => k !== i); keepRules(rs); }}>✕</button>}</div>)}
      </details>

      {list.length > 0 && <>
        <div className="row gap wrap small">
          <label className="inline">{t('multiSkuFrom')}
            <input className="tiny" inputMode="numeric" style={{ width: 80 }} value={from} onChange={(e) => setFrom(e.target.value.replace(/\D/g, ''))} /></label>
          <button className="btn mini" onClick={() => setList(fillSkus(list, Number(from), used))}>🔢 {t('multiFillSku')}</button>
          <span className="muted">{t('multiSkuHelp')}</span>
        </div>
        <datalist id="ma-brands">{brands.map((b) => <option key={b} value={b} />)}</datalist>
        <div className="scroll-x">
          <table className="list compact cg-table">
            <thead><tr><th>{t('brand')}</th><th>{t('productName')}</th><th>{t('category')}</th><th className="num">{t('mrp')}</th><th className="num">{t('sellingPrice')}</th>
              {isOwner && <th className="num">{t('cost')}</th>}<th>{t('sku')} · {t('size')} · {t('pieces')}</th><th /></tr></thead>
            <tbody>{list.map((p, i) => (
              <tr key={i}>
                <td><input style={{ width: 90 }} list="ma-brands" value={p.brand} onChange={(e) => edit(i, { brand: e.target.value })} /></td>
                <td><input style={{ width: 130 }} value={p.name} onChange={(e) => edit(i, { name: e.target.value })} /></td>
                <td><select className={p.category ? '' : 'bad'} value={p.category} onChange={(e) => (e.target.value === '+' ? onAddCategory?.() : edit(i, { category: e.target.value }))} style={{ width: 'auto' }}>
                  <option value="">—</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}
                  {onAddCategory && <option value="+">{t('addCategoryBtn')}</option>}</select></td>
                <td className="num"><input className="tiny" inputMode="decimal" value={p.mrp} placeholder={p.price || '—'} onChange={(e) => edit(i, { mrp: e.target.value })} /></td>
                <td className="num"><input className={`tiny ${p.price || p.mrp ? '' : 'bad'}`} inputMode="decimal" value={p.price} placeholder={p.mrp || '—'} onChange={(e) => edit(i, { price: e.target.value })} /></td>
                {isOwner && <td className="num"><input className="tiny" inputMode="decimal" value={p.cost} onChange={(e) => edit(i, { cost: e.target.value })} /></td>}
                <td><div className="row gap wrap">{p.sizes.map((s, j) => (
                  <span key={j} className="nowrap">
                    <input className={`tiny mono ${s.sku ? '' : 'bad'}`} style={{ width: 64 }} value={s.sku} placeholder={t('sku')} onChange={(e) => editSize(i, j, { sku: e.target.value.trim() })} />
                    {' '}<b>{s.size}</b> <input className="tiny" style={{ width: 44 }} inputMode="numeric" value={s.qty} onChange={(e) => editSize(i, j, { qty: e.target.value.replace(/\D/g, '') })} />
                    {s.price !== undefined && <> ₹<input className="tiny" inputMode="decimal" style={{ width: 52 }} value={s.price} onChange={(e) => editSize(i, j, { price: e.target.value.replace(/[^\d.]/g, '') })} /></>}
                    {(s.mrp || (isOwner && s.cost)) && <span className="small warn-text"> ({[s.mrp && `MRP ${s.mrp}`, isOwner && s.cost && `${t('cost')} ${s.cost}`].filter(Boolean).join(' · ')})</span>}
                    <button className="btn ghost mini" title="✕" onClick={() => edit(i, { sizes: p.sizes.filter((_, k) => k !== j) })}>✕</button>
                  </span>))}</div></td>
                <td><button className="btn ghost mini" onClick={() => setList(list.filter((_, k) => k !== i))}>🗑</button></td>
              </tr>))}</tbody>
          </table>
        </div>
        <div className="card soft small">
          <div className="row gap wrap">
            <button className="btn" disabled={!!busy} onClick={() => void askAi('Please double-check the table against my notes and the price rules. Ask me about anything unclear.')}>🔍 {t('multiAiCheck')}</button>
            <span className="muted">{t('multiAiCheckHelp')}</span>
          </div>
          {chat.map((m, k) => <p key={k} className={m.who === 'ai' ? '' : 'muted'}>{m.who === 'ai' ? '🤖 ' : '🧑 '}{m.text}</p>)}
          {questions.length > 0 && <div className="warn-text">{questions.map((q, k) => <p key={k}>❓ {q}</p>)}</div>}
          {(chat.length > 0 || questions.length > 0) && <div className="row gap wrap">
            <input style={{ flex: 1, minWidth: 220 }} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder={t('multiAnswer')}
              onKeyDown={(e) => { if (e.key === 'Enter' && answer.trim()) { void askAi(answer.trim()); setAnswer(''); } }} />
            <button className="btn mini" disabled={!answer.trim() || !!busy} onClick={() => { void askAi(answer.trim()); setAnswer(''); }}>➤</button>
          </div>}
        </div>
        <div className="row gap wrap">
          <button className="btn primary" disabled={missing.length > 0 || !rows.length} onClick={() => onCheck(rows)}>
            ✓ {t('checkRows')} ({list.length} {t('products').toLowerCase()} · {rows.length} {t('rows')} · {pcs} {t('pieces')})</button>
          {missing.length > 0 && <span className="small warn-text">⚠ {missing.join(', ')}</span>}
          {questions.length > 0 && <span className="small warn-text">❓ {questions.length} {t('multiOpenQs')}</span>}
        </div>
      </>}
    </div>
  );
}
