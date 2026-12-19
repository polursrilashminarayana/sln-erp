// Owner: coupons & offers, occasions & lookbook, product tags/videos, size charts, reviews, back-in-stock requests (new boutique website).
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fetchAll } from '../lib/fetchAll';
import { useSession } from '../lib/session';
import { rs, toPaise } from '../lib/gst';
import { inDate } from '../lib/format';
import { photoPath, shopImageUrl, shrinkImage } from '../lib/image';
import { whatsappUrl } from '../components/Receipt';

type Tab = 'coupons' | 'occasions' | 'products' | 'charts' | 'reviews' | 'notify' | 'bookings';
interface Coupon { id?: string; code: string | null; title: string; kind: 'percent' | 'flat' | 'free_delivery'; value: number; min_order: number; min_qty: number;
  max_off: number | null; show_on_site: boolean; starts_at: string | null; ends_at: string | null; max_uses: number | null; per_mobile: number | null; used?: number; is_active: boolean }
interface Spot { x: number; y: number; product_id: string }
interface Hero { on: boolean; theme: 'deepavali' | 'pongal' | 'wedding' | 'plain'; kicker?: string; title: string; subtitle?: string; cta?: string; link?: string; bg?: string | null; fg?: string | null }
interface SiteX { occasions: { name: string; path: string | null }[]; lookbook: { title: string; path: string; product_ids: string[]; text?: string; spots?: Spot[] }[]; size_charts: Record<string, string>; hours?: string; trust?: string[];
  sets?: { title: string; text?: string; product_ids: string[] }[]; hero?: Hero;
  services?: { id: string; label: string; price: number; groups: string[]; measure?: boolean }[];
  currencies?: { code: string; symbol: string; rate: number }[];
  booking?: { on: boolean; video: boolean; visit: boolean; slots: string[]; days_off?: number[]; note?: string } }
const PREVIEW = `${location.origin}${import.meta.env.BASE_URL}shop-preview.html`;

export default function WebExtras() {
  const { t } = useSession();
  const [tab, setTab] = useState<Tab>('coupons');
  const [ready, setReady] = useState<boolean | null>(null);
  useEffect(() => { void supabase.from('shop_coupon').select('id').limit(1).then(({ error }) => setReady(!error)); }, []);
  const tabs: [Tab, string][] = [['coupons', t('wxCoupons')], ['occasions', t('wxLooksTab')], ['products', t('wxProductTags')], ['charts', t('wxSizeCharts')], ['reviews', t('wxReviews')], ['notify', t('wxNotify')], ['bookings', t('wxBookings')]];
  return (
    <section>
      <div className="row gap wrap"><h1 className="grow">{t('webExtras')}</h1><a className="btn" href={PREVIEW} target="_blank" rel="noreferrer">👁 {t('wxOpenPreview')}</a></div>
      <p className="small muted">{t('wxPreviewLink')}: <a href={PREVIEW} target="_blank" rel="noreferrer">{PREVIEW}</a></p>
      {ready === false && <div className="card alerts"><span>⚠ {t('wxNotReady')}</span></div>}
      <div className="tabs">{tabs.map(([k, l]) => <button key={k} className={tab === k ? 'tab on' : 'tab'} onClick={() => setTab(k)}>{l}</button>)}</div>
      {ready && (tab === 'coupons' ? <Coupons /> : tab === 'occasions' ? <Occasions /> : tab === 'products' ? <ProductTags /> : tab === 'charts' ? <Charts /> : tab === 'reviews' ? <ReviewsAdmin /> : tab === 'bookings' ? <Bookings /> : <NotifyAdmin />)}
    </section>
  );
}

function useSiteX(): [SiteX | null, (v: SiteX) => Promise<string | null>] {
  const [x, setX] = useState<SiteX | null>(null);
  useEffect(() => { void supabase.from('setting').select('value').eq('key', 'site_extra').maybeSingle().then(({ data }) => setX({ occasions: [], lookbook: [], size_charts: {}, ...((data as { value: SiteX } | null)?.value ?? {}) })); }, []);
  const save = async (v: SiteX) => { const { error } = await supabase.from('setting').upsert({ key: 'site_extra', value: v, owner_only: false }); if (!error) setX(v); return error?.message ?? null; };
  return [x, save];
}

// ---------------- coupons ----------------
const EMPTY: Coupon = { code: '', title: '', kind: 'percent', value: 10, min_order: 0, min_qty: 0, max_off: null, show_on_site: true, starts_at: null, ends_at: null, max_uses: null, per_mobile: 1, is_active: true };
function Coupons() {
  const { t } = useSession();
  const [list, setList] = useState<Coupon[]>([]);
  const [edit, setEdit] = useState<Coupon | null>(null);
  const [auto, setAuto] = useState(false);
  const [msg, setMsg] = useState('');
  const load = () => void supabase.from('shop_coupon').select('*').order('created_at', { ascending: false }).then(({ data }) => setList((data as Coupon[]) ?? []));
  useEffect(load, []);
  async function save() {
    if (!edit) return;
    const row = { ...edit, code: auto ? null : (edit.code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '') || null, title: edit.title.trim() };
    if (!row.title) { setMsg(t('wxNeedTitle')); return; }
    if (!auto && !row.code) { setMsg(t('wxNeedCode')); return; }
    delete row.used;
    const { error } = row.id ? await supabase.from('shop_coupon').update(row).eq('id', row.id) : await supabase.from('shop_coupon').insert(row);
    if (error) { setMsg(error.message); return; }
    setEdit(null); setMsg(t('saved')); load();
  }
  const describe = (c: Coupon) => `${c.kind === 'percent' ? `${c.value}%${c.max_off ? ` (max ${rs(c.max_off)})` : ''}` : c.kind === 'flat' ? rs(c.value) : t('wxFreeDelivery')}${c.min_order ? ` · ≥ ${rs(c.min_order)}` : ''}${c.min_qty ? ` · ${c.min_qty}+ pcs` : ''}`;
  return (
    <div>
      <div className="row gap"><button className="btn primary" onClick={() => { setEdit({ ...EMPTY }); setAuto(false); }}>＋ {t('wxNewCoupon')}</button>
        <button className="btn" onClick={() => { setEdit({ ...EMPTY, kind: 'flat', value: 10000, min_qty: 3, title: 'Buy 3 get ₹100 off', code: null, per_mobile: null }); setAuto(true); }}>＋ {t('wxNewOffer')}</button>
        <span className="msg">{msg}</span></div>
      <p className="small muted">{t('wxCouponHelp')}</p>
      {edit && (
        <div className="card form-grid">
          <label>{t('wxType')}<select value={auto ? 'auto' : 'code'} onChange={(e) => setAuto(e.target.value === 'auto')}><option value="code">{t('wxWithCode')}</option><option value="auto">{t('wxAutoOffer')}</option></select></label>
          {!auto && <label>{t('wxCode')}<input value={edit.code ?? ''} maxLength={20} placeholder="SLN10" onChange={(e) => setEdit({ ...edit, code: e.target.value.toUpperCase() })} /></label>}
          <label className="wide">{t('wxTitle')}<input value={edit.title} maxLength={60} placeholder="10% off on ₹1,999+" onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></label>
          <label>{t('wxDiscount')}<select value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value as Coupon['kind'], value: e.target.value === 'percent' ? 10 : e.target.value === 'flat' ? 10000 : 0 })}>
            <option value="percent">% {t('off')}</option><option value="flat">₹ {t('off')}</option><option value="free_delivery">{t('wxFreeDelivery')}</option></select></label>
          {edit.kind === 'percent' && <label>%<input type="number" min={1} max={90} value={edit.value} onChange={(e) => setEdit({ ...edit, value: Math.min(90, Math.max(1, Number(e.target.value) || 1)) })} /></label>}
          {edit.kind === 'percent' && <label>{t('wxMaxOff')} ₹<input inputMode="decimal" value={edit.max_off != null ? edit.max_off / 100 : ''} onChange={(e) => setEdit({ ...edit, max_off: e.target.value ? toPaise(e.target.value) : null })} /></label>}
          {edit.kind === 'flat' && <label>₹<input inputMode="decimal" value={edit.value / 100} onChange={(e) => setEdit({ ...edit, value: toPaise(e.target.value || '0') })} /></label>}
          <label>{t('wxMinOrder')} ₹<input inputMode="decimal" value={edit.min_order ? edit.min_order / 100 : ''} onChange={(e) => setEdit({ ...edit, min_order: e.target.value ? toPaise(e.target.value) : 0 })} /></label>
          <label>{t('wxMinQty')}<input type="number" min={0} value={edit.min_qty || ''} onChange={(e) => setEdit({ ...edit, min_qty: Number(e.target.value) || 0 })} /></label>
          <label>{t('wxStarts')}<input type="date" value={edit.starts_at?.slice(0, 10) ?? ''} onChange={(e) => setEdit({ ...edit, starts_at: e.target.value ? `${e.target.value}T00:00:00+05:30` : null })} /></label>
          <label>{t('wxEnds')}<input type="date" value={edit.ends_at?.slice(0, 10) ?? ''} onChange={(e) => setEdit({ ...edit, ends_at: e.target.value ? `${e.target.value}T23:59:59+05:30` : null })} /></label>
          <label>{t('wxMaxUses')}<input type="number" min={1} value={edit.max_uses ?? ''} onChange={(e) => setEdit({ ...edit, max_uses: Number(e.target.value) || null })} /></label>
          {!auto && <label>{t('wxPerMobile')}<input type="number" min={1} value={edit.per_mobile ?? ''} onChange={(e) => setEdit({ ...edit, per_mobile: Number(e.target.value) || null })} /></label>}
          <label className="check"><input type="checkbox" checked={edit.show_on_site} onChange={(e) => setEdit({ ...edit, show_on_site: e.target.checked })} /> {t('wxShowOnSite')}</label>
          <label className="check"><input type="checkbox" checked={edit.is_active} onChange={(e) => setEdit({ ...edit, is_active: e.target.checked })} /> {t('wxActive')}</label>
          <div className="row gap wide"><button className="btn primary" onClick={() => void save()}>{t('save')}</button><button className="btn ghost" onClick={() => setEdit(null)}>{t('cancel')}</button></div>
        </div>
      )}
      <div className="card flush"><table className="list">
        <thead><tr><th>{t('wxCode')}</th><th>{t('wxTitle')}</th><th>{t('wxDiscount')}</th><th>{t('wxEnds')}</th><th className="num">{t('wxUsed')}</th><th /></tr></thead>
        <tbody>{list.map((c) => (
          <tr key={c.id} className={c.is_active ? '' : 'muted'}>
            <td className="mono">{c.code ?? <span className="small">{t('wxAutoOffer')}</span>}</td><td>{c.title}{!c.show_on_site && <span className="small muted"> · {t('wxHidden')}</span>}</td>
            <td className="small">{describe(c)}</td><td className="small">{c.ends_at ? inDate(c.ends_at.slice(0, 10)) : '—'}</td>
            <td className="num">{c.used ?? 0}{c.max_uses ? ` / ${c.max_uses}` : ''}</td>
            <td className="nowrap"><button className="btn ghost mini" onClick={() => { setEdit(c); setAuto(c.code == null); }}>✎</button>
              <button className="btn ghost mini" onClick={() => void supabase.from('shop_coupon').update({ is_active: !c.is_active }).eq('id', c.id!).then(load)}>{c.is_active ? '⏸' : '▶'}</button></td>
          </tr>))}
          {list.length === 0 && <tr><td className="muted pad" colSpan={6}>{t('wxNoCoupons')}</td></tr>}</tbody>
      </table></div>
    </div>
  );
}

// ---------------- occasions + lookbook + store info ----------------
function Occasions() {
  const { t } = useSession();
  const [x, save] = useSiteX();
  const [msg, setMsg] = useState('');
  const [prods, setProds] = useState<{ id: string; name: string }[]>([]);
  const [spotFor, setSpotFor] = useState<number | null>(null);
  useEffect(() => { void fetchAll<{ id: string; name: string }>((a, b) => supabase.from('product').select('id,name').eq('is_active', true).order('name').range(a, b) as never).then((r) => setProds(r.data)); }, []);
  if (!x) return <p className="muted">{t('loading')}</p>;
  const set = (v: Partial<SiteX>) => void save({ ...x, ...v }).then((e) => setMsg(e ?? t('saved')));
  async function upload(f: File, done: (path: string) => void) {
    const path = photoPath('site');
    const { error } = await supabase.storage.from('shop').upload(path, await shrinkImage(f, 1800), { contentType: 'image/jpeg' });
    if (error) setMsg(error.message); else done(path);
  }
  return (
    <div>
      <span className="msg">{msg}</span>
      <div className="card">
        <h3>{t('wxOccasions')}</h3>
        <p className="small muted">{t('wxOccasionHelp')}</p>
        {x.occasions.map((o, i) => (
          <div key={i} className="row gap wrap" style={{ marginBottom: 8 }}>
            {o.path ? <img src={shopImageUrl(o.path)} alt="" width={56} height={42} style={{ objectFit: 'cover', borderRadius: 6 }} /> : <span className="muted small">—</span>}
            <input value={o.name} maxLength={30} onChange={(e) => { const occ = [...x.occasions]; occ[i] = { ...o, name: e.target.value }; void save({ ...x, occasions: occ }); }} />
            <label className="btn ghost mini">📷 {t('wxPhoto')}<input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f, (p) => { const occ = [...x.occasions]; occ[i] = { ...o, path: p }; set({ occasions: occ }); }); }} /></label>
            <button className="btn ghost mini" onClick={() => set({ occasions: x.occasions.filter((_, j) => j !== i) })}>✕</button>
          </div>
        ))}
        <button className="btn mini" onClick={() => set({ occasions: [...x.occasions, { name: 'New occasion', path: null }] })}>＋ {t('wxAddOccasion')}</button>
      </div>
      <div className="card">
        <h3>{t('wxLookbook')}</h3>
        <p className="small muted">{t('wxLookbookHelp')}</p>
        {x.lookbook.map((l, i) => (
          <div key={i} className="card" style={{ background: '#faf7fc' }}>
            <div className="row gap wrap">
              <img src={shopImageUrl(l.path)} alt="" width={80} height={100} style={{ objectFit: 'cover', borderRadius: 8 }} />
              <div className="grow">
                <input value={l.title} placeholder={t('wxTitle')} onChange={(e) => { const lb = [...x.lookbook]; lb[i] = { ...l, title: e.target.value }; void save({ ...x, lookbook: lb }); }} />
                <input value={l.text ?? ''} placeholder={t('wxLookText')} onChange={(e) => { const lb = [...x.lookbook]; lb[i] = { ...l, text: e.target.value }; void save({ ...x, lookbook: lb }); }} />
                <div className="small">{l.product_ids.map((id) => <span key={id} className="chip">{prods.find((p) => p.id === id)?.name ?? '?'} <button className="link" onClick={() => { const lb = [...x.lookbook]; lb[i] = { ...l, product_ids: l.product_ids.filter((p) => p !== id) }; set({ lookbook: lb }); }}>✕</button></span>)}</div>
                <select value="" onChange={(e) => { if (!e.target.value) return; const lb = [...x.lookbook]; lb[i] = { ...l, product_ids: [...l.product_ids, e.target.value] }; set({ lookbook: lb }); }}>
                  <option value="">＋ {t('wxAddProduct')}</option>{prods.filter((p) => !l.product_ids.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                <button className="btn ghost mini" onClick={() => setSpotFor(spotFor === i ? null : i)}>◉ {t('wxSpots')} ({(l.spots ?? []).length})</button>
                {spotFor === i && <SpotEditor path={l.path} spots={l.spots ?? []} prods={prods} onChange={(sp) => { const lb = [...x.lookbook]; lb[i] = { ...l, spots: sp, product_ids: [...new Set([...l.product_ids, ...sp.map((z) => z.product_id)])] }; set({ lookbook: lb }); }} />}
              </div>
              <button className="btn ghost mini" onClick={() => set({ lookbook: x.lookbook.filter((_, j) => j !== i) })}>✕</button>
            </div>
          </div>
        ))}
        <label className="btn mini">📷 ＋ {t('wxAddLook')}<input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f, (p) => set({ lookbook: [...x.lookbook, { title: 'New look', path: p, product_ids: [] }] })); }} /></label>
      </div>
      <HeroCard x={x} set={set} upload={upload} />
      <ServicesCard x={x} set={set} />
      <BookingCard x={x} set={set} />
      <CurrencyCard x={x} set={set} />
      <div className="card">
        <h3>🧩 {t('wxSets')}</h3>
        <p className="small muted">{t('wxSetsHelp')}</p>
        {(x.sets ?? []).map((st, i) => {
          const upd = (v: Partial<NonNullable<SiteX['sets']>[number]>) => { const ss = [...(x.sets ?? [])]; ss[i] = { ...st, ...v }; set({ sets: ss }); };
          return (
            <div key={i} className="card" style={{ background: '#faf7fc' }}>
              <div className="row gap wrap">
                <div className="grow">
                  <input value={st.title} placeholder={t('wxTitle')} onChange={(e) => upd({ title: e.target.value })} />
                  <input value={st.text ?? ''} placeholder={t('wxSetText')} onChange={(e) => upd({ text: e.target.value })} />
                  <div className="small">{st.product_ids.map((id) => <span key={id} className="chip">{prods.find((p) => p.id === id)?.name ?? '?'} <button className="link" onClick={() => upd({ product_ids: st.product_ids.filter((p) => p !== id) })}>✕</button></span>)}</div>
                  <select value="" onChange={(e) => { if (e.target.value) upd({ product_ids: [...st.product_ids, e.target.value] }); }}>
                    <option value="">＋ {t('wxAddProduct')}</option>{prods.filter((p) => !st.product_ids.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                </div>
                <button className="btn ghost mini" onClick={() => set({ sets: (x.sets ?? []).filter((_, j) => j !== i) })}>✕</button>
              </div>
            </div>);
        })}
        <button className="btn mini" onClick={() => set({ sets: [...(x.sets ?? []), { title: 'Complete the set', product_ids: [] }] })}>＋ {t('wxAddSet')}</button>
      </div>
      <div className="card">
        <h3>{t('wxStoreInfo')}</h3>
        <label>{t('wxHours')}<input value={x.hours ?? ''} onChange={(e) => void save({ ...x, hours: e.target.value })} /></label>
        <p className="small muted">{t('wxTrust')}</p>
        {(x.trust ?? ['', '', '', '']).map((tr, i) => <input key={i} value={tr} maxLength={50} onChange={(e) => { const tt = [...(x.trust ?? ['', '', '', ''])]; tt[i] = e.target.value; void save({ ...x, trust: tt }); }} />)}
      </div>
    </div>
  );
}

// ---------------- product occasion tags + video ----------------
function ProductTags() {
  const { t } = useSession();
  const [x] = useSiteX();
  const [list, setList] = useState<{ id: string; name: string; web_tags: string[]; web_video: string | null }[]>([]);
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => { void fetchAll<{ id: string; name: string; web_tags: string[]; web_video: string | null }>((a, b) => supabase.from('product').select('id,name,web_tags,web_video').eq('is_active', true).order('name').range(a, b) as never).then((r) => setList(r.data)); }, []);
  const shown = useMemo(() => list.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase())), [list, q]);
  async function upd(id: string, v: { web_tags?: string[]; web_video?: string | null }) {
    const { error } = await supabase.from('product').update(v).eq('id', id);
    if (error) { setMsg(error.message); return; }
    setList((l) => l.map((p) => (p.id === id ? { ...p, ...v } : p))); setMsg(t('saved'));
  }
  const occ = x?.occasions.map((o) => o.name) ?? [];
  return (
    <div>
      <div className="row gap"><input className="grow" type="search" placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} /><span className="msg">{msg}</span></div>
      <p className="small muted">{t('wxTagsHelp')}</p>
      <div className="card flush"><table className="list"><thead><tr><th>{t('products')}</th><th>{t('wxOccasions')}</th><th>{t('wxVideoCall')}</th></tr></thead>
        <tbody>{shown.map((p) => (
          <tr key={p.id}>
            <td>{p.name}</td>
            <td>{occ.map((o) => <label key={o} className="chip check"><input type="checkbox" checked={p.web_tags.includes(o)} onChange={(e) => void upd(p.id, { web_tags: e.target.checked ? [...p.web_tags, o] : p.web_tags.filter((x2) => x2 !== o) })} /> {o}</label>)}</td>
            <td><input defaultValue={p.web_video ?? ''} placeholder="https://youtu.be/…" onBlur={(e) => { const v = e.target.value.trim() || null; if (v !== p.web_video) { if (v && !/^https:\/\//.test(v)) { setMsg(t('wxVideoBad')); return; } void upd(p.id, { web_video: v }); } }} /></td>
          </tr>))}</tbody></table></div>
    </div>
  );
}

// ---------------- size charts ----------------
function Charts() {
  const { t } = useSession();
  const [x, save] = useSiteX();
  const [cats, setCats] = useState<string[]>([]);
  const [msg, setMsg] = useState('');
  useEffect(() => { void supabase.from('category').select('name').eq('is_active', true).order('sort_order').then(({ data }) => setCats((data ?? []).map((c: { name: string }) => c.name))); }, []);
  if (!x) return <p className="muted">{t('loading')}</p>;
  return (
    <div>
      <p className="small muted">{t('wxChartHelp')}</p><span className="msg">{msg}</span>
      {cats.map((c) => (
        <div key={c} className="card">
          <h3>{c}</h3>
          <textarea rows={5} className="mono" style={{ width: '100%' }} placeholder={'Size | Bust (in) | Length (in)\nM | 36 | 44\nL | 38 | 44'} defaultValue={x.size_charts[c] ?? ''}
            onBlur={(e) => { const v = e.target.value.trim(); const sc = { ...x.size_charts }; if (v) sc[c] = v; else delete sc[c]; void save({ ...x, size_charts: sc }).then((er) => setMsg(er ?? t('saved'))); }} />
        </div>
      ))}
    </div>
  );
}

// ---------------- reviews ----------------
function ReviewsAdmin() {
  const { t } = useSession();
  const [list, setList] = useState<{ id: string; name: string; mobile: string; rating: number; body: string | null; status: string; created_at: string; product: { name: string } | null }[]>([]);
  const load = () => void supabase.from('product_review').select('id,name,mobile,rating,body,status,created_at,product(name)').order('created_at', { ascending: false }).limit(300).then(({ data }) => setList((data as never) ?? []));
  useEffect(load, []);
  return (
    <div className="card flush"><table className="list"><tbody>
      {list.map((r) => (
        <tr key={r.id} className={r.status === 'hidden' ? 'muted' : ''}>
          <td className="nowrap">{'★'.repeat(r.rating)}<span className="muted">{'★'.repeat(5 - r.rating)}</span></td>
          <td><b>{r.product?.name}</b><div>{r.body ?? '—'}</div><div className="small muted">{r.name} · {r.mobile} · {inDate(r.created_at.slice(0, 10))}</div></td>
          <td><button className="btn ghost mini" onClick={() => void supabase.from('product_review').update({ status: r.status === 'shown' ? 'hidden' : 'shown' }).eq('id', r.id).then(load)}>{r.status === 'shown' ? t('wxHide') : t('wxShow')}</button></td>
        </tr>))}
      {list.length === 0 && <tr><td className="muted pad">{t('wxNoReviews')}</td></tr>}
    </tbody></table></div>
  );
}

// ---------------- back-in-stock requests ----------------
function NotifyAdmin() {
  const { t } = useSession();
  const [list, setList] = useState<{ id: string; mobile: string; name: string | null; created_at: string; notified_at: string | null; variant_id: string }[]>([]);
  const [cat, setCat] = useState<Map<string, { name: string; size: string; colour: string | null; stock: number; product_id: string; colour_id: string | null }>>(new Map());
  const load = async () => {
    const { data } = await supabase.from('stock_notify').select('*').order('created_at', { ascending: false }).limit(500);
    const rows = (data as typeof list) ?? [];
    setList(rows);
    const ids = [...new Set(rows.map((r) => r.variant_id))];
    if (ids.length) {
      const { data: c } = await supabase.from('catalogue').select('variant_id,product_name,size,colour,stock_qty,product_id,colour_id').in('variant_id', ids);
      setCat(new Map(((c ?? []) as { variant_id: string; product_name: string; size: string; colour: string | null; stock_qty: number; product_id: string; colour_id: string | null }[])
        .map((x) => [x.variant_id, { name: x.product_name, size: x.size, colour: x.colour, stock: x.stock_qty, product_id: x.product_id, colour_id: x.colour_id }])));
    }
  };
  useEffect(() => { void load(); }, []);
  return (
    <div>
      <p className="small muted">{t('wxNotifyHelp')}</p>
      <div className="card flush"><table className="list"><tbody>
        {list.map((r) => {
          const v = cat.get(r.variant_id);
          const link = `${location.origin}${import.meta.env.BASE_URL}shop.html#/p/${v?.product_id}/${v?.colour_id ?? '-'}`;
          const text = `Hello${r.name ? ` ${r.name}` : ''}, good news from Sri Lashmi Narayana Silks & Readymades! ${v?.name ?? 'Your item'} ${[v?.colour, v?.size].filter(Boolean).join(' ')} is back in stock. Order here: ${link}`;
          return (
            <tr key={r.id} className={r.notified_at ? 'muted' : ''}>
              <td><b>{v?.name ?? '…'}</b> <span className="small">{[v?.colour, v?.size].filter(Boolean).join(' · ')}</span><div className="small muted">{r.name ?? ''} {r.mobile} · {inDate(r.created_at.slice(0, 10))}</div></td>
              <td className="num">{v ? (v.stock > 0 ? <span className="ok-text">{v.stock} {t('wxInStock')}</span> : <span className="warn">{t('wxStillOut')}</span>) : ''}</td>
              <td className="nowrap">{v && v.stock > 0 && !r.notified_at && <a className="btn mini" href={whatsappUrl(r.mobile, text)} target="_blank" rel="noreferrer"
                onClick={() => void supabase.from('stock_notify').update({ notified_at: new Date().toISOString() }).eq('id', r.id).then(() => void load())}>💬 {t('wxTellCustomer')}</a>}
                {r.notified_at && <span className="small">✓ {inDate(r.notified_at.slice(0, 10))}</span>}</td>
            </tr>
          );
        })}
        {list.length === 0 && <tr><td className="muted pad">{t('wxNoNotify')}</td></tr>}
      </tbody></table></div>
    </div>
  );
}

// ---------------- festival scroll hero ----------------
function HeroCard({ x, set, upload }: { x: SiteX; set: (v: Partial<SiteX>) => void; upload: (f: File, done: (path: string) => void) => Promise<void> }) {
  const { t } = useSession();
  const h: Hero = x.hero ?? { on: false, theme: 'deepavali', title: '' };
  const put = (v: Partial<Hero>) => set({ hero: { ...h, ...v } });
  const themes: Hero['theme'][] = ['deepavali', 'pongal', 'wedding', 'plain'];
  return (
    <div className="card">
      <h3>🪔 {t('wxHero')}</h3>
      <p className="small muted">{t('wxHeroHelp')}</p>
      <label className="inline-check"><input type="checkbox" checked={h.on} onChange={(e) => put({ on: e.target.checked })} /> {t('wxHeroOn')}</label>
      <div className="row gap wrap">{themes.map((th) => <button key={th} className={h.theme === th ? 'chip on' : 'chip'} onClick={() => put({ theme: th })}>{t(`wxTheme_${th}` as never)}</button>)}</div>
      <div className="grid2">
        <label>{t('wxKicker')}<input value={h.kicker ?? ''} placeholder="Deepavali collection" onChange={(e) => put({ kicker: e.target.value })} /></label>
        <label>{t('wxTitle')}<input value={h.title} placeholder="Silks that glow like diyas" onChange={(e) => put({ title: e.target.value })} /></label>
        <label>{t('wxSubtitle')}<input value={h.subtitle ?? ''} placeholder="Kanchipuram, soft silk & festive kurtis — new this week" onChange={(e) => put({ subtitle: e.target.value })} /></label>
        <label>{t('wxButton')}<input value={h.cta ?? ''} placeholder="Shop the collection" onChange={(e) => put({ cta: e.target.value })} /></label>
        <label>{t('wxLink')}<input value={h.link ?? ''} placeholder="#/o/Festival" onChange={(e) => put({ link: e.target.value })} /></label>
      </div>
      <div className="row gap wrap">
        {(['fg', 'bg'] as const).map((k) => (
          <span key={k} className="row gap">
            {h[k] ? <img src={shopImageUrl(h[k]!)} alt="" width={56} height={70} style={{ objectFit: 'cover', borderRadius: 6 }} /> : <span className="muted small">—</span>}
            <label className="btn ghost mini">📷 {k === 'fg' ? t('wxHeroFg') : t('wxHeroBg')}<input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f, (p) => put({ [k]: p })); }} /></label>
            {h[k] && <button className="btn ghost mini" onClick={() => put({ [k]: null })}>✕</button>}
          </span>))}
      </div>
      <p className="small muted">{t('wxHeroTip')}</p>
    </div>
  );
}

// ---------------- lookbook tap-points ----------------
function SpotEditor({ path, spots, prods, onChange }: { path: string; spots: Spot[]; prods: { id: string; name: string }[]; onChange: (s: Spot[]) => void }) {
  const { t } = useSession();
  const [pid, setPid] = useState('');
  return (
    <div className="spot-ed">
      <div className="row gap wrap small">
        <select value={pid} onChange={(e) => setPid(e.target.value)}><option value="">{t('wxSpotPick')}</option>{prods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <span className="muted">{pid ? t('wxSpotClick') : t('wxSpotFirst')}</span>
      </div>
      <div className="spot-img" onClick={(e) => {
        if (!pid) return;
        const r = e.currentTarget.getBoundingClientRect();
        onChange([...spots, { x: Math.round(((e.clientX - r.left) / r.width) * 1000) / 10, y: Math.round(((e.clientY - r.top) / r.height) * 1000) / 10, product_id: pid }]);
      }}>
        <img src={shopImageUrl(path)} alt="" />
        {spots.map((sp, i) => <span key={i} className="spot-dot" style={{ left: `${sp.x}%`, top: `${sp.y}%` }} title={prods.find((p) => p.id === sp.product_id)?.name}>{i + 1}</span>)}
      </div>
      {spots.map((sp, i) => <div key={i} className="small">{i + 1}. {prods.find((p) => p.id === sp.product_id)?.name ?? '?'} <button className="link" onClick={() => onChange(spots.filter((_, j) => j !== i))}>✕</button></div>)}
    </div>
  );
}

// ---------------- saree finishing / stitching services ----------------
function ServicesCard({ x, set }: { x: SiteX; set: (v: Partial<SiteX>) => void }) {
  const { t } = useSession();
  const list = x.services ?? [];
  const upd = (i: number, v: Partial<NonNullable<SiteX['services']>[number]>) => { const l = [...list]; l[i] = { ...l[i], ...v }; set({ services: l }); };
  return (
    <div className="card">
      <h3>🪡 {t('wxServices')}</h3>
      <p className="small muted">{t('wxServicesHelp')}</p>
      {list.map((sv, i) => (
        <div key={sv.id} className="row gap wrap" style={{ marginBottom: 8 }}>
          <input value={sv.label} style={{ minWidth: 200 }} onChange={(e) => upd(i, { label: e.target.value })} />
          <label className="small">₹<input className="tiny" inputMode="numeric" style={{ width: 80 }} value={String(sv.price / 100)} onChange={(e) => upd(i, { price: Math.max(0, Math.round(Number(e.target.value || 0) * 100)) })} /></label>
          <input className="grow" value={sv.groups.join(', ')} placeholder={t('wxServiceGroups')} onChange={(e) => upd(i, { groups: e.target.value.split(',').map((g) => g.trim()).filter(Boolean) })} />
          <label className="inline-check small"><input type="checkbox" checked={!!sv.measure} onChange={(e) => upd(i, { measure: e.target.checked })} /> {t('wxAskMeasure')}</label>
          <button className="btn ghost mini" onClick={() => set({ services: list.filter((_, j) => j !== i) })}>✕</button>
        </div>))}
      <div className="row gap wrap">
        <button className="btn mini" onClick={() => set({ services: [...list, { id: crypto.randomUUID().slice(0, 8), label: 'Fall & pico', price: 0, groups: ['Sarees'] }] })}>＋ {t('wxAddService')}</button>
        {!list.length && <button className="btn ghost mini" onClick={() => set({ services: [
          { id: 'fallpico', label: 'Fall & pico', price: 0, groups: ['Sarees'] },
          { id: 'blouse', label: 'Blouse stitching', price: 45000, groups: ['Sarees'], measure: true },
          { id: 'tassels', label: 'Pallu tassels (kuchu)', price: 15000, groups: ['Sarees'] }] })}>✨ {t('wxServiceDefaults')}</button>}
      </div>
    </div>
  );
}

// ---------------- video call / store visit booking settings ----------------
function BookingCard({ x, set }: { x: SiteX; set: (v: Partial<SiteX>) => void }) {
  const { t } = useSession();
  const b = x.booking ?? { on: true, video: true, visit: true, slots: ['10:00 – 11:00', '11:00 – 12:00', '12:00 – 1:00', '4:00 – 5:00', '5:00 – 6:00', '6:00 – 7:00'], days_off: [] };
  const put = (v: Partial<typeof b>) => set({ booking: { ...b, ...v } });
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return (
    <div className="card">
      <h3>📹 {t('wxBooking')}</h3>
      <p className="small muted">{t('wxBookingHelp')}</p>
      <div className="row gap wrap">
        <label className="inline-check"><input type="checkbox" checked={b.on} onChange={(e) => put({ on: e.target.checked })} /> {t('wxBookingOn')}</label>
        <label className="inline-check"><input type="checkbox" checked={b.video} onChange={(e) => put({ video: e.target.checked })} /> 📹 {t('wxVideoCall')}</label>
        <label className="inline-check"><input type="checkbox" checked={b.visit} onChange={(e) => put({ visit: e.target.checked })} /> 🏬 {t('wxStoreVisit')}</label>
      </div>
      <label>{t('wxSlots')}<input value={b.slots.join(' ; ')} onChange={(e) => put({ slots: e.target.value.split(';').map((v) => v.trim()).filter(Boolean) })} /></label>
      <div className="row gap wrap small">{t('wxDaysOff')}: {days.map((d, i) => (
        <label key={d} className="inline-check"><input type="checkbox" checked={(b.days_off ?? []).includes(i)} onChange={(e) => put({ days_off: e.target.checked ? [...(b.days_off ?? []), i] : (b.days_off ?? []).filter((z) => z !== i) })} /> {d}</label>))}</div>
      <label>{t('wxBookingNote')}<input value={b.note ?? ''} placeholder="We call from 7598201999 on WhatsApp video." onChange={(e) => put({ note: e.target.value })} /></label>
    </div>
  );
}

// ---------------- approximate prices abroad ----------------
function CurrencyCard({ x, set }: { x: SiteX; set: (v: Partial<SiteX>) => void }) {
  const { t } = useSession();
  const list = x.currencies ?? [];
  const upd = (i: number, v: Partial<NonNullable<SiteX['currencies']>[number]>) => { const l = [...list]; l[i] = { ...l[i], ...v }; set({ currencies: l }); };
  return (
    <div className="card">
      <h3>🌍 {t('wxCurrencies')}</h3>
      <p className="small muted">{t('wxCurrenciesHelp')}</p>
      {list.map((c, i) => (
        <div key={i} className="row gap wrap" style={{ marginBottom: 6 }}>
          <input className="tiny" style={{ width: 70 }} value={c.code} onChange={(e) => upd(i, { code: e.target.value.toUpperCase().slice(0, 3) })} />
          <input className="tiny" style={{ width: 50 }} value={c.symbol} onChange={(e) => upd(i, { symbol: e.target.value.slice(0, 3) })} />
          <label className="small">₹100 = <input className="tiny" style={{ width: 80 }} inputMode="decimal" value={String(+(c.rate * 100).toFixed(4))} onChange={(e) => upd(i, { rate: Math.max(0, Number(e.target.value || 0) / 100) })} /> {c.code}</label>
          <button className="btn ghost mini" onClick={() => set({ currencies: list.filter((_, j) => j !== i) })}>✕</button>
        </div>))}
      <div className="row gap wrap">
        <button className="btn mini" onClick={() => set({ currencies: [...list, { code: 'USD', symbol: '$', rate: 0.0115 }] })}>＋ {t('wxAddCurrency')}</button>
        {!list.length && <button className="btn ghost mini" onClick={() => set({ currencies: [{ code: 'USD', symbol: '$', rate: 0.0115 }, { code: 'AED', symbol: 'AED ', rate: 0.0423 }, { code: 'SGD', symbol: 'S$', rate: 0.0151 }, { code: 'MYR', symbol: 'RM', rate: 0.0505 }, { code: 'GBP', symbol: '£', rate: 0.0091 }] })}>✨ {t('wxCurrencyDefaults')}</button>}
      </div>
    </div>
  );
}

// ---------------- bookings from the website ----------------
interface Appt { id: string; kind: 'video' | 'visit' | 'callback'; name: string; mobile: string; day: string; slot: string; looking_for: string | null; product_id: string | null; lang: string; status: string; owner_note: string | null; created_at: string; product?: { name: string } | null }
function Bookings() {
  const { t } = useSession();
  const [list, setList] = useState<Appt[] | null>(null);
  const [all, setAll] = useState(false);
  const [msg, setMsg] = useState('');
  async function load() {
    let q = supabase.from('shop_appointment').select('*, product(name)').order('day').order('created_at');
    if (!all) q = q.gte('day', new Date(Date.now() - 864e5).toISOString().slice(0, 10)).in('status', ['new', 'confirmed']);
    const { data, error } = await q.limit(300);
    if (error) setMsg(error.message); else setList(data as Appt[]);
  }
  useEffect(() => { void load(); }, [all]); // eslint-disable-line react-hooks/exhaustive-deps
  async function status(a: Appt, st: string) {
    const { error } = await supabase.from('shop_appointment').update({ status: st }).eq('id', a.id);
    if (error) setMsg(error.message); else void load();
  }
  const waMsg = (a: Appt) => `https://wa.me/91${a.mobile}?text=${encodeURIComponent(a.kind === 'callback' ? (a.lang === 'ta'
    ? `வணக்கம் ${a.name}, ஸ்ரீ லஷ்மி நாராயணா சில்க்ஸ். நீங்கள் கேட்டபடி அழைக்கிறோம் — பேச வசதியான நேரம் சொல்லுங்கள்.`
    : `Hello ${a.name}, this is Sri Lashmi Narayana Silks. You asked us to call you back — when is a good time to talk?`) : a.lang === 'ta'
    ? `வணக்கம் ${a.name}, ஸ்ரீ லஷ்மி நாராயணா சில்க்ஸ். உங்கள் ${a.kind === 'video' ? 'வீடியோ அழைப்பு' : 'கடை வருகை'} ${new Date(a.day).toLocaleDateString('ta-IN', { day: 'numeric', month: 'long' })} ${a.slot} உறுதி செய்யப்பட்டது.`
    : `Hello ${a.name}, this is Sri Lashmi Narayana Silks. Your ${a.kind === 'video' ? 'video call' : 'store visit'} on ${new Date(a.day).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })} at ${a.slot} is confirmed.`)}`;
  if (!list) return <p className="muted">{msg || t('loading')}</p>;
  return (
    <div>
      <div className="row gap wrap"><label className="inline-check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> {t('wxShowAll')}</label><span className="msg">{msg}</span></div>
      <p className="small muted">{t('wxBookingsHelp')}</p>
      <div className="card flush"><table className="list">
        <thead><tr><th>{t('date')}</th><th>{t('type')}</th><th>{t('customer')}</th><th>{t('wxLookingFor')}</th><th>{t('status')}</th><th /></tr></thead>
        <tbody>{list.map((a) => (
          <tr key={a.id} className={a.status === 'cancelled' || a.status === 'done' ? 'dim' : ''}>
            <td><b>{new Date(a.day).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</b><div className="small">{a.slot}</div></td>
            <td>{a.kind === 'video' ? '📹 ' + t('wxVideoCall') : a.kind === 'callback' ? '📞 ' + t('wxCallBack') : '🏬 ' + t('wxStoreVisit')}</td>
            <td>{a.name}<div className="small mono">{a.mobile}{a.lang === 'ta' ? ' · தமிழ்' : ''}</div></td>
            <td className="small">{a.looking_for}{a.product?.name ? <div className="muted">🛍 {a.product.name}</div> : null}</td>
            <td><span className={`pill ${a.status === 'new' ? 'warn' : ''}`}>{t(`appt_${a.status}` as never)}</span></td>
            <td className="nowrap">
              <a className="btn mini" href={waMsg(a)} target="_blank" rel="noreferrer" onClick={() => a.status === 'new' && void status(a, 'confirmed')}>💬 {t('wxConfirmWa')}</a>
              {a.kind === 'callback' && <a className="btn primary mini" href={`tel:+91${a.mobile}`} onClick={() => void status(a, 'done')}>📞 {t('wxCallNow')}</a>}
              {a.kind === 'video' && <a className="btn ghost mini" href={`https://wa.me/91${a.mobile}`} target="_blank" rel="noreferrer">📹 {t('wxOpenChat')}</a>}
              {a.status !== 'done' && <button className="btn ghost mini" onClick={() => void status(a, 'done')}>✓</button>}
              {a.status !== 'cancelled' && <button className="btn ghost mini" onClick={() => void status(a, 'cancelled')}>✕</button>}
            </td>
          </tr>))}
          {list.length === 0 && <tr><td colSpan={6} className="muted pad">{t('wxNoBookings')}</td></tr>}</tbody>
      </table></div>
    </div>
  );
}
