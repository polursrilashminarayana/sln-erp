import { useEffect, useRef, useState } from 'react';
import { useSession } from '../lib/session';
import { useAiCfg } from '../lib/aiCfg';
import { askJson, fileToPart, type Part } from '../lib/ai';
import { listen, speechSupported } from '../lib/voice';
import { QCOLS, emptyRow, rowFromSpeech, rowIssues, tidyRows, type Issue, type QRow } from '../lib/quickEntry';
import { applyCards, cardIssues, loadCards, type CardIssue, type CardSetup } from '../lib/cards';
import CameraSnap from './CameraSnap';
import CardsPanel from './CardsPanel';

const ROW_SCHEMA = { type: 'OBJECT', properties: {
  brand: { type: 'STRING' }, name: { type: 'STRING', description: 'product name without brand, colour or size' },
  category: { type: 'STRING' }, size: { type: 'STRING' },
  card: { type: 'STRING', description: 'colour card / shade number if written or said, else empty' },
  colour: { type: 'STRING' }, sku: { type: 'STRING', description: 'the SKU / item code exactly as written or said, else empty — never make one up' },
  mrp: { type: 'NUMBER' }, price: { type: 'NUMBER', description: 'selling price if known, else 0' }, cost: { type: 'NUMBER', description: 'purchase cost if known, else 0' },
  qty: { type: 'NUMBER', description: 'pieces' } }, required: ['name', 'qty'] };
const CHAT = { type: 'OBJECT', properties: {
  reply: { type: 'STRING', description: 'short answer to the owner in their language: what you did, and any doubt or question' },
  changed: { type: 'BOOLEAN', description: 'true if the rows list changed' },
  rows: { type: 'ARRAY', items: ROW_SCHEMA, description: 'the FULL rows list after your change (all rows, not only new ones)' },
  written_total: { type: 'NUMBER', description: 'total pieces if a total is written on the attached paper/bill, else 0' } }, required: ['reply', 'changed', 'rows'] };
type ChatAnswer = { reply: string; changed: boolean; rows: Record<string, unknown>[]; written_total?: number };

const toRow = (x: Record<string, unknown>): QRow => {
  const s = (v: unknown) => (v == null || v === 0 ? '' : String(v).trim());
  return { brand: s(x.brand), name: s(x.name), category: s(x.category), size: s(x.size).toUpperCase(), card: s(x.card).toUpperCase(), colour: s(x.colour), sku: s(x.sku).toUpperCase(),
    mrp: s(x.mrp), price: s(x.price), cost: s(x.cost), qty: String(Math.max(0, Math.round(Number(x.qty) || 0))) };
};
interface Msg { who: 'you' | 'ai'; text: string; pics?: string[] }
const SYSTEM = [
  'You are the stock-entry assistant inside a clothing shop\'s billing software (Sri Lashmi Narayana Silks & Readymades, Tamil Nadu).',
  'The owner talks to you in Tamil, English or Tanglish, may send photos of notes, bills, price tags, labels or garments, and you keep a list of stock rows (one row per product + size + colour, with quantity).',
  'Work like a careful, friendly human assistant: do exactly what is asked, nothing more. Read photos line by line. One line with several sizes = one row per size. Dozens → pieces (×12).',
  'Never invent items, SKUs, prices or card numbers. If something is unclear or missing, keep the rest, leave that value empty and ASK one short question in "reply".',
  'Always return the FULL rows list (every row, changed or not) in "rows". Keep values you were not asked to change exactly as they are.',
  'In "reply" say briefly what you did (e.g. "Added 9 rows from the photo: cards 54, 12, 31 — 24 pieces.") in the owner\'s language. Do not repeat the whole table.',
].join('\n');

/** Bulk stock: chat with the AI (type, speak, photos), fixed card/SKU rules, an editable grid, and checks. */
export default function QuickEntry({ categories, colours, onCheck, onAddCategory }: { categories: string[]; colours: string[]; onCheck: (rows: QRow[]) => void; onAddCategory?: () => void }) {
  const { t, lang, isOwner } = useSession();
  const { cfg } = useAiCfg();
  const [rows, setRows] = useState<QRow[]>([]);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [chat, setChat] = useState<Msg[]>([]);
  const [draft, setDraft] = useState('');
  const [pics, setPics] = useState<File[]>([]);
  const [listening, setListening] = useState<null | (() => void)>(null);
  const [vl, setVl] = useState<'ta-IN' | 'en-IN'>(lang === 'ta' ? 'ta-IN' : 'en-IN');
  const [command, setCommand] = useState(() => localStorage.getItem('sln.qeCommand') ?? '');
  const [cam, setCam] = useState(false);
  const [checkTwice, setCheckTwice] = useState(true);
  const [setup, setSetup] = useState<CardSetup | null>(null);
  const [showCards, setShowCards] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const chatEnd = useRef<HTMLDivElement>(null);
  const hasAi = !!cfg?.gemini_key;

  useEffect(() => { void loadCards().then(setSetup); }, []);
  useEffect(() => { const box = chatEnd.current?.parentElement; if (box) box.scrollTop = box.scrollHeight; }, [chat, busy]);
  const keepCommand = (v: string) => { setCommand(v); try { localStorage.setItem('sln.qeCommand', v); } catch { /* */ } };
  const tidy = (rs: QRow[], s = setup) => tidyRows(applyCards(rs, s), categories, colours);

  function context(): string {
    const cardTxt = setup?.cards.length
      ? `Colour cards (brand · card no → colour). Put the card number in "card"; the app fills the colour${setup.rule.on ? ' and the SKU' : ''} from it:\n${setup.cards.slice(0, 300).map((c) => `${c.brand || 'any brand'} · ${c.card_no} → ${setup.colourName[c.colour_id] ?? '?'}`).join('\n')}`
      : 'No colour cards saved. If a card/shade number is written, put it in "card".';
    const rule = setup?.rule.on ? `SKU rule (the app applies it — leave sku empty when a card number is present): SKU = size prefix + card number, prefixes ${JSON.stringify(setup.rule.prefixes)}.` : '';
    return [
      `Categories (copy exactly, choose the closest): ${categories.join(' | ')}`,
      `Colours: use the shop's colour names in Title Case (Rama Green, Bottle Green, Mehendi Green, Onion Pink, Peacock Blue …); copy exactly if one fits: ${colours.slice(0, 200).join(', ')}`,
      cardTxt, rule,
      command.trim() ? `OWNER'S STANDING INSTRUCTIONS — always follow exactly, they override what is written: ${command.trim()}` : '',
    ].filter(Boolean).join('\n');
  }

  async function send(text: string, files: File[]) {
    if (!text.trim() && !files.length) return;
    const you: Msg = { who: 'you', text: text.trim() || t('readThesePhotos'), pics: files.map((f) => URL.createObjectURL(f)) };
    setChat((c) => [...c, you]); setDraft(''); setPics([]); setMsg('');
    if (!cfg?.gemini_key) {
      if (text.trim()) setRows((cur) => tidy([...cur, rowFromSpeech(text)]));
      setChat((c) => [...c, { who: 'ai', text: t('quickNoAiChat') }]); return;
    }
    try {
      setBusy(files.length ? t('readingPhoto') : t('thinking'));
      const imgs: Part[] = [];
      for (const f of files) imgs.push(await fileToPart(f, 2000));
      const history = [...chat, you].slice(-10).map((m) => `${m.who === 'you' ? 'OWNER' : 'YOU'}: ${m.text}`).join('\n');
      const ask = [context(), '', 'Current rows (JSON):', JSON.stringify(rows), '', 'Conversation so far:', history,
        files.length ? `\n${files.length} photo(s) attached with the owner's last message.` : ''].join('\n');
      let r = await askJson<ChatAnswer>(cfg, [...imgs, { text: ask }], CHAT, SYSTEM);
      if (files.length && checkTwice && r.rows?.length) {
        setBusy(t('doubleChecking'));
        const r2 = await askJson<ChatAnswer>(cfg, [...imgs, { text: [ask, '',
          'Another assistant produced this answer from the same photo(s). Check EVERY row against the photos line by line: fix misread numbers (1/7, 3/8, 5/6, 0/6), sizes, card numbers and quantities; add lines that were missed; remove anything not on the photo or not asked; make sure the instructions were followed. Return the corrected full answer.',
          JSON.stringify(r)].join('\n') }], CHAT, SYSTEM);
        if (r2.rows?.length) r = { ...r2, written_total: r2.written_total || r.written_total };
      }
      let reply = r.reply || '✓';
      if (r.changed && Array.isArray(r.rows)) {
        const next = tidy(r.rows.map(toRow).filter((x) => x.name || x.sku));
        const added = next.reduce((a, x) => a + (Number(x.qty) || 0), 0) - rows.reduce((a, x) => a + (Number(x.qty) || 0), 0);
        if (files.length && r.written_total && Math.round(r.written_total) !== added) reply += `\n⚠ ${t('totalMismatch')} ${r.written_total} ≠ ${added}`;
        setRows(next);
      }
      setChat((c) => [...c, { who: 'ai', text: reply }]);
    } catch (e) { setChat((c) => [...c, { who: 'ai', text: `⚠ ${(e as Error).message}` }]); }
    finally { setBusy(''); }
  }

  async function speak(into: 'chat' | 'command') {
    if (listening) { listening(); return; }
    const h = listen(vl); setListening(() => h.stop);
    try {
      const said = (await h.done).trim();
      if (!said) { setMsg(t('didNotHear')); return; }
      if (into === 'command') keepCommand(command ? `${command}. ${said}` : said);
      else { setListening(null); await send(said, pics); }
    } catch (e) { setMsg((e as Error).message); }
    finally { setListening(null); }
  }

  const keyOf = (r: QRow) => [r.sku, r.brand, r.name, r.size, r.colour].join('|').toLowerCase();
  const skuCount = new Map<string, number>(); rows.forEach((r) => { const k = r.sku.trim().toUpperCase(); if (k) skuCount.set(k, (skuCount.get(k) ?? 0) + 1); });
  const seen = new Map<string, number>(); rows.forEach((r) => seen.set(keyOf(r), (seen.get(keyOf(r)) ?? 0) + 1));
  const issues = rows.map((r) => [...rowIssues(r, categories, colours), ...cardIssues(r, setup), ...((seen.get(keyOf(r)) ?? 0) > 1 ? ['twice' as const] : []),
    ...((seen.get(keyOf(r)) ?? 0) < 2 && (skuCount.get(r.sku.trim().toUpperCase()) ?? 0) > 1 ? ['skuTwice' as const] : [])]);
  const bad = issues.filter((x) => x.length).length;
  const issueText: Record<Issue | CardIssue | 'twice' | 'skuTwice', string> = { twice: t('issTwice'), skuTwice: t('issSkuTwice'), noSku: t('issNoSku'), noName: t('issNoName'),
    noCategory: t('issNoCategory'), noMrp: t('issNoMrp'), priceOverMrp: t('issPriceOverMrp'), costOverPrice: t('issCostOverPrice'), noQty: t('issNoQty'),
    newColour: t('issNewColour'), unknownCard: t('issUnknownCard'), noPrefix: t('issNoPrefix') };
  const set = (i: number, k: keyof QRow, v: string) => setRows((rs) => rs.map((r, j) => {
    if (j !== i) return r;
    const n = { ...r, [k]: v };
    return k === 'card' || k === 'size' || k === 'brand' ? applyCards([n], setup)[0] : n;
  }));
  const head: Record<keyof QRow, string> = { brand: t('brand'), name: t('productName'), category: t('category'), size: t('size'), card: t('cardNo'), colour: t('colour'),
    sku: t('sku'), mrp: t('mrp'), price: t('sellingPrice'), cost: t('cost'), qty: t('qty') };

  return (
    <div className="card quick-entry">
      <div className="row between wrap">
        <h3>⚡ {t('quickStock')}</h3>
        {isOwner && <button className="btn ghost mini" onClick={() => setShowCards(!showCards)}>🎨 {t('cardsAndSku')}{setup?.rule.on ? ' ✓' : ''} ({setup?.cards.length ?? 0})</button>}
      </div>
      {showCards && setup && <CardsPanel setup={setup} onSaved={(s) => { setSetup(s); setRows((rs) => tidy(rs, s)); }} />}

      <div className="qe-chat">
        <div className="qe-msgs">
          {chat.length === 0 && <div className="qe-msg ai"><p>{t('chatHello')}</p></div>}
          {chat.map((m, i) => (
            <div key={i} className={`qe-msg ${m.who}`}>
              {m.pics?.length ? <div className="qe-pics">{m.pics.map((u) => <img key={u} src={u} alt="" />)}</div> : null}
              <p>{m.text}</p>
            </div>))}
          {busy && <div className="qe-msg ai"><p className="muted">{busy}…</p></div>}
          <div ref={chatEnd} />
        </div>
        {pics.length > 0 && <div className="qe-pics pending">{pics.map((f, i) => <span key={i}><img src={URL.createObjectURL(f)} alt="" />
          <button className="btn ghost mini" onClick={() => setPics((p) => p.filter((_, j) => j !== i))}>✕</button></span>)}</div>}
        <div className="qe-input">
          <button className="btn ghost" title={t('camera')} disabled={!!busy} onClick={() => setCam(true)}>📸</button>
          <button className="btn ghost" title={t('fromPhoto')} disabled={!!busy} onClick={() => file.current?.click()}>🖼</button>
          <input ref={file} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => { const fs = e.target.files; if (fs?.length) setPics((p) => [...p, ...Array.from(fs)]); e.target.value = ''; }} />
          <textarea rows={2} value={draft} disabled={!!busy} placeholder={t('chatPlaceholder')} onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(draft, pics); } }} />
          {speechSupported() && <>
            <button className={`btn ghost ${listening ? 'listening' : ''}`} title={t('speakLine')} disabled={!!busy && !listening} onClick={() => speak('chat')}>🎤</button>
            <button className="btn ghost mini" onClick={() => setVl(vl === 'ta-IN' ? 'en-IN' : 'ta-IN')} title={t('voiceLanguage')}>{vl === 'ta-IN' ? 'த' : 'EN'}</button>
          </>}
          <button className="btn primary" disabled={!!busy || (!draft.trim() && !pics.length)} onClick={() => void send(draft, pics)}>➤</button>
        </div>
        {!hasAi && <p className="small muted">{t('quickNoAi')} <a href="#/smart">{t('smartHelpers')}</a></p>}
      </div>
      {cam && <CameraSnap onDone={(fs) => { setCam(false); void send(draft, [...pics, ...fs]); }} onClose={() => setCam(false)} />}

      <details className="qe-command" open={!!command}>
        <summary className="small"><b>📌 {t('yourCommand')}</b></summary>
        <div className="row gap">
          <textarea rows={3} value={command} onChange={(e) => keepCommand(e.target.value)} placeholder={t('commandExample')} />
          {speechSupported() && <button className="btn ghost" title={t('speakCommand')} onClick={() => speak('command')}>🎤</button>}
        </div>
        <label className="inline small"><input type="checkbox" checked={checkTwice} onChange={(e) => setCheckTwice(e.target.checked)} style={{ width: 'auto' }} /> {t('readTwice')}</label>
      </details>

      <div className="row gap wrap">
        <button className="btn ghost mini" onClick={() => setRows((r) => [...r, emptyRow()])}>+ {t('emptyRow')}</button>
        {rows.length > 0 && <button className="btn ghost mini" onClick={() => setRows(tidy(rows))}>↕ {t('arrange')}</button>}
        {msg && <span className="small muted">{msg}</span>}
      </div>

      {rows.length > 0 && (<>
        {rows.some((r) => !r.sku.trim()) && (
          <form className="row gap small" onSubmit={(e) => {
            e.preventDefault();
            const start = String(new FormData(e.currentTarget).get('from') ?? '').trim();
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
            {onAddCategory && <button type="button" className="btn ghost mini" onClick={onAddCategory}>{t('addCategoryBtn')}</button>}
          </label>)}
        <div className="scroll-x">
          <table className="list qe-grid">
            <thead><tr>{QCOLS.map((k) => <th key={k}>{head[k]}</th>)}<th /></tr></thead>
            <tbody>{rows.map((r, i) => { const is = issues[i]; return (
              <tr key={i} className={is.length ? 'qe-bad' : ''} title={is.map((x) => issueText[x]).join(' · ')}>{QCOLS.map((k) => (
                <td key={k}>{k === 'category'
                  ? <select value={r.category} onChange={(e) => (e.target.value === '+' ? onAddCategory?.() : set(i, k, e.target.value))} className={r.category && categories.includes(r.category) ? '' : 'bad'}>
                      <option value="">—</option>{!categories.includes(r.category) && r.category && <option value={r.category}>{r.category} ?</option>}
                      {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                      {onAddCategory && <option value="+">{t('addCategoryBtn')}</option>}</select>
                  : <input value={r[k]} list={k === 'colour' ? 'qe-colours' : undefined} inputMode={['mrp', 'price', 'cost', 'qty'].includes(k) ? 'decimal' : undefined}
                      className={`qe-${k}`} onChange={(e) => set(i, k, e.target.value)} placeholder={k === 'sku' ? t('skuYours') : ''} />}</td>))}
                <td className="nowrap">{is.length > 0 && <span className="pill warn" title={is.map((x) => issueText[x]).join(' · ')}>⚠ {is.length}</span>}
                  <button className="btn ghost mini" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>✕</button></td></tr>); })}</tbody>
          </table>
          <datalist id="qe-colours">{colours.map((c) => <option key={c} value={c} />)}</datalist>
        </div>
        <div className="row gap wrap">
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
