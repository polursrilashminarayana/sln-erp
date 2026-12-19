import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { useAiCfg } from '../lib/aiCfg';
import { askJson, paiseToRupees } from '../lib/ai';
import { whatsappUrl } from './Receipt';

interface Offer { title: string; items: string; discount_pct: number; why: string; message_en: string; message_ta: string }
interface Brief { headline: string; points: string[]; actions: { title: string; why: string }[]; season: string; offers: Offer[] }
const ist = (d = 0) => new Date(Date.now() + 5.5 * 3600e3 + d * 864e5).toISOString().slice(0, 10);
const lastYear = (iso: string) => `${Number(iso.slice(0, 4)) - 1}${iso.slice(4)}`;
const KEY = 'sln.aiBrief';

/** The owner's morning brief: yesterday and the month in a few lines, what to do today, offers for slow stock, and what sold in the coming weeks last year. */
export default function AiBrief() {
  const { t, lang } = useSession();
  const { cfg } = useAiCfg();
  const [b, setB] = useState<Brief | null>(() => {
    try { const x = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return x?.day === ist() && x?.lang === lang ? x.brief : null; } catch { return null; }
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(true);
  const [copied, setCopied] = useState('');

  async function make() {
    if (!cfg?.gemini_key) return;
    setBusy(true); setErr('');
    try {
      const rep = async (name: string, from: string, to: string) => {
        const { data } = await supabase.rpc('report', { p_name: name, p_from: from, p_to: to });
        return ((data as Record<string, unknown>[]) ?? []).slice(0, 20);
      };
      const [y, rf, wl, dead, seasonLy, last30] = await Promise.all([
        supabase.rpc('dashboard', { p_day: ist(-1) }).then((r) => r.data),
        supabase.rpc('reorder_forecast', { p_cover: 30, p_lead: 7 }).then((r) => ((r.data as unknown[]) ?? []).slice(0, 12)),
        supabase.rpc('watch_list', { p_from: ist(-2), p_to: ist() }).then((r) => ((r.data as unknown[]) ?? []).slice(0, 10)),
        rep('dead_stock', ist(-365), ist()),
        rep('sales_category', lastYear(ist()), lastYear(ist(30))),
        rep('sales_category', ist(-30), ist(-1)),
      ]);
      const facts = paiseToRupees({ yesterday_and_month: y, buy_now: rf, watch_list: wl, slow_stock: dead,
        same_30_days_last_year_by_category: seasonLy, last_30_days_by_category: last30 });
      const brief = await askJson<Brief>(cfg, [{ text: [
        `Today is ${ist()} (India). You help the owner of Sri Lashmi Narayana Silks & Readymades, a clothing shop in Polur, Tamil Nadu.`,
        `Write the morning brief in ${lang === 'ta' ? 'simple Tamil' : 'simple English'} using ONLY these facts (money in rupees):`,
        JSON.stringify(facts).slice(0, 60000),
        'headline: one sentence about yesterday. points: 3–5 short bullets with key numbers (₹ with Indian commas). actions: 2–4 things to do today, each with why.',
        'season: 1–2 sentences: which categories sold most in the same 30 days last year, so stock up now. Mention a festival only if you are sure of its date in the next 30 days; otherwise do not name festivals.',
        'offers: up to 3 offers to move slow stock (from slow_stock), each: title, items (product names), discount_pct (5–30, keep profit in mind; never below cost), why,',
        'message_en and message_ta: a short friendly WhatsApp message to customers from the shop (no fake urgency, no false claims, add "Sri Lashmi Narayana, Polur").',
        'If a list is empty, skip that part; never invent numbers.',
      ].join('\n') }], {
        type: 'OBJECT', properties: {
          headline: { type: 'STRING' }, points: { type: 'ARRAY', items: { type: 'STRING' } },
          actions: { type: 'ARRAY', items: { type: 'OBJECT', properties: { title: { type: 'STRING' }, why: { type: 'STRING' } }, required: ['title'] } },
          season: { type: 'STRING' },
          offers: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
            title: { type: 'STRING' }, items: { type: 'STRING' }, discount_pct: { type: 'NUMBER' }, why: { type: 'STRING' },
            message_en: { type: 'STRING' }, message_ta: { type: 'STRING' } }, required: ['title', 'message_en', 'message_ta'] } },
        }, required: ['headline', 'points'],
      });
      setB(brief);
      try { localStorage.setItem(KEY, JSON.stringify({ day: ist(), lang, brief })); } catch { /* ignore */ }
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  useEffect(() => { if (cfg?.gemini_key && !b && new Date().getHours() >= 6) void make(); }, [cfg?.gemini_key]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!cfg) return null;
  if (!cfg.gemini_key) return <div className="card ai-brief muted small">✨ {t('briefNeedsKey')} <a href="#/smart">{t('smartHelpers')}</a></div>;
  async function copy(txt: string, k: string) { try { await navigator.clipboard.writeText(txt); setCopied(k); setTimeout(() => setCopied(''), 1500); } catch { /* ignore */ } }

  return (
    <div className="card ai-brief">
      <div className="row between">
        <h3>✨ {t('morningBrief')}</h3>
        <div className="row gap">
          <button className="btn ghost mini" disabled={busy} onClick={make}>{busy ? '…' : '↻'}</button>
          <button className="btn ghost mini" onClick={() => setOpen(!open)}>{open ? '▲' : '▼'}</button>
        </div>
      </div>
      {err && <p className="bad-text small">{err}</p>}
      {busy && !b && <p className="muted">{t('preparingBrief')}</p>}
      {b && open && (<>
        <p><b>{b.headline}</b></p>
        <ul>{b.points?.map((p, i) => <li key={i}>{p}</li>)}</ul>
        {b.actions?.length > 0 && (<><h4>{t('todayDo')}</h4>
          <ol>{b.actions.map((a, i) => <li key={i}><b>{a.title}</b>{a.why && <span className="muted"> — {a.why}</span>}</li>)}</ol></>)}
        {b.season && <p className="season">📅 {b.season}</p>}
        {b.offers?.length > 0 && (<><h4>{t('offerIdeas')}</h4>
          <div className="offers">{b.offers.map((o, i) => (
            <div className="offer" key={i}>
              <b>{o.title}</b>{o.discount_pct ? <span className="pill">{o.discount_pct}% off</span> : null}
              <div className="small muted">{o.items}{o.why ? ` · ${o.why}` : ''}</div>
              {[['en', o.message_en], ['ta', o.message_ta]].map(([k, m]) => m && (
                <div className="offer-msg" key={k}><p className="small">{m}</p>
                  <div className="row gap"><button className="btn ghost mini" onClick={() => copy(m, `${i}${k}`)}>{copied === `${i}${k}` ? '✓' : '⧉'} {t('copy')}</button>
                    <a className="btn ghost mini" href={whatsappUrl('', m)} target="_blank" rel="noreferrer">WhatsApp</a></div></div>
              ))}
            </div>))}</div>
          <p className="small muted">{t('offerHowTo')} <a href="#/customers">{t('customers')}</a></p></>)}
        <p className="small muted">{t('briefNote')}</p>
      </>)}
    </div>
  );
}
