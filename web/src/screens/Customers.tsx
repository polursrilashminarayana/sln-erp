import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { fetchAll } from '../lib/fetchAll';
import { rs, toPaise } from '../lib/gst';
import { inDate } from '../lib/format';
import { whatsappUrl } from '../components/Receipt';
import { cardUrl } from '../lib/card';
import {
  DEFAULT_LOYALTY, daysBetween, daysUntilYearly, describeFilter, fillTemplate, matches, TEMPLATES, tierOf,
  type Cust, type Filter, type LoyaltyCfg,
} from '../lib/crm';

type Tab = 'list' | 'reminders' | 'campaigns' | 'feedback' | 'loyalty';
interface Fb { bill_id: string; rating: number; comment: string | null; created_at: string; followed_up_at: string | null; follow_note: string | null;
  bill: { bill_no: string; bill_date: string; customer_id: string | null; staff: { name: string } | null } | null }
interface Camp { id: string; name: string; message: string; filter: Filter; created_at: string; campaign_send: { customer_id: string }[] }
interface Seg { id: string; name: string; filter: Filter }

const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const SHOP = 'Sri Lashmi Narayana Silks & Readymades';

export default function Customers() {
  const { t } = useSession();
  const [tab, setTab] = useState<Tab>('list');
  const [custs, setCusts] = useState<Cust[]>([]);
  const [cfg, setCfg] = useState<LoyaltyCfg>(DEFAULT_LOYALTY);
  const [dues, setDues] = useState<Record<string, number>>({});
  const [fbs, setFbs] = useState<Fb[]>([]);
  const [camps, setCamps] = useState<Camp[]>([]);
  const [segs, setSegs] = useState<Seg[]>([]);
  const [filter, setFilter] = useState<Filter>({});
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState('');

  async function load() {
    const [c, l, d, f, cp, sg] = await Promise.all([
      fetchAll<Cust>((a, b) => supabase.from('customer_stats').select('*').order('id').range(a, b) as never),
      supabase.from('setting').select('value').eq('key', 'loyalty').maybeSingle(),
      supabase.from('customer_due').select('customer_id,due').gt('due', 0),
      supabase.from('feedback').select('bill_id,rating,comment,created_at,followed_up_at,follow_note,bill:sale_bill(bill_no,bill_date,customer_id,staff(name))').order('created_at', { ascending: false }).limit(500),
      supabase.from('campaign').select('id,name,message,filter,created_at,campaign_send(customer_id)').order('created_at', { ascending: false }),
      supabase.from('segment').select('*').order('name'),
    ]);
    setCusts(c.data ?? []);
    if (l.data) setCfg({ ...DEFAULT_LOYALTY, ...(l.data as { value: LoyaltyCfg }).value });
    setDues(Object.fromEntries(((d.data ?? []) as { customer_id: string; due: number }[]).map((x) => [x.customer_id, x.due])));
    setFbs((f.data as unknown as Fb[]) ?? []); setCamps((cp.data as unknown as Camp[]) ?? []); setSegs((sg.data as Seg[]) ?? []);
  }
  useEffect(() => { void load(); }, []);

  const byId = useMemo(() => new Map(custs.map((c) => [c.id, c])), [custs]);
  const shown = useMemo(() => custs.filter((c) => matches(c, filter, today(), cfg.tiers))
    .sort((a, b) => (b.last_visit ?? '').localeCompare(a.last_visit ?? '') || b.spent - a.spent), [custs, filter, cfg]);

  const tabs: [Tab, string][] = [['list', `${t('customers')} (${custs.length})`], ['reminders', t('reminders')], ['campaigns', t('campaigns')],
    ['feedback', `${t('feedback')} (${fbs.length})`], ['loyalty', t('loyaltySetup')]];

  return (
    <section>
      <h1>{t('customers')}</h1>
      <div className="tabs">{tabs.map(([k, l]) => <button key={k} className={tab === k ? 'tab on' : 'tab'} onClick={() => { setTab(k); setOpen(null); }}>{l}</button>)}</div>
      <span className="msg">{msg}</span>

      {tab === 'list' && !open && (
        <>
          <FilterBar filter={filter} setFilter={setFilter} cfg={cfg} segs={segs} onSaveSeg={async (name) => {
            const { error } = await supabase.from('segment').upsert({ name, filter }, { onConflict: 'name' });
            setMsg(error ? error.message : t('saved')); void load();
          }} />
          <div className="row gap small muted">
            <span>{shown.length} {t('customers').toLowerCase()} · {rs(shown.reduce((s, c) => s + c.spent, 0))}</span>
            <span className="grow" />
            <button className="btn ghost mini" onClick={() => downloadCsv(shown, cfg)}>⬇ CSV</button>
            <button className="btn mini" disabled={shown.length === 0} onClick={() => { setTab('campaigns'); }}>{t('messageThisGroup')}</button>
          </div>
          <div className="card flush">
            <table className="list">
              <thead><tr><th>{t('name')}</th><th>{t('mobile')}</th><th>{t('tier')}</th><th className="num">{t('visits')}</th><th className="num">{t('spent')}</th>
                <th>{t('lastVisit')}</th><th className="num">{t('points')}</th></tr></thead>
              <tbody>
                {shown.slice(0, 300).map((c) => (
                  <tr key={c.id} className="click" onClick={() => setOpen(c.id)}>
                    <td><b>{c.name || '—'}</b>{c.area && <span className="muted small"> · {c.area}</span>}
                      {c.tags.map((x) => <span key={x} className="pill">#{x}</span>)}</td>
                    <td className="mono">{c.mobile}</td>
                    <td><TierChip name={tierOf(c.spend12, cfg.tiers)?.name} /></td>
                    <td className="num">{c.visits}</td><td className="num">{rs(c.spent)}</td>
                    <td>{c.last_visit ? inDate(c.last_visit) : '—'}</td><td className="num">{c.points}</td>
                  </tr>
                ))}
                {shown.length === 0 && <tr><td colSpan={7} className="muted pad">{t('noCustomers')}</td></tr>}
              </tbody>
            </table>
            {shown.length > 300 && <p className="small muted pad">{t('showingFirst')} 300 · {t('narrowSearch')}</p>}
          </div>
        </>
      )}
      {tab === 'list' && open && byId.get(open) && (
        <Customer360 c={byId.get(open)!} cfg={cfg} due={dues[open] ?? 0} onBack={() => setOpen(null)} onChanged={load} />
      )}

      {tab === 'reminders' && <Reminders custs={custs} dues={dues} fbs={fbs} byId={byId} cfg={cfg} onOpen={(id) => { setTab('list'); setOpen(id); }} />}
      {tab === 'campaigns' && <Campaigns custs={custs} camps={camps} cfg={cfg} filter={filter} setFilter={setFilter} segs={segs} reload={load} />}
      {tab === 'feedback' && <Feedback fbs={fbs} byId={byId} reload={load} onOpen={(id) => { setTab('list'); setOpen(id); }} />}
      {tab === 'loyalty' && <LoyaltySetup cfg={cfg} reload={load} />}
    </section>
  );
}

function TierChip({ name }: { name?: string }) {
  return name ? <span className={`tier t-${name.toLowerCase()}`}>{name}</span> : <span className="muted">—</span>;
}

function FilterBar({ filter, setFilter, cfg, segs, onSaveSeg }: { filter: Filter; setFilter: (f: Filter) => void; cfg: LoyaltyCfg; segs: Seg[]; onSaveSeg?: (name: string) => void }) {
  const { t } = useSession();
  const set = (p: Partial<Filter>) => setFilter({ ...filter, ...p });
  const num = (v: string) => (v === '' ? undefined : Math.max(0, Number(v)) || undefined);
  const parts = describeFilter(filter);
  return (
    <div className="card filters">
      <div className="row gap wrap">
        <input className="grow" placeholder={t('searchCustomers')} value={filter.q ?? ''} onChange={(e) => set({ q: e.target.value || undefined })} />
        <select value={filter.tier ?? ''} onChange={(e) => set({ tier: e.target.value || undefined })}>
          <option value="">{t('allTiers')}</option>{cfg.tiers.map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}</select>
        <select value="" onChange={(e) => { const s = segs.find((x) => x.id === e.target.value); if (s) setFilter(s.filter); }}>
          <option value="">{t('savedGroups')}…</option>{segs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
      </div>
      <div className="row gap wrap quick">
        <button className={filter.specialMonth ? 'chip on' : 'chip'} onClick={() => set({ specialMonth: !filter.specialMonth || undefined })}>🎂 {t('specialMonth')}</button>
        <button className={filter.lapsedDays === 90 ? 'chip on' : 'chip'} onClick={() => set({ lapsedDays: filter.lapsedDays === 90 ? undefined : 90, activeDays: undefined })}>{t('notVisited90')}</button>
        <button className={filter.activeDays === 30 ? 'chip on' : 'chip'} onClick={() => set({ activeDays: filter.activeDays === 30 ? undefined : 30, lapsedDays: undefined })}>{t('visited30')}</button>
        <button className={filter.minPoints ? 'chip on' : 'chip'} onClick={() => set({ minPoints: filter.minPoints ? undefined : cfg.min_redeem || 1 })}>{t('canUsePoints')}</button>
        <label className="small">{t('minSpend')} ₹<input className="w-num" inputMode="numeric" value={filter.minSpend ? filter.minSpend / 100 : ''} onChange={(e) => set({ minSpend: num(e.target.value) ? toPaise(e.target.value) : undefined })} /></label>
        <label className="small">{t('minVisits')}<input className="w-small" inputMode="numeric" value={filter.minVisits ?? ''} onChange={(e) => set({ minVisits: num(e.target.value) })} /></label>
        <label className="small">{t('area')}<input className="w-num" value={filter.area ?? ''} onChange={(e) => set({ area: e.target.value || undefined })} /></label>
        <label className="small">#<input className="w-num" value={filter.tag ?? ''} onChange={(e) => set({ tag: e.target.value || undefined })} /></label>
        {parts.length > 0 && <button className="link small" onClick={() => setFilter({})}>{t('clear')}</button>}
        {parts.length > 0 && onSaveSeg && <button className="link small" onClick={() => { const n = prompt(t('groupName'), parts.join(', ')); if (n?.trim()) onSaveSeg(n.trim()); }}>{t('saveGroup')}</button>}
      </div>
    </div>
  );
}

// ---------------- Customer 360 ----------------
interface Bill { id: string; bill_no: string; bill_date: string; net_total: number; status: string; staff: { name: string } | null }
interface Line { qty: number; variant: { size: string; product: { name: string } | null } | null }
interface Pt { id: number; kind: string; points: number; note: string | null; created_at: string }

function Customer360({ c, cfg, due, onBack, onChanged }: { c: Cust; cfg: LoyaltyCfg; due: number; onBack: () => void; onChanged: () => void }) {
  const { t } = useSession();
  const [bills, setBills] = useState<Bill[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [pts, setPts] = useState<Pt[]>([]);
  const [form, setForm] = useState({ name: c.name ?? '', birthday: c.birthday ?? '', anniversary: c.anniversary ?? '', area: c.area ?? '', tags: c.tags.join(', '), notes: c.notes ?? '', whatsapp_ok: c.whatsapp_ok });
  const [adj, setAdj] = useState({ points: '', note: '' });
  const [cardKey, setCardKey] = useState<string | null>(null);
  const [msg, setMsg] = useState('');

  async function load() {
    supabase.from('customer').select('card_key').eq('id', c.id).maybeSingle().then(({ data }) => setCardKey((data as { card_key: string } | null)?.card_key ?? null));
    const [b, l, p] = await Promise.all([
      supabase.from('sale_bill').select('id,bill_no,bill_date,net_total,status,staff(name)').eq('customer_id', c.id).order('billed_at', { ascending: false }).limit(200),
      supabase.from('sale_line').select('qty,variant:product_variant(size,product(name)),sale_bill!inner(customer_id,status)').eq('sale_bill.customer_id', c.id).eq('sale_bill.status', 'final').limit(1000),
      supabase.from('points_ledger').select('id,kind,points,note,created_at').eq('customer_id', c.id).order('id', { ascending: false }).limit(200),
    ]);
    setBills((b.data as unknown as Bill[]) ?? []); setLines((l.data as unknown as Line[]) ?? []); setPts((p.data as Pt[]) ?? []);
  }
  useEffect(() => { void load(); }, [c.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // what they buy: by product name and by size
  const byItem = new Map<string, number>(); const bySize = new Map<string, number>();
  for (const l of lines) {
    if (l.qty <= 0 || !l.variant) continue;
    const name = l.variant.product?.name ?? '—';
    byItem.set(name, (byItem.get(name) ?? 0) + l.qty);
    if (l.variant.size) bySize.set(l.variant.size, (bySize.get(l.variant.size) ?? 0) + l.qty);
  }
  const top = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const tier = tierOf(c.spend12, cfg.tiers);
  const next = cfg.tiers.filter((x) => x.min_spend > c.spend12).sort((a, b) => a.min_spend - b.min_spend)[0];

  async function save() {
    const { error } = await supabase.rpc('save_customer', { p: { mobile: c.mobile, name: form.name, birthday: form.birthday, anniversary: form.anniversary,
      area: form.area, notes: form.notes, whatsapp_ok: form.whatsapp_ok, tags: form.tags.split(',').map((x) => x.trim()).filter(Boolean) } });
    setMsg(error ? error.message : t('saved')); if (!error) onChanged();
  }
  async function adjust() {
    const n = Math.trunc(Number(adj.points));
    const { error } = await supabase.rpc('adjust_points', { p_customer: c.id, p_points: n, p_note: adj.note });
    setMsg(error ? error.message : t('saved')); if (!error) { setAdj({ points: '', note: '' }); void load(); onChanged(); }
  }

  return (
    <div>
      <button className="btn ghost" onClick={onBack}>‹ {t('back')}</button>
      <div className="c360">
        <div className="card">
          <h2>{c.name || c.mobile} <TierChip name={tier?.name} /></h2>
          <p className="mono">{c.mobile} {c.whatsapp_ok && <a className="btn ghost mini" target="_blank" rel="noreferrer" href={whatsappUrl(c.mobile, `Hello ${(c.name ?? '').split(' ')[0]}, `)}>WhatsApp</a>}
            {c.whatsapp_ok && cardKey && cfg.enabled && <a className="btn ghost mini" target="_blank" rel="noreferrer" href={whatsappUrl(c.mobile, `வணக்கம்! ${SHOP} – உங்கள் லாயல்டி கார்டு / Your loyalty card: ${cardUrl(cardKey)}`)}>🎟 {t('sendCard')}</a>}</p>
          <div className="kpis">
            <div><b>{c.visits}</b><span>{t('visits')}</span></div>
            <div><b>{rs(c.spent)}</b><span>{t('spent')}</span></div>
            <div><b>{rs(c.visits ? Math.round(c.spent / c.visits) : 0)}</b><span>{t('avgBill')}</span></div>
            <div><b>{c.points}</b><span>{t('points')} ({rs(c.points * cfg.point_value_paise)})</span></div>
            {due > 0 && <div className="bad"><b>{rs(due)}</b><span>{t('dueAmount')}</span></div>}
            {c.rating != null && <div><b>{c.rating} ★</b><span>{t('feedback')}</span></div>}
          </div>
          <p className="small muted">{t('firstVisit')} {c.first_visit ? inDate(c.first_visit) : '—'} · {t('lastVisit')} {c.last_visit ? inDate(c.last_visit) : '—'}
            {c.last_visit && ` (${daysBetween(c.last_visit, today())} ${t('daysAgo')})`}</p>
          {next && <p className="small">{t('spend12')}: {rs(c.spend12)} · {rs(next.min_spend - c.spend12)} {t('moreFor')} {next.name}</p>}
        </div>
        <div className="card">
          <h3>{t('details')}</h3>
          <div className="grid2">
            <label>{t('name')}<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label>{t('area')}<input value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })} /></label>
            <label>{t('birthday')}<input type="date" value={form.birthday} onChange={(e) => setForm({ ...form, birthday: e.target.value })} /></label>
            <label>{t('anniversaryDate')}<input type="date" value={form.anniversary} onChange={(e) => setForm({ ...form, anniversary: e.target.value })} /></label>
            <label>{t('tags')}<input value={form.tags} placeholder="wedding, saree lover" onChange={(e) => setForm({ ...form, tags: e.target.value })} /></label>
            <label className="row"><input type="checkbox" checked={form.whatsapp_ok} onChange={(e) => setForm({ ...form, whatsapp_ok: e.target.checked })} /> {t('whatsappOk')}</label>
          </div>
          <label>{t('notes')}<textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
          <button className="btn primary" onClick={save}>{t('save')}</button> <span className="msg">{msg}</span>
        </div>
      </div>
      <div className="c360">
        <div className="card">
          <h3>{t('whatTheyBuy')}</h3>
          {top(byItem).map(([k, v]) => <div key={k} className="tl small"><span>{k}</span><span>{v}</span></div>)}
          {bySize.size > 0 && <p className="small"><b>{t('sizes')}:</b> {top(bySize).map(([k, v]) => `${k} (${v})`).join(' · ')}</p>}
          {byItem.size === 0 && <p className="muted small">—</p>}
        </div>
        <div className="card">
          <h3>{t('pay_points')}</h3>
          <table className="list small"><tbody>
            {pts.slice(0, 12).map((p) => <tr key={p.id}><td>{inDate(p.created_at.slice(0, 10))}</td><td>{t(`pt_${p.kind}` as never)}</td><td>{p.note}</td><td className="num"><b>{p.points > 0 ? '+' : ''}{p.points}</b></td></tr>)}
          </tbody></table>
          <div className="row gap">
            <input className="w-small" inputMode="numeric" placeholder="±" value={adj.points} onChange={(e) => setAdj({ ...adj, points: e.target.value })} />
            <input className="grow" placeholder={t('reason')} value={adj.note} onChange={(e) => setAdj({ ...adj, note: e.target.value })} />
            <button className="btn mini" disabled={!Number(adj.points) || !adj.note.trim()} onClick={adjust}>{t('adjustPoints')}</button>
          </div>
        </div>
      </div>
      <div className="card flush">
        <table className="list">
          <thead><tr><th>{t('doc')}</th><th>{t('date')}</th><th>{t('servedBy')}</th><th className="num">{t('amount')}</th></tr></thead>
          <tbody>{bills.map((b) => <tr key={b.id} className={b.status === 'void' ? 'voided' : ''}><td className="mono small">{b.bill_no}</td><td>{inDate(b.bill_date)}</td><td>{b.staff?.name}</td><td className="num">{rs(b.net_total)}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------- Reminders ----------------
function Reminders({ custs, dues, fbs, byId, cfg, onOpen }: { custs: Cust[]; dues: Record<string, number>; fbs: Fb[]; byId: Map<string, Cust>; cfg: LoyaltyCfg; onOpen: (id: string) => void }) {
  const { t } = useSession();
  const d0 = today();
  const soon = (k: 'birthday' | 'anniversary') => custs.map((c) => ({ c, d: daysUntilYearly(c[k], d0) })).filter((x) => x.d != null && x.d <= 7).sort((a, b) => a.d! - b.d!);
  const lapsed = custs.filter((c) => c.last_visit && daysBetween(c.last_visit, d0) >= 90 && daysBetween(c.last_visit, d0) <= 365 && c.visits >= 2)
    .sort((a, b) => b.spent - a.spent).slice(0, 30);
  const dueList = Object.entries(dues).map(([id, due]) => ({ c: byId.get(id), due })).filter((x) => x.c).sort((a, b) => b.due - a.due);
  const unhappy = fbs.filter((f) => f.rating <= 3 && !f.followed_up_at && f.bill?.customer_id);

  const row = (c: Cust, extra: string, msg: string) => (
    <tr key={c.id + extra}>
      <td><button className="link" onClick={() => onOpen(c.id)}>{c.name || c.mobile}</button> <span className="muted small">{c.mobile}</span></td>
      <td>{extra}</td>
      <td>{c.whatsapp_ok ? <a className="btn mini" target="_blank" rel="noreferrer" href={whatsappUrl(c.mobile, msg)}>WhatsApp</a> : <span className="muted small">{t('noWhatsapp')}</span>}</td>
    </tr>
  );
  const fill = (tpl: string, c: Cust) => fillTemplate(tpl, c, SHOP, cfg);
  const when = (d: number) => (d === 0 ? t('todayWord') : `${t('inDays')} ${d}`);
  return (
    <div className="rem-grid">
      <div className="card"><h3>🎂 {t('birthdays')}</h3><table className="list"><tbody>
        {soon('birthday').map(({ c, d }) => row(c, when(d!), fill(TEMPLATES.birthday, c)))}
        {soon('birthday').length === 0 && <tr><td className="muted">{t('noneThisWeek')}</td></tr>}
      </tbody></table></div>
      <div className="card"><h3>💐 {t('anniversaries')}</h3><table className="list"><tbody>
        {soon('anniversary').map(({ c, d }) => row(c, when(d!), fill(TEMPLATES.anniversary, c)))}
        {soon('anniversary').length === 0 && <tr><td className="muted">{t('noneThisWeek')}</td></tr>}
      </tbody></table></div>
      <div className="card"><h3>{t('missYou')}</h3><p className="small muted">{t('missYouHelp')}</p><table className="list"><tbody>
        {lapsed.map((c) => row(c, `${daysBetween(c.last_visit!, d0)} ${t('daysAgo')} · ${rs(c.spent)}`, fill(TEMPLATES.lapsed, c)))}
        {lapsed.length === 0 && <tr><td className="muted">—</td></tr>}
      </tbody></table></div>
      <div className="card"><h3>{t('customerDues')}</h3><table className="list"><tbody>
        {dueList.map(({ c, due }) => row(c!, rs(due), fill(TEMPLATES.due, c!).replace('{due}', (due / 100).toLocaleString('en-IN'))))}
        {dueList.length === 0 && <tr><td className="muted">—</td></tr>}
      </tbody></table></div>
      <div className="card"><h3>{t('unhappyFeedback')}</h3><table className="list"><tbody>
        {unhappy.map((f) => { const c = byId.get(f.bill!.customer_id!); return c ? row(c, `${'★'.repeat(f.rating)} ${f.comment ?? ''}`, fill(TEMPLATES.feedback, c)) : null; })}
        {unhappy.length === 0 && <tr><td className="muted">—</td></tr>}
      </tbody></table></div>
    </div>
  );
}

// ---------------- Campaigns ----------------
function Campaigns({ custs, camps, cfg, filter, setFilter, segs, reload }: { custs: Cust[]; camps: Camp[]; cfg: LoyaltyCfg; filter: Filter; setFilter: (f: Filter) => void; segs: Seg[]; reload: () => void }) {
  const { t } = useSession();
  const [name, setName] = useState('');
  const [text, setText] = useState(TEMPLATES.festival);
  const [openId, setOpenId] = useState<string | null>(null);
  const [sent, setSent] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState('');
  const d0 = today();
  const targets = (f: Filter) => custs.filter((c) => c.whatsapp_ok && matches(c, f, d0, cfg.tiers));
  const camp = camps.find((c) => c.id === openId);
  useEffect(() => { setSent(new Set(camp?.campaign_send.map((s) => s.customer_id) ?? [])); }, [openId, camps]); // eslint-disable-line react-hooks/exhaustive-deps

  async function create() {
    const { data, error } = await supabase.from('campaign').insert({ name: name.trim(), message: text, filter }).select('id').single();
    if (error) return setMsg(error.message);
    setName(''); await reload(); setOpenId((data as { id: string }).id);
  }
  async function markSent(cid: string) {
    if (!camp) return;
    setSent(new Set([...sent, cid]));
    await supabase.from('campaign_send').upsert({ campaign_id: camp.id, customer_id: cid });
  }

  if (camp) {
    const list = targets(camp.filter);
    const nextOne = list.find((c) => !sent.has(c.id));
    return (
      <div>
        <button className="btn ghost" onClick={() => { setOpenId(null); reload(); }}>‹ {t('back')}</button>
        <div className="card">
          <h3>{camp.name}</h3>
          <p className="small muted">{describeFilter(camp.filter).join(' · ') || t('allCustomers')} · {sent.size} / {list.length} {t('sent')}</p>
          <div className="progress"><div style={{ width: `${list.length ? (100 * list.filter((c) => sent.has(c.id)).length) / list.length : 0}%` }} /></div>
          <pre className="wa-preview">{nextOne ? fillTemplate(camp.message, nextOne, SHOP, cfg) : camp.message}</pre>
          {nextOne
            ? <a className="btn primary" target="_blank" rel="noreferrer" href={whatsappUrl(nextOne.mobile, fillTemplate(camp.message, nextOne, SHOP, cfg))} onClick={() => markSent(nextOne.id)}>
                {t('sendNext')}: {nextOne.name || nextOne.mobile}</a>
            : <p><b>✓ {t('allSent')}</b></p>}
          <p className="small muted">{t('campaignHelp')}</p>
        </div>
        <div className="card flush"><table className="list"><tbody>
          {list.map((c) => (
            <tr key={c.id} className={sent.has(c.id) ? 'dim' : ''}>
              <td>{c.name || '—'}</td><td className="mono">{c.mobile}</td><td>{c.points} {t('points')}</td>
              <td>{sent.has(c.id) ? <span className="pill">✓ {t('sent')}</span>
                : <a className="btn ghost mini" target="_blank" rel="noreferrer" href={whatsappUrl(c.mobile, fillTemplate(camp.message, c, SHOP, cfg))} onClick={() => markSent(c.id)}>WhatsApp</a>}</td>
            </tr>
          ))}
        </tbody></table></div>
      </div>
    );
  }

  const n = targets(filter).length;
  return (
    <div>
      <div className="card">
        <h3>{t('newCampaign')}</h3>
        <label>{t('campaignName')}<input value={name} placeholder="Pongal 2027" onChange={(e) => setName(e.target.value)} /></label>
        <label>{t('message')}<textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} /></label>
        <div className="row gap wrap small">
          {Object.entries(TEMPLATES).filter(([k]) => ['festival', 'lapsed', 'birthday'].includes(k)).map(([k, v]) => <button key={k} className="chip" onClick={() => setText(v)}>{t(`tpl_${k}` as never)}</button>)}
          <span className="muted">{t('placeholders')}: {'{name} {points} {value} {tier} {shop}'}</span>
        </div>
        <h4>{t('sendTo')}</h4>
        <FilterBar filter={filter} setFilter={setFilter} cfg={cfg} segs={segs} />
        <div className="row gap">
          <b>{n} {t('customers').toLowerCase()}</b><span className="muted small">({t('optedOutSkipped')})</span>
          <span className="grow" />
          <button className="btn primary" disabled={!name.trim() || !text.trim() || n === 0} onClick={create}>{t('createCampaign')}</button>
        </div>
        <span className="msg">{msg}</span>
      </div>
      <div className="card flush"><table className="list">
        <thead><tr><th>{t('campaignName')}</th><th>{t('date')}</th><th>{t('sendTo')}</th><th className="num">{t('sent')}</th></tr></thead>
        <tbody>
          {camps.map((c) => <tr key={c.id} className="click" onClick={() => setOpenId(c.id)}><td><b>{c.name}</b></td><td>{inDate(c.created_at.slice(0, 10))}</td>
            <td className="small">{describeFilter(c.filter).join(' · ') || t('allCustomers')}</td><td className="num">{c.campaign_send.length} / {targets(c.filter).length}</td></tr>)}
          {camps.length === 0 && <tr><td colSpan={4} className="muted pad">—</td></tr>}
        </tbody>
      </table></div>
    </div>
  );
}

// ---------------- Feedback ----------------
function Feedback({ fbs, byId, reload, onOpen }: { fbs: Fb[]; byId: Map<string, Cust>; reload: () => void; onOpen: (id: string) => void }) {
  const { t } = useSession();
  const avg = fbs.length ? fbs.reduce((s, f) => s + f.rating, 0) / fbs.length : 0;
  const byStaff = new Map<string, number[]>();
  for (const f of fbs) { const k = f.bill?.staff?.name ?? '—'; byStaff.set(k, [...(byStaff.get(k) ?? []), f.rating]); }
  async function follow(id: string) {
    const note = prompt(t('followNote')) ?? '';
    await supabase.rpc('mark_feedback_followed', { p_bill: id, p_note: note }); reload();
  }
  return (
    <div>
      <div className="card kpis">
        <div><b>{avg ? avg.toFixed(1) : '—'} ★</b><span>{t('avgRating')} ({fbs.length})</span></div>
        {[...byStaff.entries()].map(([k, v]) => <div key={k}><b>{(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1)} ★</b><span>{k} ({v.length})</span></div>)}
      </div>
      <p className="small muted">{t('feedbackHelp')}</p>
      <div className="card flush"><table className="list">
        <thead><tr><th>{t('date')}</th><th>{t('rating')}</th><th>{t('comment')}</th><th>{t('customer')}</th><th>{t('servedBy')}</th><th /></tr></thead>
        <tbody>
          {fbs.map((f) => { const c = f.bill?.customer_id ? byId.get(f.bill.customer_id) : undefined; return (
            <tr key={f.bill_id}>
              <td>{inDate(f.created_at.slice(0, 10))}</td><td className={`stars-txt r${f.rating}`}>{'★'.repeat(f.rating)}{'☆'.repeat(5 - f.rating)}</td>
              <td>{f.comment}{f.follow_note && <div className="small muted">↳ {f.follow_note}</div>}</td>
              <td>{c ? <button className="link" onClick={() => onOpen(c.id)}>{c.name || c.mobile}</button> : '—'}<div className="small muted mono">{f.bill?.bill_no}</div></td>
              <td>{f.bill?.staff?.name}</td>
              <td>{f.rating <= 3 && !f.followed_up_at ? <button className="btn ghost mini" onClick={() => follow(f.bill_id)}>{t('markFollowed')}</button> : f.followed_up_at ? '✓' : ''}</td>
            </tr>); })}
          {fbs.length === 0 && <tr><td colSpan={6} className="muted pad">{t('noFeedbackYet')}</td></tr>}
        </tbody>
      </table></div>
    </div>
  );
}

// ---------------- Loyalty setup ----------------
function LoyaltySetup({ cfg, reload }: { cfg: LoyaltyCfg; reload: () => void }) {
  const { t } = useSession();
  const [f, setF] = useState({ enabled: cfg.enabled, per100: String(cfg.points_per_100), value: String(cfg.point_value_paise / 100), min: String(cfg.min_redeem),
    tiers: cfg.tiers.map((x) => ({ name: x.name, min: String(x.min_spend / 100), mult: String(x.mult) })) });
  const [k, setK] = useState({ on: cfg.card?.enabled ?? false, visits: String(cfg.card?.visits ?? 4), reward: String(cfg.card?.reward_points ?? 100), min: String((cfg.card?.min_bill ?? 50000) / 100) });
  const [msg, setMsg] = useState('');
  async function save() {
    const visits = Math.min(12, Math.max(2, Math.floor(Number(k.visits) || 4)));
    // a different number of visits, or switching the card on again, starts everybody on a new card
    const fresh = !cfg.card?.start || cfg.card.visits !== visits || (k.on && !cfg.card.enabled);
    if (fresh && cfg.card?.start && !confirm(t('cardRestart'))) return;
    const value: LoyaltyCfg = {
      card: { enabled: k.on, visits, reward_points: Math.max(0, Math.floor(Number(k.reward) || 0)), min_bill: toPaise(k.min || '0'), start: fresh ? today() : cfg.card!.start },
      enabled: f.enabled, points_per_100: Math.max(0, Number(f.per100) || 0), point_value_paise: Math.max(1, toPaise(f.value || '1')),
      min_redeem: Math.max(0, Math.floor(Number(f.min) || 0)),
      tiers: f.tiers.filter((x) => x.name.trim()).map((x) => ({ name: x.name.trim(), min_spend: toPaise(x.min || '0'), mult: Math.max(0, Number(x.mult) || 1) })),
    };
    const { error } = await supabase.from('setting').upsert({ key: 'loyalty', value, owner_only: false });
    setMsg(error ? error.message : t('saved')); if (!error) reload();
  }
  const back = (Number(f.per100) * Number(f.value)) || 0;
  return (
    <div className="card narrow-left">
      <label className="row"><input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /> {t('loyaltyOn')}</label>
      <div className="grid2">
        <label>{t('pointsPer100')}<input inputMode="decimal" value={f.per100} onChange={(e) => setF({ ...f, per100: e.target.value })} /></label>
        <label>{t('pointValue')} ₹<input inputMode="decimal" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></label>
        <label>{t('minRedeem')}<input inputMode="numeric" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} /></label>
      </div>
      <p className="small">{t('loyaltyMeans')} <b>{back.toFixed(2)}%</b> {t('backOnSpend')}</p>
      <div className="card-set">
        <label className="row"><input type="checkbox" style={{ width: 'auto' }} checked={k.on} onChange={(e) => setK({ ...k, on: e.target.checked })} /> <b>🎟 {t('cardOn')}</b></label>
        <div className="grid2">
          <label>{t('cardVisits')}<input inputMode="numeric" value={k.visits} onChange={(e) => setK({ ...k, visits: e.target.value })} /></label>
          <label>{t('cardReward')} (= ₹{(Number(k.reward) || 0) * (Number(f.value) || 0)})<input inputMode="numeric" value={k.reward} onChange={(e) => setK({ ...k, reward: e.target.value })} /></label>
          <label>{t('cardMinBill')} ₹<input inputMode="numeric" value={k.min} onChange={(e) => setK({ ...k, min: e.target.value })} /></label>
        </div>
        <p className="small muted">{t('cardHelp')}</p>
      </div>
      <h4>{t('tiers')}</h4>
      <table className="list"><thead><tr><th>{t('name')}</th><th>{t('spend12')} ₹</th><th>{t('multiplier')}</th></tr></thead><tbody>
        {f.tiers.map((x, i) => (
          <tr key={i}>
            <td><input value={x.name} onChange={(e) => setF({ ...f, tiers: f.tiers.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)) })} /></td>
            <td><input inputMode="numeric" value={x.min} onChange={(e) => setF({ ...f, tiers: f.tiers.map((y, j) => (j === i ? { ...y, min: e.target.value } : y)) })} /></td>
            <td><input inputMode="decimal" value={x.mult} onChange={(e) => setF({ ...f, tiers: f.tiers.map((y, j) => (j === i ? { ...y, mult: e.target.value } : y)) })} /></td>
          </tr>
        ))}
      </tbody></table>
      <button className="link small" onClick={() => setF({ ...f, tiers: [...f.tiers, { name: '', min: '', mult: '1' }] })}>+ {t('addTier')}</button>
      <p className="small muted">{t('loyaltyHelp')}</p>
      <button className="btn primary" onClick={save}>{t('save')}</button> <span className="msg">{msg}</span>
    </div>
  );
}

function downloadCsv(list: Cust[], cfg: LoyaltyCfg) {
  const head = ['Name', 'Mobile', 'Area', 'Tier', 'Visits', 'Spent', 'Last visit', 'Points', 'Birthday', 'Anniversary', 'Tags', 'WhatsApp ok'];
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = list.map((c) => [c.name, c.mobile, c.area, tierOf(c.spend12, cfg.tiers)?.name, c.visits, c.spent / 100, c.last_visit, c.points, c.birthday, c.anniversary, c.tags.join(' '), c.whatsapp_ok ? 'yes' : 'no']);
  const blob = new Blob([[head, ...rows].map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `customers-${today()}.csv`; a.click();
}
