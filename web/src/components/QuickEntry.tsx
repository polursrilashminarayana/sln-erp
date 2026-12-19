import { useRef, useState } from 'react';
import { useSession } from '../lib/session';
import { useAiCfg } from '../lib/aiCfg';
import { askJson, fileToPart } from '../lib/ai';
import { listen, speechSupported } from '../lib/voice';
import { QCOLS, emptyRow, rowFromSpeech, type QRow } from '../lib/quickEntry';

const ROW_SCHEMA = { type: 'OBJECT', properties: {
  brand: { type: 'STRING' }, name: { type: 'STRING', description: 'product name without brand, colour or size' },
  category: { type: 'STRING' }, size: { type: 'STRING' }, colour: { type: 'STRING' }, sku: { type: 'STRING', description: 'item / style code if written, else empty' },
  mrp: { type: 'NUMBER' }, price: { type: 'NUMBER', description: 'selling price if written, else 0' }, cost: { type: 'NUMBER', description: 'purchase cost if written, else 0' },
  qty: { type: 'NUMBER', description: 'pieces' } }, required: ['name', 'qty'] };
const ROWS = { type: 'OBJECT', properties: { rows: { type: 'ARRAY', items: ROW_SCHEMA } }, required: ['rows'] };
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
  const hasAi = !!cfg?.gemini_key;
  const lists = `Categories (copy exactly, choose the closest): ${categories.join(' | ')}\nColours: use the shop's colour names in Title Case (Rama Green, Bottle Green, Mehendi Green, Onion Pink, Peacock Blue, Arakku …); copy exactly if one of these fits: ${colours.slice(0, 200).join(', ')}`;

  async function fromPhotos(files: FileList) {
    if (!cfg?.gemini_key) return setMsg(t('aiNeedsKey'));
    setMsg('');
    for (const [i, f] of [...files].entries()) {
      setBusy(`${t('readingPhoto')} ${i + 1}/${files.length}`);
      try {
        const r = await askJson<{ rows: Record<string, unknown>[] }>(cfg, [await fileToPart(f, 2000), { text: [
          'This photo is from a clothing shop: a handwritten or printed stock list, a supplier bill, price tags, or garment labels.',
          'Make one row per item line with its quantity. If one line lists several sizes with separate quantities, make one row per size. Dozens → pieces (×12).',
          'Copy codes, MRP and prices exactly as written (rupees). Leave out totals, taxes and lines that are not items. Never invent items.', lists,
        ].join('\n') }], ROWS);
        const add = (r.rows ?? []).map(toRow).filter((x) => x.name && Number(x.qty) >= 0);
        setRows((cur) => [...cur, ...add]);
        setMsg(`${t('rowsAdded')}: ${add.length}`);
      } catch (e) { setMsg((e as Error).message); }
    }
    setBusy('');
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
          'Turn it into stock rows (one per size/colour with its quantity). "MRP 280" = MRP; "cost 130" or "vaangina vilai" = cost; "10 pieces" = qty. English product names.', lists,
        ].join('\n') }], ROWS);
        setRows((cur) => [...cur, ...(r.rows ?? []).map(toRow).filter((x) => x.name)]);
      } else setRows((cur) => [...cur, rowFromSpeech(said)]);
    } catch (e) { setMsg((e as Error).message); }
    finally { setListening(null); setBusy(''); }
  }

  const set = (i: number, k: keyof QRow, v: string) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const head: Record<keyof QRow, string> = { brand: t('brand'), name: t('productName'), category: t('category'), size: t('size'), colour: t('colour'),
    sku: `${t('sku')} (${t('auto')})`, mrp: t('mrp'), price: t('sellingPrice'), cost: t('cost'), qty: t('qty') };

  return (
    <div className="card quick-entry">
      <h3>⚡ {t('quickStock')}</h3>
      <p className="small muted">{t('quickStockHelp')}</p>
      <div className="row gap wrap">
        <button className="btn" disabled={!!busy || !hasAi} onClick={() => file.current?.click()} title={hasAi ? '' : t('aiNeedsKey')}>📷 {t('fromPhoto')}</button>
        <input ref={file} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => { if (e.target.files?.length) void fromPhotos(e.target.files); e.target.value = ''; }} />
        {speechSupported() && <>
          <button className={`btn ${listening ? 'warn listening' : ''}`} disabled={!!busy && !listening} onClick={speak}>🎤 {listening ? t('listening') : t('speakLine')}</button>
          <button className="btn ghost mini" onClick={() => setVl(vl === 'ta-IN' ? 'en-IN' : 'ta-IN')} title={t('voiceLanguage')}>{vl === 'ta-IN' ? 'த' : 'EN'}</button>
        </>}
        <button className="btn ghost" onClick={() => setRows((r) => [...r, emptyRow()])}>+ {t('emptyRow')}</button>
        {busy && <span className="small muted">{busy}</span>}
        {msg && !busy && <span className="small muted">{msg}</span>}
      </div>
      {!hasAi && <p className="small muted">{t('quickNoAi')} <a href="#/smart">{t('smartHelpers')}</a></p>}
      {rows.length > 0 && (<>
        {rows.some((r) => !r.category) && (
          <label className="row gap small">{t('categoryForEmpty')}
            <select value="" onChange={(e) => { const v = e.target.value; if (v) setRows((rs) => rs.map((r) => (r.category ? r : { ...r, category: v }))); }} style={{ width: 'auto' }}>
              <option value="">—</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}</select>
          </label>)}
        <div className="scroll-x">
          <table className="list qe-grid">
            <thead><tr>{QCOLS.map((k) => <th key={k}>{head[k]}</th>)}<th /></tr></thead>
            <tbody>{rows.map((r, i) => (
              <tr key={i}>{QCOLS.map((k) => (
                <td key={k}>{k === 'category'
                  ? <select value={r.category} onChange={(e) => set(i, k, e.target.value)} className={r.category ? '' : 'bad'}>
                      <option value="">—</option>{!categories.includes(r.category) && r.category && <option value={r.category}>{r.category} ?</option>}
                      {categories.map((c) => <option key={c} value={c}>{c}</option>)}</select>
                  : <input value={r[k]} list={k === 'colour' ? 'qe-colours' : undefined} inputMode={['mrp', 'price', 'cost', 'qty'].includes(k) ? 'decimal' : undefined}
                      className={`qe-${k}`} onChange={(e) => set(i, k, e.target.value)} placeholder={k === 'sku' ? t('auto') : ''} />}</td>))}
                <td><button className="btn ghost mini" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>✕</button></td></tr>))}</tbody>
          </table>
          <datalist id="qe-colours">{colours.map((c) => <option key={c} value={c} />)}</datalist>
        </div>
        <div className="row gap">
          <button className="btn primary" onClick={() => onCheck(rows)}>✓ {t('checkRows')} ({rows.length})</button>
          <button className="btn ghost" onClick={() => setRows([])}>{t('clearAll')}</button>
        </div>
      </>)}
    </div>
  );
}
