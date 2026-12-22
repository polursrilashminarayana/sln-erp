import Spin360 from '../components/Spin360';
import { orderPhotos, videoToFrames } from '../lib/spinFrames';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { fetchAll } from '../lib/fetchAll';
import { toPaise } from '../lib/gst';
import { photoPath, shopImageUrl, shrinkImage } from '../lib/image';
import type { Site } from '../shop/cart';
import { askJson, writeDescription } from '../lib/ai';
import { useAiCfg } from './Smart';
import HomeLook from './HomeLook';

type Tab = 'settings' | 'products' | 'look';
const SHOP_URL = `${location.origin}${import.meta.env.BASE_URL}shop.html`;

export default function WebsiteAdmin() {
  const { t } = useSession();
  const [tab, setTab] = useState<Tab>('products');
  return (
    <section>
      <div className="row gap wrap">
        <h1 className="grow">{t('website')}</h1>
        <a className="btn" href={SHOP_URL} target="_blank" rel="noreferrer">👁 {t('openWebsite')}</a>
      </div>
      <p className="small muted">{t('websiteLink')}: <a href={SHOP_URL} target="_blank" rel="noreferrer">{SHOP_URL}</a></p>
      <div className="tabs">
        <button className={tab === 'products' ? 'tab on' : 'tab'} onClick={() => setTab('products')}>{t('webProducts')}</button>
        <button className={tab === 'settings' ? 'tab on' : 'tab'} onClick={() => setTab('settings')}>{t('webSettings')}</button>
        <button className={tab === 'look' ? 'tab on' : 'tab'} onClick={() => setTab('look')}>{t('homeLook')}</button>
      </div>
      {tab === 'settings' ? <Settings /> : tab === 'look' ? <HomeLook /> : <Products />}
    </section>
  );
}

// ---------------- Settings ----------------
function Settings() {
  const { t } = useSession();
  const [s, setS] = useState<Site | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { void supabase.from('setting').select('value').eq('key', 'site').maybeSingle().then(({ data }) => setS((data as { value: Site } | null)?.value ?? null)); }, []);
  if (!s) return <p className="muted">{t('loading')}</p>;
  const set = (p: Partial<Site>) => setS({ ...s, ...p });
  const area = (i: number, p: Partial<Site['delivery']['areas'][number]>) => set({ delivery: { ...s.delivery, areas: s.delivery.areas.map((a, j) => (j === i ? { ...a, ...p } : a)) } });

  async function save() {
    setBusy(true);
    const { shop: _shop, upi_id: _u, upi_name: _n, ...value } = s as Site & Record<string, unknown>; void _shop; void _u; void _n;
    const { error } = await supabase.from('setting').upsert({ key: 'site', value, owner_only: false });
    setBusy(false); setMsg(error ? error.message : t('savedLive'));
  }
  async function addBanner(f: File) {
    setBusy(true);
    try {
      const path = photoPath('banners');
      const { error } = await supabase.storage.from('shop').upload(path, await shrinkImage(f, 2000), { contentType: 'image/jpeg' });
      if (error) throw error;
      set({ banners: [...(s!.banners ?? []), { path, title: '', link: '' }] });
      setMsg(t('bannerAdded'));
    } catch (e) { setMsg((e as Error).message); }
    setBusy(false);
  }

  return (
    <div className="web-settings">
      <div className="card">
        <label className="row"><input type="checkbox" checked={s.open} onChange={(e) => set({ open: e.target.checked })} /> <b>{t('shopOpen')}</b></label>
        <label>{t('stripText')}<input value={s.strip} onChange={(e) => set({ strip: e.target.value })} /></label>
        <label>{t('taglineText')}<input value={s.tagline} onChange={(e) => set({ tagline: e.target.value })} /></label>
        <label>{t('whatsappOrders')}<input value={s.whatsapp} inputMode="tel" onChange={(e) => set({ whatsapp: e.target.value })} /></label>
        <label>{t('aboutText')}<textarea rows={3} value={s.about} onChange={(e) => set({ about: e.target.value })} /></label>
      </div>

      <div className="card">
        <h3>{t('banners')}</h3>
        <p className="small muted">{t('bannersHelp')}</p>
        <div className="banner-list">
          {(s.banners ?? []).map((b, i) => (
            <div key={b.path} className="banner-item">
              <img src={shopImageUrl(b.path)} alt="" />
              <input placeholder={t('bannerTitle')} value={b.title ?? ''} onChange={(e) => set({ banners: s.banners.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} />
              <input placeholder={t('bannerLink')} value={b.link ?? ''} onChange={(e) => set({ banners: s.banners.map((x, j) => (j === i ? { ...x, link: e.target.value } : x)) })} />
              <div className="row">
                <button className="btn ghost mini" disabled={i === 0} onClick={() => { const a = [...s.banners]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; set({ banners: a }); }}>↑</button>
                <button className="btn ghost mini" onClick={() => set({ banners: s.banners.filter((_, j) => j !== i) })}>✕</button>
              </div>
            </div>
          ))}
        </div>
        <label className="btn ghost file-btn">+ {t('addBanner')}<input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && addBanner(e.target.files[0])} /></label>
      </div>

      <div className="card">
        <h3>{t('deliveryPay')}</h3>
        <table className="list"><thead><tr><th>{t('area')}</th><th>{t('deliveryCharge')} ₹</th><th>{t('freeAbove')} ₹</th><th>{t('daysToArrive')}</th><th /></tr></thead><tbody>
          {s.delivery.areas.map((a, i) => (
            <tr key={a.code}>
              <td><b>{a.name}</b> <span className="muted small">{a.code === 'TN' ? 'Tamil Nadu pincodes' : a.code === 'IN' ? 'All India' : a.code}</span></td>
              <td><input className="w-num" inputMode="decimal" value={a.fee / 100} onChange={(e) => area(i, { fee: toPaise(e.target.value || '0') })} /></td>
              <td><input className="w-num" inputMode="decimal" value={a.free_above == null ? '' : a.free_above / 100} placeholder="—" onChange={(e) => area(i, { free_above: e.target.value === '' ? null : toPaise(e.target.value) })} /></td>
              <td><input className="w-num" value={a.days ?? ''} onChange={(e) => area(i, { days: e.target.value })} /></td>
              <td>{a.code !== 'TN' && <button className="btn ghost mini" onClick={() => set({ delivery: { ...s.delivery, areas: s.delivery.areas.filter((_, j) => j !== i) } })}>✕</button>}</td>
            </tr>
          ))}
        </tbody></table>
        {!s.delivery.areas.some((a) => a.code === 'IN') && <button className="link small" onClick={() => set({ delivery: { ...s.delivery, areas: [...s.delivery.areas, { code: 'IN', name: 'Rest of India', fee: 12000, free_above: null, days: '5–8 days' }] } })}>+ {t('addAllIndia')}</button>}
        <label className="row"><input type="checkbox" checked={s.delivery.pickup} onChange={(e) => set({ delivery: { ...s.delivery, pickup: e.target.checked } })} /> {t('allowPickup')}</label>
        <hr />
        <label className="row"><input type="checkbox" checked={s.payments.upi} onChange={(e) => set({ payments: { ...s.payments, upi: e.target.checked } })} /> {t('acceptUpi')}</label>
        <label className="row"><input type="checkbox" checked={s.payments.cod} onChange={(e) => set({ payments: { ...s.payments, cod: e.target.checked } })} /> {t('acceptCod')}</label>
        <div className="row gap">
          <label>{t('codCharge')} ₹<input className="w-num" inputMode="decimal" value={s.payments.cod_fee / 100} onChange={(e) => set({ payments: { ...s.payments, cod_fee: toPaise(e.target.value || '0') } })} /></label>
          <label>{t('codMax')} ₹<input className="w-num" inputMode="decimal" value={s.payments.cod_max / 100} onChange={(e) => set({ payments: { ...s.payments, cod_max: toPaise(e.target.value || '0') } })} /></label>
        </div>
        <p className="small muted">{t('upiFromShop')}</p>
        <hr />
        <h3>{t('abroadTitle')}</h3>
        {(() => {
          const ab = s.delivery.abroad ?? { on: false, courier: 'Shiprocket X', countries: [] };
          const setAb = (p: Partial<typeof ab>) => set({ delivery: { ...s.delivery, abroad: { ...ab, ...p } } });
          const setC = (i: number, p: Partial<(typeof ab.countries)[number]>) => setAb({ countries: ab.countries.map((x, j) => (j === i ? { ...x, ...p } : x)) });
          return (<>
            <label className="row"><input type="checkbox" checked={ab.on} onChange={(e) => setAb({ on: e.target.checked })} /> {t('abroadOn')}</label>
            <p className="small muted">{t('abroadHelp')}</p>
            <label>{t('courierName')}<input value={ab.courier} onChange={(e) => setAb({ courier: e.target.value })} /></label>
            <table className="list"><thead><tr><th>{t('countryName')}</th><th>{t('deliveryCharge')} ₹</th><th>{t('daysToArrive')}</th><th /></tr></thead><tbody>
              {ab.countries.map((x, i) => (
                <tr key={i}>
                  <td><input value={x.name} onChange={(e) => setC(i, { name: e.target.value })} /></td>
                  <td><input className="w-num" inputMode="decimal" value={x.fee == null ? '' : x.fee / 100} placeholder="WhatsApp" onChange={(e) => setC(i, { fee: e.target.value === '' ? null : toPaise(e.target.value) })} /></td>
                  <td><input className="w-num" value={x.days ?? ''} onChange={(e) => setC(i, { days: e.target.value })} /></td>
                  <td><button className="btn ghost mini" aria-label="Remove" onClick={() => setAb({ countries: ab.countries.filter((_, j) => j !== i) })}>✕</button></td>
                </tr>
              ))}
            </tbody></table>
            <button className="link small" onClick={() => setAb({ countries: [...ab.countries, { name: '', fee: null, days: '7–12 days' }] })}>+ {t('addCountry')}</button>
            <label>{t('bankNote')}<textarea rows={4} value={s.payments.bank_note ?? ''} onChange={(e) => set({ payments: { ...s.payments, bank_note: e.target.value } })} /></label>
          </>);
        })()}
        <hr />
        <label className="row"><input type="checkbox" checked={s.auto_confirm} onChange={(e) => set({ auto_confirm: e.target.checked })} /> {t('autoConfirm')}</label>
      </div>

      <div className="card">
        <h3>{t('saleCountdown')}</h3>
        <label className="row"><input type="checkbox" checked={s.countdown.on} onChange={(e) => set({ countdown: { ...s.countdown, on: e.target.checked } })} /> {t('showCountdown')}</label>
        <div className="row gap">
          <label className="grow">{t('countdownTitle')}<input value={s.countdown.title} onChange={(e) => set({ countdown: { ...s.countdown, title: e.target.value } })} /></label>
          <label>{t('endsAt')}<input type="datetime-local" value={s.countdown.ends_at ? toLocal(s.countdown.ends_at) : ''} onChange={(e) => set({ countdown: { ...s.countdown, ends_at: e.target.value ? new Date(e.target.value).toISOString() : null } })} /></label>
        </div>
      </div>

      <div className="card">
        <h3>{t('policies')}</h3>
        {(['shipping', 'returns', 'privacy', 'terms', 'contact'] as const).map((k) => (
          <label key={k}>{t(`pol_${k}` as never)}<textarea rows={8} value={s.policies[k] ?? ''} onChange={(e) => set({ policies: { ...s.policies, [k]: e.target.value } })} /></label>
        ))}
      </div>

      <div className="save-bar">
        <button className="btn primary" disabled={busy} onClick={save}>{t('saveWebsite')}</button>
        <span className="msg">{msg}</span>
      </div>
    </div>
  );
}
const toLocal = (iso: string) => { const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };

// ---------------- Products: show/hide, description, photos per colour ----------------
interface P { id: string; name: string; web_visible: boolean; web_featured: boolean; web_description: string | null; web_attrs?: Record<string, string>; is_active: boolean; price_paise: number; brand: { name: string } | null; category: { name: string } | null;
  product_variant: { id: string; size: string; sku: string; is_active: boolean; price_paise: number | null; web_designs_only: boolean; colour: { id: string; name: string } | null }[] }
interface Ph { id: string; product_id: string; colour_id: string | null; path: string; sort_order: number; kind?: string; variant_ids?: string[] | null; design?: number | null }
/** Same group of photos: one design, or the whole colour. */
const inGroup = (x: Ph, colourId: string | null, design: number | null) => x.colour_id === colourId && (x.design ?? null) === design;

/** The items of one colour (or without colour), grouped by selling price, lowest first. */
interface PriceGroup { price: number; items: { id: string; size: string; sku: string; only: boolean }[] }
function priceGroups(p: P, colourId: string | null): PriceGroup[] {
  const m = new Map<number, PriceGroup>();
  for (const v of p.product_variant) {
    if (!v.is_active || (v.colour?.id ?? null) !== colourId) continue;
    const price = v.price_paise ?? p.price_paise;
    const g = m.get(price) ?? { price, items: [] as PriceGroup['items'] };
    g.items.push({ id: v.id, size: v.size, sku: v.sku, only: v.web_designs_only });
    m.set(price, g);
  }
  return [...m.values()].sort((a, b) => a.price - b.price);
}
const formatPaise = (v: number) => `₹${(v / 100).toLocaleString('en-IN')}`;

function Products() {
  const { t } = useSession();
  const { cfg } = useAiCfg();
  const [writing, setWriting] = useState('');
  const [list, setList] = useState<P[]>([]);
  const [photos, setPhotos] = useState<Ph[]>([]);
  const [q, setQ] = useState('');
  const [only, setOnly] = useState<'' | 'nophoto' | 'hidden'>('');
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState('');

  async function load() {
    const [p, ph] = await Promise.all([
      fetchAll<P>((a, b) => supabase.from('product').select('id,name,web_visible,web_featured,web_description,web_attrs,is_active,price_paise,brand(name),category(name),product_variant(id,size,sku,is_active,price_paise,web_designs_only,colour(id,name))').eq('is_active', true).order('name').range(a, b) as never),
      fetchAll<Ph>((a, b) => supabase.from('product_photo').select('*').order('sort_order').range(a, b) as never),
    ]);
    setList(p.data ?? []); setPhotos(ph.data ?? []);
  }
  useEffect(() => { void load(); }, []);
  const byProduct = useMemo(() => { const m = new Map<string, Ph[]>(); for (const x of photos) if (x.kind !== 'spin') m.set(x.product_id, [...(m.get(x.product_id) ?? []), x]); return m; }, [photos]);
  const spinOf = (pid: string, cid: string | null) => photos.filter((x) => x.kind === 'spin' && x.product_id === pid && x.colour_id === cid).sort((a, b) => a.sort_order - b.sort_order);
  const [spinView, setSpinView] = useState<string | null>(null);
  async function uploadSpin(p: P, colourId: string | null, blobs: Blob[]) {
    if (blobs.length < 8) { setMsg(t('spinNeedMore')); return; }
    for (const old of spinOf(p.id, colourId)) { await supabase.from('product_photo').delete().eq('id', old.id); await supabase.storage.from('shop').remove([old.path]); }
    for (const [i, b] of blobs.entries()) {
      setMsg(`${t('uploading')} ${i + 1}/${blobs.length}`);
      try {
        const path = photoPath(`p/${p.id}/spin`);
        const up = await supabase.storage.from('shop').upload(path, b instanceof File ? await shrinkImage(b, 1280) : b, { contentType: 'image/jpeg' });
        if (up.error) throw up.error;
        const r = await supabase.from('product_photo').insert({ product_id: p.id, colour_id: colourId, path, sort_order: i, kind: 'spin' });
        if (r.error) throw r.error;
      } catch (e) { setMsg((e as Error).message); return; }
    }
    setMsg(t('saved')); await load();
  }
  async function removeSpin(pid: string, cid: string | null) {
    const list = spinOf(pid, cid);
    for (const x of list) await supabase.from('product_photo').delete().eq('id', x.id);
    if (list.length) await supabase.storage.from('shop').remove(list.map((x) => x.path));
    await load();
  }
  const shown = list.filter((p) => (!q || `${p.name} ${p.brand?.name ?? ''} ${p.category?.name ?? ''}`.toLowerCase().includes(q.toLowerCase()))
    && (only !== 'nophoto' || !byProduct.get(p.id)?.length) && (only !== 'hidden' || !p.web_visible));

  async function patch(id: string, v: Partial<P>) {
    const { error } = await supabase.from('product').update(v).eq('id', id);
    if (error) setMsg(error.message); else setList((l) => l.map((p) => (p.id === id ? { ...p, ...v } : p)));
  }
  async function upload(p: P, colourId: string | null, files: FileList, item: { ids: string[]; design: number | null } | null = null) {
    setMsg(t('uploading'));
    // designs count up from 1; photos of the common item go below 0, one number for each upload
    let next = Math.max(0, ...(byProduct.get(p.id) ?? []).map((x) => x.design ?? 0));
    for (const [i, f] of Array.from(files).entries()) {
      // a new design per photo, or one more photo of the design that was tapped
      const design = item ? item.design ?? ++next : null;
      try {
        const path = photoPath(`p/${p.id}`);
        const { error } = await supabase.storage.from('shop').upload(path, await shrinkImage(f), { contentType: 'image/jpeg' });
        if (error) throw error;
        const n = (byProduct.get(p.id) ?? []).filter((x) => inGroup(x, colourId, design)).length + (item?.design || !item ? i : 0);
        const r = await supabase.from('product_photo').insert({ product_id: p.id, colour_id: colourId, path, sort_order: n, ...(item ? { variant_ids: item.ids, design } : {}) });
        if (r.error) throw r.error;
      } catch (e) { setMsg((e as Error).message); return; }
    }
    setMsg(t('saved')); await load();
  }
  async function remove(ph: Ph) {
    await supabase.from('product_photo').delete().eq('id', ph.id);
    await supabase.storage.from('shop').remove([ph.path]);
    await load();
  }
  async function toggleSize(p: P, design: number, id: string) {
    const mine = (byProduct.get(p.id) ?? []).filter((x) => x.design === design);
    const old = mine[0]?.variant_ids ?? [];
    const ids = old.includes(id) ? old.filter((v) => v !== id) : [...old, id];
    if (!ids.length) { setMsg(t('designOneSize')); return; }
    const { error } = await supabase.from('product_photo').update({ variant_ids: ids }).eq('product_id', p.id).eq('design', design);
    if (error) setMsg(error.message); else setPhotos((l) => l.map((x) => (x.product_id === p.id && x.design === design ? { ...x, variant_ids: ids } : x)));
  }
  const commonNo = (p: P) => Math.min(0, ...(byProduct.get(p.id) ?? []).map((x) => x.design ?? 0)) - 1;
  async function showOnly(p: P, ids: string[], only: boolean) {
    const { error } = await supabase.from('product_variant').update({ web_designs_only: only }).in('id', ids);
    if (error) { setMsg(error.message); return; }
    setMsg(t('saved'));
    setList((l) => l.map((x) => (x.id === p.id ? { ...x, product_variant: x.product_variant.map((v) => (ids.includes(v.id) ? { ...v, web_designs_only: only } : v)) } : x)));
  }
  async function first(ph: Ph) {
    const same = photos.filter((x) => x.product_id === ph.product_id && x.kind !== 'spin' && inGroup(x, ph.colour_id, ph.design ?? null) && x.id !== ph.id);
    await supabase.from('product_photo').update({ sort_order: 0 }).eq('id', ph.id);
    for (let i = 0; i < same.length; i++) await supabase.from('product_photo').update({ sort_order: i + 1 }).eq('id', same[i].id);
    await load();
  }

  return (
    <div>
      <div className="row gap wrap">
        <input className="grow" placeholder={t('searchProducts')} value={q} onChange={(e) => setQ(e.target.value)} />
        <button className={only === 'nophoto' ? 'chip on' : 'chip'} onClick={() => setOnly(only === 'nophoto' ? '' : 'nophoto')}>{t('noPhotoYet')} ({list.filter((p) => !byProduct.get(p.id)?.length).length})</button>
        <button className={only === 'hidden' ? 'chip on' : 'chip'} onClick={() => setOnly(only === 'hidden' ? '' : 'hidden')}>{t('hiddenFromSite')}</button>
      </div>
      <p className="small muted">{t('webProductsHelp')}</p>
      <span className="msg">{msg}</span>
      <div className="card flush">
        <table className="list">
          <tbody>
            {shown.map((p) => {
              const phs = byProduct.get(p.id) ?? [];
              const colours = [...new Map(p.product_variant.filter((v) => v.colour).map((v) => [v.colour!.id, v.colour!])).values()];
              return (
                <Fragment key={p.id}>
                  <tr className={p.web_visible ? 'click' : 'click dim'} onClick={() => setOpen(open === p.id ? null : p.id)}>
                    <td style={{ width: 64 }}>{phs[0] ? <img className="thumb" src={shopImageUrl(phs[0].path)} alt="" /> : <span className="thumb empty">📷</span>}</td>
                    <td><b>{p.name}</b><div className="small muted">{[p.brand?.name, p.category?.name].filter(Boolean).join(' · ')} · {phs.length} {t('photos')}</div></td>
                    <td onClick={(e) => e.stopPropagation()}><label className="inline-check"><input type="checkbox" checked={p.web_visible} onChange={(e) => patch(p.id, { web_visible: e.target.checked })} /> {t('onWebsite')}</label></td>
                    <td onClick={(e) => e.stopPropagation()}><label className="inline-check"><input type="checkbox" checked={p.web_featured} onChange={(e) => patch(p.id, { web_featured: e.target.checked })} /> ★ {t('ourPick')}</label></td>
                  </tr>
                  {open === p.id && (
                    <tr><td colSpan={4}>
                      {cfg?.gemini_key && (
                        <div className="row gap">
                          {(['en', 'ta'] as const).map((l) => (
                            <button key={l} className="btn ghost mini" disabled={writing === p.id} onClick={async () => {
                              setWriting(p.id); setMsg('');
                              try {
                                const text = await writeDescription(cfg, { name: p.name, brand: p.brand?.name, category: p.category?.name,
                                  colours: colours.map((c) => c.name), sizes: [...new Set(p.product_variant.map((v) => v.size).filter(Boolean))], notes: p.web_description ?? undefined }, l);
                                await patch(p.id, { web_description: text });
                              } catch (e) { setMsg((e as Error).message); }
                              setWriting('');
                            }}>✨ {writing === p.id ? t('thinking') : `${t('aiWrite')} (${l === 'ta' ? 'தமிழ்' : 'English'})`}</button>
                          ))}
                          <span className="small muted">{t('aiWriteHelp')}</span>
                        </div>
                      )}
                      <label>{t('webDescription')}<textarea key={p.web_description ?? ''} rows={4} defaultValue={p.web_description ?? ''} placeholder={t('webDescriptionHint')}
                        onBlur={(e) => e.target.value !== (p.web_description ?? '') && patch(p.id, { web_description: e.target.value || null })} /></label>
                      <AttrsEditor p={p} onSave={(a) => patch(p.id, { web_attrs: a })} />
                      {[...(colours.length ? colours.map((c) => ({ id: c.id as string | null, name: c.name })) : []), { id: null, name: t('allColours') }].map((c) => (
                        <div key={c.id ?? 'all'} className="photo-row">
                          <b>{c.name}</b>
                          <div className="photo-strip">
                            {phs.filter((x) => inGroup(x, c.id, null)).map((x, i) => (
                              <div key={x.id} className="ph-item">
                                <img src={shopImageUrl(x.path)} alt="" />
                                <div>{i > 0 && <button className="btn ghost mini" onClick={() => first(x)} title={t('makeFirst')}>★</button>}
                                  <button className="btn ghost mini" onClick={() => remove(x)}>✕</button></div>
                              </div>
                            ))}
                            <label className="ph-add">+<span>{t('addPhotos')}</span><input type="file" accept="image/*" multiple hidden onChange={(e) => e.target.files?.length && upload(p, c.id, e.target.files)} /></label>
                          </div>
                          <div className="spin-row small">
                            <b>360°</b> {spinOf(p.id, c.id).length ? <>{spinOf(p.id, c.id).length} {t('frames')}
                              <button className="btn ghost mini" onClick={() => setSpinView(spinView === `${p.id}|${c.id}` ? null : `${p.id}|${c.id}`)}>👁 {t('preview')}</button>
                              <button className="btn ghost mini" onClick={() => removeSpin(p.id, c.id)}>✕</button></> : <span className="muted">{t('spinNone')}</span>}
                            <label className="btn mini">📷 {t('spinPhotos')}<input type="file" accept="image/*" multiple hidden onChange={(e) => { const fs = e.target.files; if (fs?.length) void uploadSpin(p, c.id, orderPhotos(Array.from(fs))); e.target.value = ''; }} /></label>
                            <label className="btn mini">🎞 {t('spinVideo')}<input type="file" accept="video/*" capture="environment" hidden onChange={async (e) => {
                              const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
                              try { setMsg(t('spinReadingVideo')); await uploadSpin(p, c.id, await videoToFrames(f, 24)); } catch (err) { setMsg((err as Error).message); }
                            }} /></label>
                          </div>
                          {priceGroups(p, c.id).length > 0 && (
                            <details className="price-photos" open={priceGroups(p, c.id).length > 1 || phs.some((x) => x.design && x.colour_id === c.id)}>
                              <summary><b>₹ {t('photosByPrice')}</b></summary>
                              <p className="small muted">{t('photosByPriceHelp')}</p>
                              {priceGroups(p, c.id).map((g) => {
                                const here = phs.filter((x) => x.colour_id === c.id && x.variant_ids?.some((v) => g.items.some((it) => it.id === v)));
                                const nos = [...new Set(here.map((x) => x.design!))].sort((a, b) => a - b);
                                const only = g.items.every((it) => it.only); const ids = g.items.map((it) => it.id);
                                return (
                                <div key={g.price} className="pp-row">
                                  <span className="pp-name"><b>{formatPaise(g.price)}</b><span className="small muted">{[...new Set(g.items.map((it) => it.size).filter(Boolean))].join(' · ')}</span></span>
                                  <div className="pp-designs">
                                    <div className="pp-mode">
                                      <button className={only ? 'chip' : 'chip on'} aria-pressed={!only} onClick={() => void showOnly(p, ids, false)}>{t('showAllItems')}</button>
                                      <button className={only ? 'chip on' : 'chip'} aria-pressed={only} onClick={() => void showOnly(p, ids, true)}>{t('showOnlyDesigns')}</button>
                                      {only && !nos.some((d) => d > 0) && <span className="small">{t('hiddenTillDesign')}</span>}
                                    </div>
                                    {[...nos.filter((d) => d > 0), ...(only ? [] : nos.filter((d) => d < 0))].map((d) => { const mine = here.filter((x) => x.design === d); return (
                                      <div key={d} className="pp-design">
                                        <div className="row gap wrap"><b>{d > 0 ? `${t('design')} ${d}` : t('commonItem')}</b>
                                          {g.items.length > 1 && g.items.map((it) => { const on = !!mine[0].variant_ids?.includes(it.id); return (
                                            <button key={it.id} className={on ? 'chip on' : 'chip'} aria-pressed={on} title={it.sku} onClick={() => void toggleSize(p, d, it.id)}>{it.size || it.sku}</button>); })}</div>
                                        <div className="photo-strip">
                                          {mine.map((x, i) => (
                                            <div key={x.id} className="ph-item">
                                              <img src={shopImageUrl(x.path)} alt="" />
                                              <div>{i > 0 && <button className="btn ghost mini" onClick={() => first(x)} title={t('makeFirst')}>★</button>}
                                                <button className="btn ghost mini" onClick={() => remove(x)} aria-label="✕">✕</button></div>
                                            </div>))}
                                          <label className="ph-add">+<span>{t('morePhotos')}</span><input type="file" accept="image/*" multiple hidden onChange={(e) => { if (e.target.files?.length) void upload(p, c.id, e.target.files, { ids: mine[0].variant_ids!, design: d }); }} /></label>
                                        </div>
                                      </div>); })}
                                    <label className="ph-add new">+<span>{t('newDesign')}</span><input type="file" accept="image/*" multiple hidden onChange={(e) => { if (e.target.files?.length) void upload(p, c.id, e.target.files, { ids, design: null }); }} /></label>
                                    {!only && !nos.some((d) => d < 0) && <label className="ph-add new">+<span>{t('commonPhotos')}</span><input type="file" accept="image/*" multiple hidden onChange={(e) => { if (e.target.files?.length) void upload(p, c.id, e.target.files, { ids, design: commonNo(p) }); }} /></label>}
                                  </div>
                                </div>); })}
                            </details>
                          )}
                          {spinView === `${p.id}|${c.id}` && spinOf(p.id, c.id).length > 0 && <div style={{ maxWidth: 320 }}><Spin360 frames={spinOf(p.id, c.id).map((x) => shopImageUrl(x.path))} alt={p.name} /></div>}
                        </div>
                      ))}
                      <p className="small muted">{t('photoTips')}</p>
                    </td></tr>
                  )}
                </Fragment>
              );
            })}
            {shown.length === 0 && <tr><td className="muted pad">—</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------- product details (fabric, weave, length …) for the website ----------------
const ATTRS = ['fabric', 'weave', 'work', 'length', 'blouse', 'fit', 'occasion', 'care', 'origin', 'silk_mark'] as const;
const ATTR_HINT: Record<(typeof ATTRS)[number], string> = { fabric: 'Pure silk / Soft silk / Cotton', weave: 'Kanchipuram handloom', work: 'Pure zari border & pallu', length: '5.5 m saree + 0.8 m blouse',
  blouse: 'Unstitched blouse piece included', fit: 'Regular fit', occasion: 'Wedding, festival', care: 'Dry clean only', origin: 'Kanchipuram, Tamil Nadu', silk_mark: 'Certified' };
function AttrsEditor({ p, onSave }: { p: P; onSave: (a: Record<string, string>) => Promise<void> | void }) {
  const { t } = useSession();
  const { cfg } = useAiCfg();
  const [a, setA] = useState<Record<string, string>>(p.web_attrs ?? {});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const dirty = JSON.stringify(a) !== JSON.stringify(p.web_attrs ?? {});
  async function aiFill() {
    if (!cfg?.gemini_key) return;
    setBusy(true); setErr('');
    try {
      const r = await askJson<Record<string, string>>(cfg, [{ text: [
        `Product in an Indian textile shop: ${p.name}${p.brand?.name ? ` by ${p.brand.name}` : ''}, category ${p.category?.name ?? ''}.`,
        p.web_description ? `Shop's description: ${p.web_description}` : '',
        'Fill the product detail fields a shopper expects (like big saree/textile websites). Only state what the name/description says or what is standard for this kind of item;',
        'leave a field empty if unsure. Never claim Silk Mark or pure zari unless the text says so. Short values in English.'].filter(Boolean).join('\n') }],
        { type: 'OBJECT', properties: Object.fromEntries(ATTRS.map((k) => [k, { type: 'STRING' }])) });
      setA(Object.fromEntries(Object.entries({ ...r, ...Object.fromEntries(Object.entries(a).filter(([, v]) => v)) }).filter(([, v]) => v)));
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  return (
    <details className="attrs-ed">
      <summary><b>📋 {t('webAttrs')}</b> <span className="small muted">{Object.values(p.web_attrs ?? {}).filter(Boolean).length} / {ATTRS.length}</span></summary>
      <div className="grid2">{ATTRS.map((k) => (
        <label key={k} className="small">{t(`wa_${k}` as never)}<input value={a[k] ?? ''} placeholder={ATTR_HINT[k]} onChange={(e) => setA({ ...a, [k]: e.target.value })} /></label>))}</div>
      <div className="row gap">
        {cfg?.gemini_key && <button className="btn ghost mini" disabled={busy} onClick={() => void aiFill()}>✨ {busy ? t('thinking') : t('aiFillAttrs')}</button>}
        <button className="btn mini" disabled={!dirty} onClick={() => void onSave(Object.fromEntries(Object.entries(a).filter(([, v]) => v.trim())))}>{t('save')}</button>
        {err && <span className="small bad-text">{err}</span>}
      </div>
      <p className="small muted">{t('webAttrsHelp')}</p>
    </details>
  );
}
