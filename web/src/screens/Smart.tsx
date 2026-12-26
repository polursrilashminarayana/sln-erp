import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { rs } from '../lib/gst';
import { inDate, inDateTime } from '../lib/format';
import { useAiCfg } from '../lib/aiCfg';
import { ask, forModel, modelOf, paiseToRupees, systemPrompt, type AiCfg, type Content } from '../lib/ai';
import { REPORTS, presetRange } from '../lib/reports';
import { stagePo } from './PurchaseOrders';
import { fetchAll } from '../lib/fetchAll';
import { findStock, type Card, type StockRow } from '../lib/stockAsk';

type Tab = 'ask' | 'reorder' | 'watch' | 'setup';
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

export { useAiCfg };

export default function Smart() {
  const { t } = useSession();
  const { cfg, reload } = useAiCfg();
  const [tab, setTab] = useState<Tab>('reorder');
  useEffect(() => { if (cfg?.gemini_key) setTab((x) => (x === 'reorder' ? 'ask' : x)); }, [cfg?.gemini_key]);
  const tabs: [Tab, string][] = [['ask', `✨ ${t('askShop')}`], ['reorder', t('smartReorder')], ['watch', t('watchList')], ['setup', t('aiSetup')]];
  return (
    <section>
      <h1>{t('smartHelpers')}</h1>
      <div className="tabs">{tabs.map(([k, l]) => <button key={k} className={tab === k ? 'tab on' : 'tab'} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'ask' && (cfg?.gemini_key ? <Ask cfg={cfg} /> : <NeedKey onSetup={() => setTab('setup')} />)}
      {tab === 'reorder' && <Reorder />}
      {tab === 'watch' && <Watch cfg={cfg} />}
      {tab === 'setup' && cfg && <Setup cfg={cfg} onSaved={reload} />}
    </section>
  );
}

function NeedKey({ onSetup }: { onSetup: () => void }) {
  const { t } = useSession();
  return <div className="card"><p>{t('aiNeedsKey')}</p><button className="btn primary" onClick={onSetup}>{t('aiSetup')}</button></div>;
}

// ---------------- Ask your shop ----------------
interface Msg { who: 'me' | 'ai'; text: string; used?: string[]; err?: boolean }
function Ask({ cfg }: { cfg: AiCfg }) {
  const { t, lang } = useSession();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const hist = useRef<Content[]>([]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { if (msgs.length > 1) end.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [msgs]);

  async function run(name: string, args: Record<string, unknown>) {
    if (name === 'dashboard') {
      const { data, error } = await supabase.rpc('dashboard', { p_day: (args.day as string) || null });
      if (error) throw error;
      const d = paiseToRupees(data) as Record<string, unknown>; delete d.trend; delete d.hours; return d;
    }
    if (name === 'find_stock') {
      const [items, cards] = await Promise.all([
        fetchAll<StockRow>((a, b) => supabase.from('stock_value')
          .select('sku,brand,product_name,category,size,colour,colour_id,stock_qty,reorder_level,price_paise,mrp_paise,cost_paise')
          .eq('is_active', true).order('variant_id').range(a, b)),
        fetchAll<Card>((a, b) => supabase.from('colour_card').select('brand,card_no,colour_id').order('created_at').range(a, b)),
      ]);
      if (items.error) throw items.error;
      const only = args.only === 'low' || args.only === 'out' ? args.only : 'all';
      return findStock(items.data ?? [], cards.data ?? [], String(args.query ?? ''), only);
    }
    if (name === 'reorder_forecast') {
      const { data, error } = await supabase.rpc('reorder_forecast', { p_cover: 30, p_lead: 7 });
      if (error) throw error;
      return { rows: ((data as Record<string, unknown>[]) ?? []).slice(0, 60).map((r) => ({ sku: r.sku, product: r.product_name, size: r.size, colour: r.colour, stock: r.stock, sold_30d: r.s30, days_left: r.days_left, buy: r.suggest, supplier: r.supplier })) };
    }
    const def = REPORTS.find((r) => r.key === args.name);
    if (!def) throw new Error('No such report');
    const { data, error } = await supabase.rpc('report', { p_name: def.key, p_from: args.from, p_to: args.to });
    if (error) throw error;
    return forModel(def, (data as Record<string, unknown>[]) ?? []);
  }

  async function send(text: string) {
    if (!text.trim() || busy) return;
    setQ(''); setBusy(true);
    setMsgs((m) => [...m, { who: 'me', text }]);
    try {
      const r = await ask(cfg, text, hist.current, systemPrompt(today(), 'Sri Lashmi Narayana Silks & Readymades'), run);
      hist.current = r.history;
      setMsgs((m) => [...m, { who: 'ai', text: r.answer, used: r.used }]);
    } catch (e) { setMsgs((m) => [...m, { who: 'ai', text: (e as Error).message, err: true }]); }
    setBusy(false);
  }
  const examples = lang === 'ta'
    ? ['இன்றைய விற்பனை எவ்வளவு, நேற்றை விட கூடுதலா?', 'இந்த மாதம் அதிகம் விற்ற 5 பொருட்கள் எவை?', 'எந்த ஊழியர் இந்த மாதம் அதிகம் விற்றார்?', 'என்ன பொருட்களை இப்போது வாங்க வேண்டும்?', 'பொருள்வாரி இருப்பு எவ்வளவு?', 'Palazzo XL இருப்பு எவ்வளவு?', 'கடந்த மாத லாபம் எவ்வளவு?']
    : ['How were sales today compared to last week?', 'Top 5 products this month?', 'Which staff member sold the most this month?', 'What should I buy now?', 'Product-wise stock', 'Palazzo XL stock?', 'Which leggings colours are out of stock?', 'What was my profit last month?', 'Which sizes sell most in leggings?'];

  return (
    <div className="ask">
      <div className="card chat">
        {msgs.length === 0 && (
          <div className="ask-empty">
            <p>{t('askIntro')}</p>
            <div className="row gap wrap">{examples.map((e) => <button key={e} className="chip" onClick={() => send(e)}>{e}</button>)}</div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`bubble ${m.who} ${m.err ? 'err' : ''}`}>
            <div className="b-text">{m.text}</div>
            {m.used && m.used.length > 0 && <div className="b-used">📊 {m.used.map((u) => { const k = u.split(' ')[0]; if (k === 'find_stock') return lang === 'ta' ? 'இருப்பு தேடல்' : 'Stock search'; return REPORTS.find((r) => r.key === k)?.[lang === 'ta' ? 'ta' : 'en'] ?? k; }).join(' · ')}</div>}
          </div>
        ))}
        {busy && <div className="bubble ai"><div className="b-text muted">{t('thinking')}</div></div>}
        <div ref={end} />
      </div>
      <form className="row gap ask-bar" onSubmit={(e) => { e.preventDefault(); void send(q); }}>
        <input className="grow" value={q} placeholder={t('askPlaceholder')} onChange={(e) => setQ(e.target.value)} disabled={busy} />
        <button className="btn primary" disabled={busy || !q.trim()}>{t('askBtn')}</button>
        {msgs.length > 0 && <button type="button" className="btn ghost" onClick={() => { setMsgs([]); hist.current = []; }}>{t('newChat')}</button>}
      </form>
      <p className="small muted">{t('askHelp')}</p>
    </div>
  );
}

// ---------------- Smart reorder ----------------
interface F { variant_id: string; sku: string; product_name: string; brand: string | null; size: string; colour: string | null; category: string; stock: number; on_order: number;
  s30: number; s90: number; per_day: number; season: number; need: number; suggest: number; days_left: number | null; urgency: number; supplier_id: string | null; supplier: string | null; cost: number }
function Reorder() {
  const { t } = useSession();
  const [cover, setCover] = useState(30);
  const [lead, setLead] = useState(7);
  const [rows, setRows] = useState<F[] | null>(null);
  const [pick, setPick] = useState<Record<string, number>>({});
  const [msg, setMsg] = useState('');
  async function load() {
    setRows(null);
    const { data, error } = await supabase.rpc('reorder_forecast', { p_cover: cover, p_lead: lead });
    if (error) { setMsg(error.message); setRows([]); return; }
    const r = (data as F[]) ?? []; setRows(r);
    setPick(Object.fromEntries(r.filter((x) => x.urgency <= 2).map((x) => [x.variant_id, x.suggest])));
  }
  useEffect(() => { void load(); }, [cover, lead]); // eslint-disable-line react-hooks/exhaustive-deps
  const chosen = (rows ?? []).filter((r) => pick[r.variant_id] > 0);
  const suppliers = [...new Set(chosen.map((r) => r.supplier_id ?? ''))];
  function makePo(sup: string) {
    stagePo(sup || null, chosen.filter((r) => (r.supplier_id ?? '') === sup).map((r) => ({ variant_id: r.variant_id, qty: pick[r.variant_id], cost: r.cost })));
    location.hash = '#/orders';
  }
  const label = ['', t('soldOut'), t('runningOut'), t('buySoon')];
  return (
    <div>
      <div className="card">
        <p className="small">{t('reorderHow')}</p>
        <div className="row gap wrap">
          <label>{t('coverDays')} <select value={cover} onChange={(e) => setCover(+e.target.value)}>{[15, 30, 45, 60, 90].map((d) => <option key={d} value={d}>{d}</option>)}</select></label>
          <label>{t('leadDays')} <select value={lead} onChange={(e) => setLead(+e.target.value)}>{[3, 7, 10, 15, 21].map((d) => <option key={d} value={d}>{d}</option>)}</select></label>
          <span className="grow" />
          {suppliers.map((s) => <button key={s || 'none'} className="btn primary" onClick={() => makePo(s)}>🧾 {t('makePoFor')} {chosen.find((r) => (r.supplier_id ?? '') === s)?.supplier ?? t('anySupplier')} ({chosen.filter((r) => (r.supplier_id ?? '') === s).length})</button>)}
        </div>
      </div>
      <span className="msg">{msg}</span>
      <div className="card flush rep-table">
        {!rows ? <p className="muted pad">{t('loading')}</p> : (
          <table className="list">
            <thead><tr><th /><th>{t('productName')}</th><th className="num">{t('inStock')}</th><th className="num">{t('onOrder')}</th><th className="num">{t('sold30')}</th>
              <th className="num">{t('perDay')}</th><th className="num">{t('daysLeft')}</th><th>{t('season')}</th><th className="num">{t('buyQty')}</th><th>{t('supplier')}</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.variant_id} className={`u${r.urgency}`}>
                  <td><input type="checkbox" checked={(pick[r.variant_id] ?? 0) > 0} onChange={(e) => setPick({ ...pick, [r.variant_id]: e.target.checked ? r.suggest : 0 })} /></td>
                  <td><b className="mono">{r.sku}</b> {r.product_name} <span className="muted">{[r.size, r.colour].filter(Boolean).join(' / ')}</span>
                    <div className="small"><span className={`pill u${r.urgency}`}>{label[r.urgency]}</span></div></td>
                  <td className="num">{r.stock}</td><td className="num">{r.on_order || '—'}</td><td className="num">{r.s30}</td>
                  <td className="num">{r.per_day}</td><td className="num">{r.days_left ?? '—'}</td>
                  <td className="small">{r.season > 1.15 ? `📈 ×${r.season}` : r.season < 0.85 ? `📉 ×${r.season}` : '—'}</td>
                  <td className="num"><input className="w-small" inputMode="numeric" value={pick[r.variant_id] ?? ''} placeholder={String(r.suggest)} onChange={(e) => setPick({ ...pick, [r.variant_id]: Math.max(0, parseInt(e.target.value || '0', 10)) })} /></td>
                  <td className="small">{r.supplier ?? '—'}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={10} className="muted pad">{t('nothingToBuy')}</td></tr>}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// ---------------- Watch list ----------------
interface W { kind: string; sev: number; at: string; who: string | null; doc: string; amount: number; detail: string }
function Watch({ cfg }: { cfg: AiCfg | null }) {
  const { t, lang } = useSession();
  const [range, setRange] = useState(presetRange('week'));
  const [rows, setRows] = useState<W[] | null>(null);
  const [kind, setKind] = useState('');
  const [summary, setSummary] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setRows(null); setSummary('');
    void supabase.rpc('watch_list', { p_from: range.from, p_to: range.to }).then(({ data }) => setRows((data as W[]) ?? []));
  }, [range.from, range.to]);
  const kinds = [...new Set((rows ?? []).map((r) => r.kind))];
  const shown = (rows ?? []).filter((r) => !kind || r.kind === kind);
  async function explain() {
    if (!cfg?.gemini_key || !rows) return;
    setBusy(true);
    try {
      const r = await ask(cfg, `${lang === 'ta' ? 'தமிழில் பதில் சொல்லுங்கள். ' : ''}Here are the checks the software flagged from ${range.from} to ${range.to}. Summarise what the owner should look at first and why, in at most 6 short bullet points. Flags (money in rupees): ${JSON.stringify(rows.slice(0, 80).map((x) => ({ ...x, amount: x.amount / 100 })))}`,
        [], systemPrompt(today(), 'Sri Lashmi Narayana Silks & Readymades'), async () => ({}));
      setSummary(r.answer);
    } catch (e) { setSummary((e as Error).message); }
    setBusy(false);
  }
  return (
    <div>
      <div className="card">
        <p className="small">{t('watchHow')}</p>
        <div className="row gap wrap">
          {(['today', 'week', 'month', 'last_month'] as const).map((p) => <button key={p} className={range.from === presetRange(p).from && range.to === presetRange(p).to ? 'chip on' : 'chip'} onClick={() => setRange(presetRange(p))}>{t(`rng_${p}` as never)}</button>)}
          <span className="grow" />
          {cfg?.gemini_key && rows && rows.length > 0 && <button className="btn ghost" disabled={busy} onClick={explain}>✨ {busy ? t('thinking') : t('aiExplain')}</button>}
        </div>
        {summary && <div className="ai-summary">{summary}</div>}
      </div>
      {rows && rows.length > 0 && (
        <div className="row gap wrap">
          <button className={!kind ? 'chip on' : 'chip'} onClick={() => setKind('')}>{t('all')} ({rows.length})</button>
          {kinds.map((k) => <button key={k} className={kind === k ? 'chip on' : 'chip'} onClick={() => setKind(k)}>{t(`wk_${k}` as never)} ({rows.filter((r) => r.kind === k).length})</button>)}
        </div>
      )}
      <div className="card flush">
        {!rows ? <p className="muted pad">{t('loading')}</p> : (
          <table className="list">
            <tbody>
              {shown.map((r, i) => (
                <tr key={i} className={`sev${r.sev}`}>
                  <td>{r.sev === 3 ? '🔴' : r.sev === 2 ? '🟠' : '🟡'}</td>
                  <td><b>{t(`wk_${r.kind}` as never)}</b><div className="small">{r.detail}</div></td>
                  <td className="mono small">{r.doc}</td><td className="small">{r.who ?? '—'}</td>
                  <td className="small nowrap">{inDateTime(r.at)}</td><td className="num">{rs(Math.abs(r.amount))}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td className="pad ok-text">✓ {t('watchClear')} ({inDate(range.from)} – {inDate(range.to)})</td></tr>}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// ---------------- AI setup ----------------
function Setup({ cfg, onSaved }: { cfg: AiCfg; onSaved: () => void }) {
  const { t } = useSession();
  const [key, setKey] = useState('');
  const [model, setModel] = useState(modelOf(cfg));
  const [shopOn, setShopOn] = useState(cfg.shop_on !== false);
  const [msg, setMsg] = useState('');
  async function save(k: string) {
    const { error } = await supabase.from('setting').upsert({ key: 'ai', value: { gemini_key: k, model, shop_on: shopOn }, owner_only: true });
    setMsg(error ? error.message : t('saved')); setKey(''); onSaved();
  }
  return (
    <div className="card narrow-left">
      <p>{t('aiSetupIntro')}</p>
      <ol className="small">
        <li>{t('aiStep1')} <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com/apikey</a></li>
        <li>{t('aiStep2')}</li>
        <li>{t('aiStep3')}</li>
      </ol>
      <p className="small">{cfg.gemini_key ? <span className="ok-text">✓ {t('aiKeySaved')} (…{cfg.gemini_key.slice(-4)})</span> : <span className="warn">{t('aiNoKey')}</span>}</p>
      <label>{t('aiKey')}<input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value.trim())} placeholder="AIza…" /></label>
      <label>{t('aiModel')}<select value={model} onChange={(e) => setModel(e.target.value)}>
        <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash-Lite ({t('aiRecommended')})</option><option value="gemini-3.6-flash">Gemini 3.6 Flash ({t('aiSmarter')})</option></select></label>
      <label className="inline"><input type="checkbox" checked={shopOn} onChange={(e) => setShopOn(e.target.checked)} style={{ width: 'auto' }} /> {t('aiOnWebsite')}</label>
      <p className="small muted">{t('aiOnWebsiteHelp')}</p>
      <div className="row gap">
        <button className="btn primary" disabled={!key && model === cfg.model && cfg.model === modelOf(cfg) && shopOn === (cfg.shop_on !== false)} onClick={() => save(key || cfg.gemini_key)}>{t('save')}</button>
        {cfg.gemini_key && <button className="btn ghost danger" onClick={() => save('')}>{t('aiRemoveKey')}</button>}
      </div>
      <span className="msg">{msg}</span>
      <p className="small muted">{t('aiPrivacy')}</p>
    </div>
  );
}
