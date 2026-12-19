import { useEffect, useRef, useState } from 'react';
import { useSession } from '../lib/session';
import { supabase } from '../lib/supabase';
import { useAiCfg } from '../lib/aiCfg';
import { askJson, fileToPart } from '../lib/ai';
import { cleanCard, loadCards, type CardSetup } from '../lib/cards';
import { colourHex, titleCase } from '../lib/colourNames';

const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', '4XL', 'FREE'];
interface Line { card_no: string; colour: string }

/** Owner: a brand's colour cards (card no. → colour) and the fixed SKU rule (size prefix + card no.). */
export default function CardsPanel({ setup, onSaved }: { setup: CardSetup; onSaved: (s: CardSetup) => void }) {
  const { t } = useSession();
  const { cfg } = useAiCfg();
  const brands = [...new Set(setup.cards.map((c) => c.brand))];
  const [brand, setBrand] = useState(brands[0] ?? '');
  const [lines, setLines] = useState<Line[]>([]);
  const [on, setOn] = useState(setup.rule.on);
  const [prefixes, setPrefixes] = useState<Record<string, string>>(setup.rule.prefixes);
  const [extra, setExtra] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [brandList, setBrandList] = useState<string[]>([]);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => { void supabase.from('brand').select('name').order('name').then(({ data }) => setBrandList(((data ?? []) as { name: string }[]).map((b) => b.name))); }, []);
  useEffect(() => {
    setLines(setup.cards.filter((c) => c.brand.toLowerCase() === brand.trim().toLowerCase())
      .map((c) => ({ card_no: c.card_no, colour: setup.colourName[c.colour_id] ?? '' })));
  }, [brand, setup]);

  async function readChart(f: File) {
    if (!cfg?.gemini_key) return setMsg(t('aiNeedsKey'));
    setBusy(true); setMsg(t('readingPhoto'));
    try {
      const r = await askJson<{ cards: { card_no: string; colour: string }[] }>(cfg, [await fileToPart(f, 2000), { text: [
        'This is a garment brand\'s colour / shade card (or a written list of card numbers and colours).',
        'List every card with its number exactly as printed and its colour name. Use the names an Indian textile shop uses, in Title Case (Rama Green, Bottle Green, Onion Pink, Peacock Blue, Mehendi Green, Wine, Arakku …).',
        'If a colour name is printed, copy it; otherwise name the colour you see. Never skip or invent numbers.'].join('\n') }],
      { type: 'OBJECT', properties: { cards: { type: 'ARRAY', items: { type: 'OBJECT', properties: { card_no: { type: 'STRING' }, colour: { type: 'STRING' } }, required: ['card_no', 'colour'] } } }, required: ['cards'] });
      const have = new Set(lines.map((l) => cleanCard(l.card_no)));
      const add = (r.cards ?? []).filter((c) => c.card_no && !have.has(cleanCard(c.card_no))).map((c) => ({ card_no: cleanCard(c.card_no), colour: titleCase(c.colour) }));
      setLines((l) => [...l, ...add]); setMsg(`${t('rowsAdded')}: ${add.length} — ${t('checkThenSave')}`);
    } catch (e) { setMsg((e as Error).message); }
    setBusy(false);
  }

  async function save() {
    setBusy(true); setMsg('');
    try {
      const keep = lines.filter((l) => cleanCard(l.card_no) && l.colour.trim());
      const dup = keep.map((l) => cleanCard(l.card_no)).find((c, i, a) => a.indexOf(c) !== i);
      if (dup) throw new Error(`${t('cardTwice')}: ${dup}`);
      // colours: use yours, create missing ones with their swatch
      const { data: cols } = await supabase.from('colour').select('id,name');
      const byName = new Map(((cols ?? []) as { id: string; name: string }[]).map((c) => [c.name.toLowerCase(), c.id]));
      const missing = [...new Set(keep.map((l) => titleCase(l.colour)).filter((n) => !byName.has(n.toLowerCase())))];
      if (missing.length) {
        const { data, error } = await supabase.from('colour').insert(missing.map((n) => ({ name: n, hex: colourHex(n) ?? '#cccccc' }))).select('id,name');
        if (error) throw error;
        for (const c of (data ?? []) as { id: string; name: string }[]) byName.set(c.name.toLowerCase(), c.id);
      }
      const b = brand.trim();
      const del = await supabase.from('colour_card').delete().eq('brand', b);
      if (del.error) throw del.error;
      if (keep.length) {
        const ins = await supabase.from('colour_card').insert(keep.map((l) => ({ brand: b, card_no: cleanCard(l.card_no), colour_id: byName.get(titleCase(l.colour).toLowerCase())! })));
        if (ins.error) throw ins.error;
      }
      const clean = Object.fromEntries(Object.entries(prefixes).filter(([, v]) => v !== '').map(([k, v]) => [k.toUpperCase(), v.trim()]));
      const st = await supabase.from('setting').update({ value: { on, prefixes: clean } }).eq('key', 'sku_rule');
      if (st.error) throw st.error;
      onSaved(await loadCards()); setMsg(t('saved'));
    } catch (e) { setMsg((e as Error).message); }
    setBusy(false);
  }

  const sizes = [...new Set([...SIZES, ...Object.keys(prefixes)])];
  const example = Object.entries(prefixes).filter(([, v]) => v !== '').slice(0, 3).map(([s, p]) => `${s} → ${p}54`).join(', ');
  return (
    <div className="cards-panel">
      <h4>🔢 {t('skuRule')}</h4>
      <label className="inline small"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} style={{ width: 'auto' }} /> {t('skuRuleOn')}</label>
      <div className="row gap wrap small">
        {sizes.map((s) => <label key={s} className="inline">{s}<input className="tiny" value={prefixes[s] ?? ''} placeholder="—" onChange={(e) => setPrefixes({ ...prefixes, [s]: e.target.value.trim() })} style={{ width: 60 }} /></label>)}
        <input className="tiny" placeholder={t('otherSize')} value={extra} onChange={(e) => setExtra(e.target.value.toUpperCase())} style={{ width: 90 }} />
        <button className="btn ghost mini" disabled={!extra} onClick={() => { setPrefixes({ ...prefixes, [extra]: '' }); setExtra(''); }}>+</button>
      </div>
      {example && <p className="small muted">{t('example')}: {t('cardNo')} 54 → {example}</p>}

      <h4>🎨 {t('colourCards')}</h4>
      <div className="row gap wrap">
        <label className="small">{t('brand')}
          <input list="cp-brands" value={brand} onChange={(e) => setBrand(e.target.value)} placeholder={t('anyBrand')} />
          <datalist id="cp-brands">{[...new Set([...brands, ...brandList])].filter(Boolean).map((b) => <option key={b} value={b} />)}</datalist>
        </label>
        <button className="btn" disabled={busy} onClick={() => file.current?.click()}>📷 {t('readChart')}</button>
        <input ref={file} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void readChart(f); e.target.value = ''; }} />
      </div>
      <table className="list compact">
        <thead><tr><th>{t('cardNo')}</th><th>{t('colour')}</th><th /></tr></thead>
        <tbody>{lines.map((l, i) => (
          <tr key={i}>
            <td><input className="tiny" value={l.card_no} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, card_no: e.target.value } : x)))} style={{ width: 80 }} /></td>
            <td><span className="dot" style={{ background: colourHex(l.colour) ?? '#ccc' }} />
              <input list="qe-colours" value={l.colour} onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, colour: e.target.value } : x)))} /></td>
            <td><button className="btn ghost mini" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>✕</button></td>
          </tr>))}</tbody>
      </table>
      <div className="row gap wrap">
        <button className="btn ghost mini" onClick={() => setLines((l) => [...l, { card_no: '', colour: '' }])}>+ {t('addCard')}</button>
        <button className="btn primary" disabled={busy} onClick={save}>{t('save')}</button>
        {msg && <span className="small muted">{msg}</span>}
      </div>
      <p className="small muted">{t('cardsHelp')}</p>
    </div>
  );
}
