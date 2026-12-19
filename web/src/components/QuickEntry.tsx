import { useRef, useState } from 'react';
import { useSession } from '../lib/session';
import { useAiCfg } from '../lib/aiCfg';
import { askJson, fileToPart } from '../lib/ai';
import { listen, speechSupported } from '../lib/voice';
import { QCOLS, emptyRow, rowFromSpeech, rowIssues, tidyRows, type Issue, type QRow } from '../lib/quickEntry';
import CameraSnap from './CameraSnap';

const ROW_SCHEMA = { type: 'OBJECT', properties: {
  brand: { type: 'STRING' }, name: { type: 'STRING', description: 'product name without brand, colour or size' },
  category: { type: 'STRING' }, size: { type: 'STRING' }, colour: { type: 'STRING' }, sku: { type: 'STRING', description: 'the SKU / item code / number exactly as written or said, else empty — never make one up' },
  mrp: { type: 'NUMBER' }, price: { type: 'NUMBER', description: 'selling price if written, else 0' }, cost: { type: 'NUMBER', description: 'purchase cost if written, else 0' },
  qty: { type: 'NUMBER', description: 'pieces' } }, required: ['name', 'qty'] };
const ROWS = { type: 'OBJECT', properties: { rows: { type: 'ARRAY', items: ROW_SCHEMA },
  written_total: { type: 'NUMBER', description: 'total pieces if a total is written on the paper/bill, else 0' } }, required: ['rows'] };
const toRow = (x: Record<string, unknown>): QRow => {
  const s = (v: unknown) => (v == null || v === 0 ? '' : String(v).trim());
  return { brand: s(x.brand), name: s(x.name), category: s(x.category), size: s(x.size).toUpperCase(), colour: s(x.colour), sku: s(x.sku).toUpperCase(),
    mrp: s(x.mrp), price: s(x.price), cost: s(x.cost), qty: String(Math.max(0, Math.round(Number(x.qty) || 0))) };
};

/** Bulk stock by hand, photo or voice: an editable grid of rows. */
export default function QuickEntry({ categories, colours, onCheck }: { categories: string[]; colours: string[]; onCheck: (rows: QRow[]) => void }) {
  const { t, lang } = useSession();
  const { cfg } = useAiCfg();
  const [rows, setRows] = useState<QRow[]>([]);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [listening, setListening] = useState<null | (() => void)>(null);
  const [vl, setVl] = useState<'ta-IN' | 'en-IN'>(lang === 'ta' ? 'ta-IN' : 'en-IN');
  const file = useRef<HTMLInputElement>(null);
  const [command, setCommand] = useState(() => localStorage.getItem('sln.qeCommand') ?? '');
  const [cam, setCam] = useState(false);
  const [checkTwice, setCheckTwice] = useState(true);
  const keepCommand = (v: string) => { setCommand(v); try { localStorage.setItem('sln.qeCommand', v); } catch { /* */ } };
  const order = (v: string) => (v.trim() ? `\nOWNER'S INSTRUCTIONS — follow them exactly; they override what is written (e.g. a fixed category, price, brand, cost, or how to split sizes): ${v.trim()}` : '');
  const tidy = (rs: QRow[]) => tidyRows(rs, categories, colours);
  const hasAi = !!cfg?.gemini_key;
  const lists = `Categories (copy exactly, choose the closest): ${categories.join(' | ')}\nColours: use the shop's colour names in Title Case (Rama Green, Bottle Green, Mehendi Green, Onion Pink, Peacock Blue, Arakku …); copy exactly if one of these fits: ${colours.slice(0, 200).join(', ')}`;

  async function fromPhotos(list: File[]) {
    if (!cfg?.gemini_key) return setMsg(t('aiNeedsKey'));
    setMsg(''); setCam(false);
    const notes: string[] = []; let added = 0;
    for (const [i, f] of list.entries()) {
      setBusy(`${t('readingPhoto')} ${i + 1}/${list.length}`);
      try {
        const img = await fileToPart(f, 2000);
        const base = [
          'This photo is from a clothing shop: a handwritten or printed stock list, a supplier bill, price tags, or garment labels.',
          'Make one row per item line with its quantity. If one line lists several sizes with separate quantities, make one row per size. Dozens → pieces (×12).',
          'Copy codes, MRP and prices exactly as written (rupees). Leave out totals, taxes and lines that are not items. Never invent items. If a value is not written and not given in the instructions, leave it empty.', lists,
        ].join('\n') + order(command);
        let r = await askJson<{ rows: Record<string, unknown>[]; written_total?: number }>(cfg, [img, { text: base }], ROWS);
        if (checkTwice && r.rows?.length) {
          setBusy(`${t('doubleChecking')} ${i + 1}/${list.length}`);
          const r2 = await askJson<{ rows: Record<string, unknown>[]; written_total?: number }>(cfg, [img, { text: [base,
            'Another reader made the rows below from this same photo. Check EVERY row against the photo, line by line:',
            'fix misread numbers (1/7, 3/8, 5/6, 0/6), sizes and quantities; add lines that were missed; remove anything not on the photo; make sure the instructions were followed.',
            'Return the full corrected list.', JSON.stringify(r.rows)].join('\n') }], ROWS);
          if (r2.rows?.length) r = { rows: r2.rows, written_total: r2.written_total || r.written_total };
        }
        const add = (r.rows ?? []).map(toRow).filter((x) => x.name);
        added += add.length;
        setRows((cur) => tidy([...cur, ...add]));
        const sum = add.reduce((a2, x) => a2 + (Number(x.qty) || 0), 0);
        if (r.written_total && Math.round(r.written_total) !== sum) notes.push(`${t('photo')} ${i + 1}: ${t('totalMismatch')} ${r.written_total} ≠ ${sum}`);
      } catch (e) { notes.push((e as Error).message); }
    }
    setBusy('');
    setMsg([`${t('rowsAdded')}: ${added}`, ...notes].join(' · '));
  }

  async function applyCommand() {
    if (!cfg?.gemini_key || !command.trim() || !rows.length) return;
    setBusy(t('arranging')); setMsg('');
    try {
      const r = await askJson<{ rows: Record<string, unknown>[] }>(cfg, [{ text: [
        'Here are stock rows for a clothing shop as JSON. Apply the owner\'s instructions to them exactly and return the full list.',
        'Change only what the instructions ask (they may set values, split a row into sizes, merge, delete or add rows). Keep every other value exactly as it is.', lists,
        order(command), JSON.stringify(rows)].join('\n') }], ROWS);
      if (r.rows?.length) { setRows(tidy(r.rows.map(toRow))); setMsg(`✓ ${t('commandDone')}`); }
    } catch (e) { setMsg((e as Error).message); }
    setBusy('');
  }

  async function speakCommand() {
    if (listening) { listening(); return; }
    const h = listen(vl); setListening(() => h.stop);
    try { const said = (await h.done).trim(); if (said) keepCommand(command ? `${command}. ${said}` : said); }
    catch (e) { setMsg((e as Error).message); }
    finally { setListening(null); }
  }

  async function speak() {
    if (listening) { listening(); return; }
    setMsg('');
    const h = listen(vl);
    setListening(() => h.stop);
    try {
      const said = (await h.done).trim();
      if (!said) { setMsg(t('didNotHear')); return; }
      setMsg(`“${said}”`);
      if (hasAi) {
        setBusy(t('looking'));
        const r = await askJson<{ rows: Record<string, unknown>[] }>(cfg!, [{ text: [
          `The shop owner said this (Tamil or English) while counting new stock: "${said}"`,
          'Turn it into stock rows (one per size/colour with its quantity). "SKU 1045" / "code 1045" / "kodu 1045" = sku (copy the number exactly, never make one up). "MRP 280" = MRP; "cost 130" or "vaangina vilai" = cost; "10 pieces" = qty. English product names.', lists,
        ].join('\n') + order(command) }], ROWS);
        setRows((cur) => tidy([...cur, ...(r.rows ?? []).map(toRow).filter((x) => x.name)]));
      } else setRows((cur) => tidy([...cur, rowFromSpeech(said)]));
    } catch (e) { setMsg((e as Error).message); }
    finally { setListening(null); setBusy(''); }
  }

  const keyOf = (r: QRow) => [r.sku, r.brand, r.name, r.size, r.colour].join('|').toLowerCase();
  const skuCount = new Map<string, number>(); rows.forEach((r) => { const k = r.sku.trim().toUpperCase(); if (k) skuCount.set(k, (skuCount.get(k) ?? 0) + 1); });
  const seen = new Map<string, number>(); rows.forEach((r) => seen.set(keyOf(r), (seen.get(keyOf(r)) ?? 0) + 1));
  const issues = rows.map((r) => [...rowIssues(r, categories, colours), ...((seen.get(keyOf(r)) ?? 0) > 1 ? ['twice' as const] : []),
    ...((seen.get(keyOf(r)) ?? 0) < 2 && (skuCount.get(r.sku.trim().toUpperCase()) ?? 0) > 1 ? ['skuTwice' as const] : [])]);
  const bad = issues.filter((x) => x.length).length;
  const issueText: Record<Issue | 'twice' | 'skuTwice', string> = { twice: t('issTwice'), skuTwice: t('issSkuTwice'), noSku: t('issNoSku'), noName: t('issNoName'), noCategory: t('issNoCategory'), noMrp: t('issNoMrp'), priceOverMrp: t('issPriceOverMrp'),
    costOverPrice: t('issCostOverPrice'), noQty: t('issNoQty'), newColour: t('issNewColour') };
  const set = (i: number, k: keyof QRow, v: string) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const head: Record<keyof QRow, string> = { brand: t('brand'), name: t('productName'), category: t('category'), size: t('size'), colour: t('colour'),
    sku: t('sku'), mrp: t('mrp'), price: t('sellingPrice'), cost: t('cost'), qty: t('qty') };

  return (
    <div className="card quick-entry">
      <h3>⚡ {t('quickStock')}</h3>
      <p className="small muted">{t('quickStockHelp')}</p>
      <div className="row gap wrap">
        <button className="btn primary" disabled={!!busy || !hasAi} onClick={() => setCam(true)} title={hasAi ? '' : t('aiNeedsKey')}>📸 {t('camera')}</button>
        <button className="btn" disabled={!!busy || !hasAi} onClick={() => file.current?.click()} title={hasAi ? '' : t('aiNeedsKey')}>🖼 {t('fromPhoto')}</button>
        <input ref={file} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => { if (e.target.files?.length) void fromPhotos([...e.target.files]); e.target.value = ''; }} />
        {speechSupported() && <>
          <button className={`btn ${listening ? 'warn listening' : ''}`} disabled={!!busy && !listening} onClick={speak}>🎤 {listening ? t('listening') : t('speakLine')}</button>
          <button className="btn ghost mini" onClick={() => setVl(vl === 'ta-IN' ? 'en-IN' : 'ta-IN')} title={t('voiceLanguage')}>{vl === 'ta-IN' ? 'த' : 'EN'}</button>
        </>}
        <button className="btn ghost" onClick={() => setRows((r) => [...r, emptyRow()])}>+ {t('emptyRow')}</button>
        {busy && <span className="small muted">{busy}</span>}
        {msg && !busy && <span className="small muted">{msg}</span>}
      </div>
      <div className="qe-command">
        <label className="small"><b>🗣 {t('yourCommand')}</b>
          <div className="row gap">
            <textarea rows={2} value={command} onChange={(e) => keepCommand(e.target.value)} placeholder={t('commandExample')} />
            {speechSupported() && <button className={`btn ghost ${listening ? 'listening' : ''}`} title={t('speakCommand')} onClick={speakCommand}>🎤</button>}
          </div></label>
        <div className="row gap wrap small">
          <label className="inline"><input type="checkbox" checked={checkTwice} onChange={(e) => setCheckTwice(e.target.checked)} style={{ width: 'auto' }} /> {t('readTwice')}</label>
          {rows.length > 0 && <button className="btn mini" disabled={!!busy || !hasAi || !command.trim()} onClick={applyCommand}>✨ {t('applyCommand')}</button>}
          {rows.length > 0 && <button className="btn ghost mini" onClick={() => setRows(tidy(rows))}>↕ {t('arrange')}</button>}
          {command && <button className="btn ghost mini" onClick={() => keepCommand('')}>{t('clearCommand')}</button>}
        </div>
      </div>
      {cam && <CameraSnap onDone={(fs) => void fromPhotos(fs)} onClose={() => setCam(false)} />}
      {!hasAi && <p className="small muted">{t('quickNoAi')} <a href="#/smart">{t('smartHelpers')}</a></p>}
      {rows.length > 0 && (<>
        {rows.some((r) => !r.sku.trim()) && (
          <form className="row gap small" onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget); const start = String(f.get('from') ?? '').trim();
            const m = start.match(/^(.*?)(\d+)$/); if (!m) return;
            let n = Number(m[2]); const w = m[2].length;
            setRows((rs) => rs.map((r) => (r.sku.trim() ? r : { ...r, sku: `${m[1]}${String(n++).padStart(w, '0')}` })));
          }}>
            {t('skuFillFrom')}<input name="from" className="tiny" inputMode="numeric" placeholder="1001" style={{ width: 90 }} />
            <button className="btn mini">{t('fill')}</button>
          </form>)}
        {rows.some((r) => !r.category) && (
          <label className="row gap small">{t('categoryForEmpty')}
            <select value="" onChange={(e) => { const v = e.target.value; if (v) setRows((rs) => rs.map((r) => (r.category ? r : { ...r, category: v }))); }} style={{ width: 'auto' }}>
              <option value="">—</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}</select>
          </label>)}
        <div className="scroll-x">
          <table className="list qe-grid">
            <thead><tr>{QCOLS.map((k) => <th key={k}>{head[k]}</th>)}<th /></tr></thead>
            <tbody>{rows.map((r, i) => { const is = issues[i]; return (
              <tr key={i} className={is.length ? 'qe-bad' : ''} title={is.map((x) => issueText[x]).join(' · ')}>{QCOLS.map((k) => (
                <td key={k}>{k === 'category'
                  ? <select value={r.category} onChange={(e) => set(i, k, e.target.value)} className={r.category ? '' : 'bad'}>
                      <option value="">—</option>{!categories.includes(r.category) && r.category && <option value={r.category}>{r.category} ?</option>}
                      {categories.map((c) => <option key={c} value={c}>{c}</option>)}</select>
                  : <input value={r[k]} list={k === 'colour' ? 'qe-colours' : undefined} inputMode={['mrp', 'price', 'cost', 'qty'].includes(k) ? 'decimal' : undefined}
                      className={`qe-${k}`} onChange={(e) => set(i, k, e.target.value)} placeholder={k === 'sku' ? t('skuYours') : ''} />}</td>))}
                <td className="nowrap">{is.length > 0 && <span className="pill warn" title={is.map((x) => issueText[x]).join(' · ')}>⚠ {is.length}</span>}
                  <button className="btn ghost mini" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>✕</button></td></tr>); })}</tbody>
          </table>
          <datalist id="qe-colours">{colours.map((c) => <option key={c} value={c} />)}</datalist>
        </div>
        <div className="row gap">
          <button className="btn primary" onClick={() => onCheck(tidy(rows))}>✓ {t('checkRows')} ({rows.length})</button>
          <span className="small">{rows.reduce((a, r) => a + (Number(r.qty) || 0), 0)} {t('pieces')}</span>
          {bad > 0 ? <span className="small warn-text">⚠ {bad} {t('rowsNeedLook')}: {[...new Set(issues.flat())].map((x) => issueText[x]).join(', ')}</span>
            : <span className="small ok-text">✓ {t('allRowsOk')}</span>}
          <button className="btn ghost" onClick={() => setRows([])}>{t('clearAll')}</button>
        </div>
      </>)}
    </div>
  );
}
