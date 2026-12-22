import { useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from '../lib/session';
import { supabase } from '../lib/supabase';
import { fetchAll } from '../lib/fetchAll';
import { useAiCfg } from '../lib/aiCfg';
import { askJson, fileToPart } from '../lib/ai';
import { photoPath, shrinkImage } from '../lib/image';
import { findCard, loadCards, type CardSetup } from '../lib/cards';
import { norm } from '../lib/aiMatch';
import type { CatalogueRow } from '../lib/catalogue';
import CameraSnap from './CameraSnap';

interface Target { key: string; product_id: string; colour_id: string | null; label: string; brand: string; card: string; ids?: string[] }
interface Shot { file: File; url: string; key: string; sure: 'high' | 'low' | 'none'; seen: string }

/** Garment photos → the right product and colour, automatically; you check, then save to the website photos. */
export default function PhotoSorter({ filter: initial }: { filter: string }) {
  const { t } = useSession();
  const { cfg } = useAiCfg();
  const [cat, setCat] = useState<CatalogueRow[]>([]);
  const [setup, setSetup] = useState<CardSetup | null>(null);
  const [filter, setFilter] = useState(initial);
  const [shots, setShots] = useState<Shot[]>([]);
  const [cam, setCam] = useState(false);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => { setFilter(initial); }, [initial]);
  useEffect(() => {
    void fetchAll<CatalogueRow>((a, b) => supabase.from('catalogue').select('*').eq('is_active', true).order('product_id').range(a, b)).then((r) => setCat(r.data));
    void loadCards().then(setSetup);
  }, []);

  // one target per product + colour, narrowed by the filter words
  const targets: Target[] = useMemo(() => {
    const words = norm(filter).split(' ').filter(Boolean);
    const m = new Map<string, Target>();
    const prices = new Map<string, Map<number, string[]>>();   // product|colour → price → items
    for (const r of cat) {
      const k = `${r.product_id}|${r.colour_id ?? ''}`; const g = prices.get(k) ?? new Map<number, string[]>();
      g.set(r.price_paise, [...(g.get(r.price_paise) ?? []), r.variant_id]); prices.set(k, g);
    }
    for (const r of cat) {
      const text = norm(`${r.brand ?? ''} ${r.product_name} ${r.category} ${r.colour ?? ''}`);
      if (words.length && !words.every((w) => text.includes(w))) continue;
      const key = `${r.product_id}|${r.colour_id ?? ''}`;
      if (m.has(key)) continue;
      const card = setup?.cards.find((c) => c.colour_id === r.colour_id && c.brand.toLowerCase() === (r.brand ?? '').toLowerCase())?.card_no
        ?? setup?.cards.find((c) => c.colour_id === r.colour_id && !c.brand)?.card_no ?? '';
      m.set(key, { key, product_id: r.product_id, colour_id: r.colour_id, brand: r.brand ?? '', card,
        label: `${r.brand ? `${r.brand} ` : ''}${r.product_name} · ${r.colour ?? t('noColour')}${card ? ` (${t('cardNo')} ${card})` : ''}` });
      const g = prices.get(key)!;
      if (g.size > 1) for (const [price, ids] of [...g].sort((a, b) => a[0] - b[0])) {
        const base = m.get(key)!;
        m.set(`${key}|${price}`, { ...base, key: `${key}|${price}`, ids, label: `${base.label} · ₹${price / 100}` });
      }
    }
    return [...m.values()].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  }, [cat, filter, setup, t]);

  async function sort(files: File[]) {
    setCam(false);
    if (!cfg?.gemini_key) return setMsg(t('aiNeedsKey'));
    if (!targets.length) return setMsg(t('noTargets'));
    const list = targets.slice(0, 250);
    const menu = list.map((x, i) => `${i + 1}. ${x.label}`).join('\n');
    for (const [i, f] of files.entries()) {
      setBusy(`${t('sortingPhoto')} ${i + 1}/${files.length}`);
      const url = URL.createObjectURL(f);
      try {
        const r = await askJson<{ choice: number; card_seen: string; sure: 'high' | 'low' | 'none'; seen: string }>(cfg, [await fileToPart(f, 1280), { text: [
          'Photo of a garment in a clothing shop (maybe with its tag or a colour-card number). Which ONE of these products + colours is it?', menu,
          'Look at the garment type and its main colour. If a tag or paper shows a colour card / shade number, copy it in card_seen.',
          'Some products are listed once per selling price (₹). Choose a line with a price only if that price can be read on a tag in the photo; otherwise choose the line without a price.',
          'choice = the list number, or 0 if none fits. sure = high only if garment type AND colour clearly match; low if unsure; none if 0. seen = 5–8 words of what you see.'].join('\n') }],
        { type: 'OBJECT', properties: { choice: { type: 'INTEGER' }, card_seen: { type: 'STRING' }, sure: { type: 'STRING', enum: ['high', 'low', 'none'] }, seen: { type: 'STRING' } }, required: ['choice', 'sure'] });
        let pick = r.choice > 0 && r.choice <= list.length ? list[r.choice - 1] : undefined;
        let sure = pick ? r.sure : 'none';
        // a card number on the tag decides the colour by fixed rule
        if (r.card_seen && setup) {
          const c = findCard(setup.cards, pick?.brand ?? '', r.card_seen);
          const byCard = c && list.filter((x) => !x.ids && x.colour_id === c.colour_id && (!pick || x.product_id === pick.product_id));
          if (byCard?.length === 1) { pick = byCard[0]; sure = 'high'; }
        }
        setShots((s) => [...s, { file: f, url, key: pick?.key ?? '', sure: sure as Shot['sure'], seen: [r.seen, r.card_seen && `${t('cardNo')} ${r.card_seen}`].filter(Boolean).join(' · ') }]);
      } catch (e) { setShots((s) => [...s, { file: f, url, key: '', sure: 'none', seen: (e as Error).message }]); }
    }
    setBusy('');
  }

  async function saveAll() {
    const ready = shots.filter((s) => s.key);
    if (!ready.length) return;
    setBusy(t('uploading'));
    const { data: have } = await supabase.from('product_photo').select('product_id,colour_id,design').eq('kind', 'photo');
    const top = new Map<string, number>();   // highest design number of each product
    const count = new Map<string, number>();
    for (const h of (have ?? []) as { product_id: string; colour_id: string | null; design: number | null }[]) { top.set(h.product_id, Math.max(top.get(h.product_id) ?? 0, h.design ?? 0)); const k = `${h.product_id}|${h.colour_id ?? ''}`; count.set(k, (count.get(k) ?? 0) + 1); }
    let ok = 0; const errs: string[] = [];
    for (const s of ready) {
      const tg = targets.find((x) => x.key === s.key); if (!tg) continue;
      try {
        const path = photoPath(`p/${tg.product_id}`);
        const up = await supabase.storage.from('shop').upload(path, await shrinkImage(s.file), { contentType: 'image/jpeg' });
        if (up.error) throw up.error;
        const n = count.get(s.key) ?? 0; count.set(s.key, n + 1);
        const design = tg.ids ? (top.get(tg.product_id) ?? 0) + 1 : null; if (design) top.set(tg.product_id, design);   // each photo at a price = a design
        const ins = await supabase.from('product_photo').insert({ product_id: tg.product_id, colour_id: tg.colour_id, path, sort_order: n, ...(tg.ids ? { variant_ids: tg.ids, design } : {}) });
        if (ins.error) throw ins.error;
        ok++;
      } catch (e) { errs.push((e as Error).message); }
    }
    setShots((ss) => ss.filter((s) => !s.key));
    setBusy(''); setMsg(`✓ ${t('photosSaved')}: ${ok}${errs.length ? ` · ⚠ ${errs[0]}` : ''}`);
  }

  const ready = shots.filter((s) => s.key).length;
  return (
    <div className="card photo-sorter">
      <h3>🖼 {t('productPhotos')}</h3>
      <p className="small muted">{t('productPhotosHelp')}</p>
      <div className="row gap wrap">
        <label className="small">{t('whichProducts')}
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Fly Feel Full Length" /></label>
        <span className="small muted">{targets.length} {t('productColours')}</span>
      </div>
      <div className="row gap wrap">
        <button className="btn primary" disabled={!!busy} onClick={() => setCam(true)}>📸 {t('camera')}</button>
        <button className="btn" disabled={!!busy} onClick={() => file.current?.click()}>🖼 {t('fromPhoto')}</button>
        <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => { const fs = e.target.files; if (fs?.length) void sort(Array.from(fs)); e.target.value = ''; }} />
        {busy && <span className="small muted">{busy}…</span>}
        {msg && !busy && <span className="small muted">{msg}</span>}
      </div>
      {cam && <CameraSnap onDone={(fs) => void sort(fs)} onClose={() => setCam(false)} />}
      {shots.length > 0 && (<>
        <div className="ps-grid">
          {shots.map((s, i) => (
            <div key={s.url} className={`ps-item ${s.key ? (s.sure === 'high' ? 'ok' : 'low') : 'none'}`}>
              <img src={s.url} alt="" />
              <select value={s.key} onChange={(e) => setShots((ss) => ss.map((x, j) => (j === i ? { ...x, key: e.target.value, sure: 'high' } : x)))}>
                <option value="">— {t('skipPhoto')} —</option>
                {targets.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
              </select>
              <span className="small muted">{s.key ? (s.sure === 'high' ? `✓ ${t('sureMatch')}` : `⚠ ${t('checkMatch')}`) : t('noMatch')}{s.seen ? ` · ${s.seen}` : ''}</span>
              <button className="btn ghost mini" onClick={() => setShots((ss) => ss.filter((_, j) => j !== i))}>✕</button>
            </div>))}
        </div>
        <button className="btn primary" disabled={!!busy || !ready} onClick={saveAll}>✓ {t('savePhotos')} ({ready})</button>
      </>)}
    </div>
  );
}
