// Owner: the rich home page of the website — sliding banner, collections (women, men, kids…), WhatsApp form and shop story.
import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { photoPath, shopImageUrl, shrinkImage } from '../lib/image';
import { BUILT_IN, RICH, richOf, type RichCfg, type RichItem, type RichSlide, type Txt } from '../boutique/richCfg';

const src = (p: string) => (p.startsWith('rich:') ? `${import.meta.env.BASE_URL}rich/${p.slice(5)}.webp` : shopImageUrl(p));
const newId = () => `n${Date.now().toString(36)}`;
/** Moves one entry up or down. */
const moved = <T,>(list: T[], i: number, d: number): T[] => { const a = [...list]; const j = i + d; if (j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a; };

export default function HomeLook() {
  const { t } = useSession();
  const [cfg, setCfg] = useState<RichCfg | null>(null);
  const [places, setPlaces] = useState<[string, string][]>([]);
  const [replaced, setReplaced] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    void supabase.from('setting').select('key,value').in('key', ['site_extra', 'site']).then(({ data, error }) => {
      if (error) { setMsg(error.message); return; }
      const get = (k: string) => (data as { key: string; value: Record<string, unknown> }[] | null)?.find((r) => r.key === k)?.value ?? {};
      const extra = get('site_extra') as { rich?: Partial<RichCfg>; hero?: { on?: boolean; title?: string } }, site = get('site') as { banners?: unknown[] };
      setCfg(richOf(extra.rich)); setReplaced(!!site.banners?.length || !!(extra.hero?.on && extra.hero.title));
    });
    void supabase.rpc('shop_catalogue').then(({ data }) => {
      const p = (data as { group: string; category: string }[] | null) ?? [];
      setPlaces([...[...new Set(p.map((x) => x.group))].map((g): [string, string] => [`#/c/${encodeURIComponent(g)}`, g]), ...[...new Set(p.map((x) => x.category))].map((c): [string, string] => [`#/k/${encodeURIComponent(c)}`, `› ${c}`])]);
    });
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const stay = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    addEventListener('beforeunload', stay); return () => removeEventListener('beforeunload', stay);
  }, [dirty]);
  if (!cfg) return <p className="muted">{msg || t('loading')}</p>;

  const put = (v: Partial<RichCfg>) => { setCfg({ ...cfg, ...v }); setDirty(true); setMsg(''); };
  const slides = (v: RichSlide[]) => put({ banner: { ...cfg.banner, slides: v } }), items = (v: RichItem[]) => put({ collections: { ...cfg.collections, items: v } });
  async function save() {
    setBusy(true);
    // read again just before saving, so changes made on the other website tabs are kept
    const now = await supabase.from('setting').select('value').eq('key', 'site_extra').maybeSingle();
    const error = now.error ?? (await supabase.from('setting').upsert({ key: 'site_extra', value: { ...((now.data as { value: object } | null)?.value ?? {}), rich: cfg }, owner_only: false })).error;
    setBusy(false); if (!error) setDirty(false); setMsg(error ? error.message : t('savedLive'));
  }

  const words = (label: string, v: Txt, on: (v: Txt) => void, long = false) => {
    const f = (k: 'en' | 'ta') => ({ value: v[k] ?? '', maxLength: long ? 400 : 60, 'aria-label': `${label} ${k === 'en' ? 'English' : 'தமிழ்'}`, placeholder: k === 'en' ? 'English' : 'தமிழ்', onChange: (e: { target: { value: string } }) => on({ ...v, [k]: e.target.value }) });
    return <div className="hl-words"><b>{label}</b>{long ? <><textarea rows={3} {...f('en')} /><textarea rows={3} {...f('ta')} /></> : <><input {...f('en')} /><input {...f('ta')} /></>}</div>;
  };
  const link = (v: string, on: (v: string) => void, auto = false) => {
    const all: [string, string][] = [...(auto ? [['auto', t('hlAuto')] as [string, string]] : []), ['ask', t('hlAskLink')], ['#/all', t('hlAll')], ['#/new', t('hlNew')], ['#/sale', t('hlSale')], ...places];
    return <label className="hl-link"><b>{t('hlGoes')}</b><select value={v} onChange={(e) => on(e.target.value)}>{!all.some(([k]) => k === v) && <option value={v}>{decodeURI(v)}</option>}{all.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>;
  };
  const photo = (v: string, on: (v: string) => void) => <PhotoPick value={v} onChange={on} onBusy={setBusy} onError={setMsg} />;
  const tools = (i: number, n: number, on: boolean, toggle: () => void, move: (d: number) => void, remove: () => void) => (
    <div className="row gap wrap hl-tools"><label className="row"><input type="checkbox" checked={on} onChange={toggle} /> {t('hlShow')}</label>
      <button className="btn ghost mini" disabled={!i} aria-label={t('hlUp')} onClick={() => move(-1)}>↑</button><button className="btn ghost mini" disabled={i === n - 1} aria-label={t('hlDown')} onClick={() => move(1)}>↓</button>
      <button className="btn ghost mini" onClick={remove}>✕ {t('hlRemove')}</button></div>);
  const title = (label: string, on: boolean, toggle: () => void) => <div className="row gap wrap"><h3 className="grow">{label}</h3><label className="row"><input type="checkbox" checked={on} onChange={toggle} /> <b>{t('hlShowPart')}</b></label></div>;
  const { banner: b, collections: c, ask: a, story: st } = cfg;

  return (
    <div className="hl">
      <p className="muted">{t('hlHelp')}</p>
      <div className="card">
        {title(t('hlBanner'), b.on, () => put({ banner: { ...b, on: !b.on } }))}
        {replaced && <p className="warn-text">⚠ {t('hlReplaced')}</p>}
        {b.slides.map((x, i) => { const upd = (v: Partial<RichSlide>) => slides(b.slides.map((y) => (y.id === x.id ? { ...y, ...v } : y))); return (
          <div key={x.id} className={`hl-item ${x.on ? '' : 'off'}`}>{photo(x.photo, (v) => upd({ photo: v }))}<div className="grow">
            {words(t('hlLine1'), x.a, (v) => upd({ a: v }))}{words(t('hlLine2'), x.b, (v) => upd({ b: v }))}{words(t('hlText'), x.text, (v) => upd({ text: v }), true)}{words(t('hlButton'), x.button, (v) => upd({ button: v }))}
            {link(x.link, (v) => upd({ link: v }))}<label className="row"><input type="checkbox" checked={x.ask} onChange={() => upd({ ask: !x.ask })} /> {t('hlAskBtn')}</label>
            {tools(i, b.slides.length, x.on, () => upd({ on: !x.on }), (d) => slides(moved(b.slides, i, d)), () => slides(b.slides.filter((y) => y.id !== x.id)))}</div></div>); })}
        <button className="btn mini" onClick={() => slides([...b.slides, { id: newId(), on: true, photo: 'rich:silk', a: { en: 'New slide' }, b: { en: '' }, text: { en: '' }, button: { en: 'Shop online', ta: 'ஆன்லைனில் வாங்க' }, link: '#/all', ask: false }])}>＋ {t('hlAddSlide')}</button>
      </div>
      <div className="card">
        {title(t('hlCollections'), c.on, () => put({ collections: { ...c, on: !c.on } }))}
        <p className="small muted">{t('hlCollectionsHelp')}</p>
        {words(t('hlHeading'), c.title, (v) => put({ collections: { ...c, title: v } }))}
        <div className="hl-grid">{c.items.map((x, i) => { const upd = (v: Partial<RichItem>) => items(c.items.map((y) => (y.id === x.id ? { ...y, ...v } : y))); return (
          <div key={x.id} className={`hl-item ${x.on ? '' : 'off'}`}>{photo(x.photo, (v) => upd({ photo: v }))}<div className="grow">
            {words(t('hlName'), x.name, (v) => upd({ name: v }))}{link(x.link, (v) => upd({ link: v }), true)}
            {tools(i, c.items.length, x.on, () => upd({ on: !x.on }), (d) => items(moved(c.items, i, d)), () => items(c.items.filter((y) => y.id !== x.id)))}</div></div>); })}</div>
        <button className="btn mini" onClick={() => items([...c.items, { id: newId(), on: true, photo: 'rich:c3', name: { en: 'New collection' }, link: 'auto' }])}>＋ {t('hlAddCollection')}</button>
      </div>
      <div className="card">
        {title(t('hlAsk'), a.on, () => put({ ask: { ...a, on: !a.on } }))}
        {words(t('hlLine1'), a.a, (v) => put({ ask: { ...a, a: v } }))}{words(t('hlLine2'), a.b, (v) => put({ ask: { ...a, b: v } }))}{words(t('hlText'), a.text, (v) => put({ ask: { ...a, text: v } }), true)}
      </div>
      <div className="card">
        {title(t('hlStory'), st.on, () => put({ story: { ...st, on: !st.on } }))}
        <p className="small muted">{t('hlStoryHelp')}</p>
        <div className="hl-item">{photo(st.photo, (v) => put({ story: { ...st, photo: v } }))}<div className="grow">
          {words(t('hlLine1'), st.a, (v) => put({ story: { ...st, a: v } }))}{words(t('hlLine2'), st.b, (v) => put({ story: { ...st, b: v } }))}{words(t('hlText'), st.text, (v) => put({ story: { ...st, text: v } }), true)}
          {words(t('hlParking'), st.parking, (v) => put({ story: { ...st, parking: v } }))}{words(t('hlNote'), st.note, (v) => put({ story: { ...st, note: v } }))}</div></div>
      </div>
      <div className="save-bar"><button className="btn" disabled={busy || !dirty} onClick={() => void save()}>{busy ? t('loading') : t('save')}</button>
        <button className="btn ghost" disabled={busy} onClick={() => { setCfg(RICH); setDirty(true); setMsg(t('hlResetNote')); }}>{t('hlReset')}</button>
        <span className="msg" role="status">{msg || (dirty ? t('hlUnsaved') : '')}</span></div>
    </div>
  );
}

function PhotoPick({ value, onChange, onBusy, onError }: { value: string; onChange: (v: string) => void; onBusy: (b: boolean) => void; onError: (m: string) => void }) {
  const { t } = useSession();
  const [open, setOpen] = useState(false);
  async function upload(f: File) {
    onBusy(true);
    try {
      const path = photoPath('site');
      const { error } = await supabase.storage.from('shop').upload(path, await shrinkImage(f, 1800), { contentType: 'image/jpeg' });
      if (error) throw error;
      onChange(path); setOpen(false);
    } catch (e) { onError((e as Error).message); }
    onBusy(false);
  }
  return (
    <div className="hl-photo"><img src={src(value)} alt="" loading="lazy" />
      <label className="btn mini">📷 {t('hlPhoto')}<input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} /></label>
      <button className="link small" onClick={() => setOpen(!open)}>{t('hlReady')}</button>
      {open && <div className="hl-ready">{BUILT_IN.map((n) => <button key={n} aria-label={n} aria-pressed={value === `rich:${n}`} onClick={() => { onChange(`rich:${n}`); setOpen(false); }}><img src={src(`rich:${n}`)} alt="" loading="lazy" /></button>)}</div>}
    </div>);
}
