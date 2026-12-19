import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Card } from '../shop/cart';
import { aiOn, cardsFor, photoBase64, shopAi, type AiLang } from './api';
import { aiT } from './text';
import './shopai.css';

export function useAiOn() {
  const [on, setOn] = useState(false);
  useEffect(() => { void aiOn().then(setOn); }, []);
  return on;
}

const rupee = (p: number) => `₹${Math.round(p / 100).toLocaleString('en-IN')}`;
const href = (c: Card) => `#/p/${c.product.id}/${c.colour.colour_id ?? '-'}`;

/** Small product chip used inside the chat. */
function Mini({ c, img }: { c: Card; img: (p: string) => string }) {
  return (
    <a className="ai-mini" href={href(c)}>
      {c.photo ? <img src={img(c.photo)} alt="" loading="lazy" /> : <span className="ai-mini-ph" />}
      <span><b>{c.product.name}</b><i>{c.colour.name}</i><em>{rupee(c.price)}{c.mrp > c.price && <s> {rupee(c.mrp)}</s>}</em></span>
    </a>
  );
}

interface Msg { role: 'user' | 'assistant'; text: string; ids?: string[]; whatsapp?: boolean }

/** Floating "Ask us" chat: the assistant answers from live stock and shows products to open. */
export function ChatBubble({ cards, lang, img, whatsapp, bottom = 18, side = 'right', productId }: { cards: Card[]; lang: AiLang; img: (p: string) => string; whatsapp?: string | null; bottom?: number; side?: 'left' | 'right'; productId?: string }) {
  const on = useAiOn();
  const t = aiT(lang);
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>(() => { try { return JSON.parse(sessionStorage.getItem('ai.chat') ?? '[]'); } catch { return []; } });
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { try { sessionStorage.setItem('ai.chat', JSON.stringify(msgs.slice(-20))); } catch { /* ignore */ } end.current?.scrollIntoView({ block: 'end' }); }, [msgs, open]);
  const sendRef = useRef<(q: string, pid?: string) => void>(() => undefined);
  useEffect(() => {
    const onAsk = (e: Event) => { const d = (e as CustomEvent<{ q: string; productId?: string }>).detail; setOpen(true); sendRef.current(d.q, d.productId); };
    window.addEventListener('ai:ask', onAsk); return () => window.removeEventListener('ai:ask', onAsk);
  }, []);
  if (!on) return null;
  const wa = (whatsapp ?? '').replace(/\D/g, '');
  const waLink = wa ? `https://wa.me/${wa.length === 10 ? `91${wa}` : wa}` : null;

  async function send(q: string, pid = productId) {
    const s = q.trim();
    if (!s || busy) return;
    const next: Msg[] = [...msgs, { role: 'user', text: s }];
    setMsgs(next); setText(''); setBusy(true);
    const r = await shopAi('chat', { lang, product_id: pid, messages: next.slice(-10).map((m) => ({ role: m.role, text: m.text })) });
    setBusy(false);
    setMsgs([...next, r.error ? { role: 'assistant', text: r.error === 'busy' ? t('busy') : t('error'), whatsapp: true }
      : { role: 'assistant', text: r.reply ?? '', ids: r.ids, whatsapp: r.whatsapp }]);
  }

  sendRef.current = (q, pid) => void send(q, pid);
  return (
    <>
      {!open && <button className="ai-bubble" style={side === 'left' ? { bottom, left: 16, right: 'auto' } : { bottom }} onClick={() => setOpen(true)} aria-label={t('ask')}>💬 <span>{t('ask')}</span></button>}
      {open && (
        <div className="ai-chat" role="dialog" aria-label={t('title')} style={side === 'left' ? { bottom, left: 16, right: 'auto' } : { bottom }}>
          <header><b>✨ {t('title')}</b><button onClick={() => setOpen(false)} aria-label="close">✕</button></header>
          <div className="ai-body">
            <div className="ai-msg a">{t('hello')}</div>
            {msgs.length === 0 && <div className="ai-sugg">{(['s1', 's2', 's3', 's4'] as const).map((k) => <button key={k} onClick={() => send(t(k))}>{t(k)}</button>)}</div>}
            {msgs.map((m, i) => (
              <div key={i} className={`ai-msg ${m.role === 'user' ? 'u' : 'a'}`}>
                {m.text}
                {m.ids && m.ids.length > 0 && <div className="ai-cards">{cardsFor(m.ids, cards).map((c) => <Mini key={c.key} c={c} img={img} />)}</div>}
                {m.whatsapp && waLink && <a className="ai-wa" href={waLink} target="_blank" rel="noreferrer">🟢 {t('whatsapp')}</a>}
              </div>
            ))}
            {busy && <div className="ai-msg a muted">{t('thinking')}</div>}
            <div ref={end} />
          </div>
          <form onSubmit={(e) => { e.preventDefault(); void send(text); }}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('placeholder')} maxLength={500} />
            <button disabled={busy || !text.trim()}>{t('send')}</button>
          </form>
          <p className="ai-note">{t('note')}</p>
        </div>
      )}
    </>
  );
}

/** When normal search finds little, ask the AI (understands Tamil, spelling mistakes and sentences). */
export function useAiSearch(q: string, localCount: number) {
  const on = useAiOn();
  const [res, setRes] = useState<{ q: string; ids: string[]; understood: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const s = q.trim();
    if (!on || s.length < 3 || (localCount >= 4 && !/\s\S+\s/.test(s) && !/[\u0B80-\u0BFF]/.test(s))) { setRes(null); return; }
    const id = setTimeout(async () => {
      setBusy(true);
      const r = await shopAi('search', { q: s });
      setBusy(false);
      setRes(r.error ? null : { q: s, ids: r.ids ?? [], understood: r.understood ?? '' });
    }, 700);
    return () => clearTimeout(id);
  }, [q, localCount, on]);
  return { res: res && res.q === q.trim() ? res : null, busy };
}

/** "Search by photo" button; shows nothing when AI is off. */
export function PhotoSearch({ lang, onResult, className = '' }: { lang: AiLang; onResult: (ids: string[], seen: string) => void; className?: string }) {
  const on = useAiOn();
  const t = aiT(lang);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  if (!on) return null;
  async function go(f: File) {
    setBusy(true); setMsg(t('photoLooking'));
    try {
      const r = await shopAi('photo', { lang, image: await photoBase64(f), mime: 'image/jpeg' });
      if (r.error) setMsg(r.error === 'busy' ? t('busy') : t('error'));
      else { setMsg(r.ids?.length ? '' : t('photoNone')); onResult(r.ids ?? [], r.seen ?? ''); }
    } catch { setMsg(t('error')); }
    setBusy(false);
  }
  return (
    <span className={`ai-photo ${className}`}>
      <button type="button" disabled={busy} onClick={() => input.current?.click()} title={t('photoHelp')}>📷 {busy ? t('photoLooking') : t('photo')}</button>
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void go(f); e.target.value = ''; }} />
      {msg && <small>{msg}</small>}
    </span>
  );
}

/** Items that go with this one (AI, cached on the server for a week). */
export function useLook(productId: string) {
  const on = useAiOn();
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    setIds([]);
    if (!on || !productId) return;
    let live = true;
    void shopAi('look', { product_id: productId }).then((r) => { if (live && !r.error) setIds(r.ids ?? []); });
    return () => { live = false; };
  }, [productId, on]);
  return ids;
}

export function AiStrip({ title, children }: { title: string; children: ReactNode }) {
  return <section className="ai-strip"><h2>✨ {title}</h2>{children}</section>;
}
