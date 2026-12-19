// Website customer care: AI chat + voice (speak and listen, Tamil/English) + call the shop + call-back request + WhatsApp hand-off.
// The AI runs on the server (shop-ai function); nothing secret is in the browser. Voice uses the browser's own free speech engine.
import { useEffect, useRef, useState } from 'react';
import type { Card } from '../shop/cart';
import { cardsFor, requestCallback, shopAi, shopOpenNow, type AiAction, type AiLang } from './api';
import { aiT, type AiKey } from './text';
import { useAiOn } from './widgets';
import './shopai.css';

const rupee = (p: number) => `₹${Math.round(p / 100).toLocaleString('en-IN')}`;
const href = (c: Card) => `#/p/${c.product.id}/${c.colour.colour_id ?? '-'}`;
const digits = (s?: string | null) => (s ?? '').split(/[,/]/)[0].replace(/\D/g, '');
const intl = (d: string) => (d.length === 10 ? `91${d}` : d);
const clock = (t: number) => new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

interface Msg { role: 'user' | 'assistant'; text: string; ids?: string[]; action?: AiAction; at: number }

// ---- browser speech (free; best in Chrome / Android) ----
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rec = any;
const RecCtor = (): (new () => Rec) | null => (typeof window === 'undefined' ? null
  : ((window as unknown as Record<string, unknown>).SpeechRecognition ?? (window as unknown as Record<string, unknown>).webkitSpeechRecognition ?? null) as (new () => Rec) | null);
const canListen = () => !!RecCtor();
const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window;
const tamil = (s: string) => /[\u0B80-\u0BFF]/.test(s);

/** Read text aloud in Tamil or Indian English; resolves when finished. */
function say(text: string, lang: AiLang): Promise<void> {
  return new Promise((done) => {
    if (!canSpeak() || !text.trim()) { done(); return; }
    const u = new SpeechSynthesisUtterance(text.replace(/[*_#•→✓✔️🙏😊]/g, ' '));
    const want = tamil(text) || lang === 'ta' ? 'ta' : 'en';
    const voices = speechSynthesis.getVoices();
    u.voice = voices.find((v) => v.lang.toLowerCase().startsWith(want === 'ta' ? 'ta' : 'en-in'))
      ?? voices.find((v) => v.lang.toLowerCase().startsWith(want)) ?? null;
    u.lang = want === 'ta' ? 'ta-IN' : 'en-IN';
    u.rate = 1; u.onend = () => done(); u.onerror = () => done();
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  });
}

/** Listen once; returns what was said ('' if nothing). */
function listen(lang: AiLang, onPart: (s: string) => void, keep: (r: Rec) => void): Promise<string> {
  return new Promise((done) => {
    const C = RecCtor(); if (!C) { done(''); return; }
    const r = new C();
    r.lang = lang === 'ta' ? 'ta-IN' : 'en-IN'; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
    let final = '';
    r.onresult = (e: Rec) => {
      let part = '';
      for (let i = e.resultIndex; i < e.results.length; i++) { const x = e.results[i][0].transcript; if (e.results[i].isFinal) final += x; else part += x; }
      onPart((final + part).trim());
    };
    r.onerror = () => done(final.trim());
    r.onend = () => done(final.trim());
    keep(r); r.start();
  });
}

function Mini({ c, img }: { c: Card; img: (p: string) => string }) {
  return (
    <a className="ai-mini" href={href(c)}>
      {c.photo ? <img src={img(c.photo)} alt="" loading="lazy" /> : <span className="ai-mini-ph" />}
      <span><b>{c.product.name}</b><i>{c.colour.name}</i><em>{rupee(c.price)}{c.mrp > c.price && <s> {rupee(c.mrp)}</s>}</em></span>
    </a>
  );
}

function Callback({ t, lang, productId, onDone }: { t: (k: AiKey) => string; lang: AiLang; productId?: string; onDone: (msg: string) => void }) {
  const [name, setName] = useState(() => localStorage.getItem('ai.cbName') ?? '');
  const [mobile, setMobile] = useState(() => localStorage.getItem('ai.cbMobile') ?? '');
  const [slot, setSlot] = useState(t('cbNow'));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function send() {
    setBusy(true); setErr('');
    const r = await requestCallback({ name, mobile, slot, note, lang, product_id: productId });
    setBusy(false);
    if (r.error) { setErr(r.error === 'network' ? t('error') : r.error); return; }
    try { localStorage.setItem('ai.cbName', name); localStorage.setItem('ai.cbMobile', mobile); } catch { /* */ }
    onDone(`${t('cbDone')} ${mobile.replace(/\D/g, '').slice(-10)} · ${slot}`);
  }
  return (
    <form className="ai-cb" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <b>📞 {t('cbTitle')}</b>
      <small>{t('cbHelp')}</small>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('cbName')} autoComplete="name" required minLength={2} maxLength={60} />
      <input value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder={t('cbMobile')} inputMode="tel" autoComplete="tel" required pattern="[0-9 +-]{10,15}" />
      <div className="ai-cb-slots" role="radiogroup" aria-label={t('cbWhen')}>
        {(['cbNow', 'cbMorning', 'cbAfternoon', 'cbEvening'] as const).map((k) => (
          <button type="button" key={k} className={slot === t(k) ? 'on' : ''} aria-pressed={slot === t(k)} onClick={() => setSlot(t(k))}>{t(k)}</button>))}
      </div>
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('cbNote')} maxLength={300} />
      {err && <small className="ai-err">{err}</small>}
      <button className="ai-cb-send" disabled={busy}>{busy ? '…' : t('cbSend')}</button>
    </form>
  );
}

/** Floating customer-care window. */
export function ChatBubble({ cards, lang, img, whatsapp, phone, logo, bottom = 18, side = 'right', productId }: {
  cards: Card[]; lang: AiLang; img: (p: string) => string; whatsapp?: string | null; phone?: string | null; logo?: string;
  bottom?: number; side?: 'left' | 'right'; productId?: string;
}) {
  const on = useAiOn();
  const t = aiT(lang);
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>(() => { try { return JSON.parse(sessionStorage.getItem('ai.chat2') ?? '[]'); } catch { return []; } });
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [cb, setCb] = useState(false);
  const [readAloud, setReadAloud] = useState(() => localStorage.getItem('ai.read') === '1');
  const [mic, setMic] = useState(false);
  const [call, setCall] = useState<'' | 'listen' | 'think' | 'speak'>('');
  const [heard, setHeard] = useState('');
  const recRef = useRef<Rec>(null);
  const callOn = useRef(false);
  const end = useRef<HTMLDivElement>(null);
  const msgsRef = useRef(msgs); msgsRef.current = msgs;

  useEffect(() => { try { sessionStorage.setItem('ai.chat2', JSON.stringify(msgs.slice(-30))); } catch { /* */ } end.current?.scrollIntoView({ block: 'end' }); }, [msgs, open, cb, busy]);
  const sendRef = useRef<(q: string, pid?: string) => void>(() => undefined);
  useEffect(() => {
    const onAsk = (e: Event) => { const d = (e as CustomEvent<{ q: string; productId?: string }>).detail; setOpen(true); sendRef.current(d.q, d.productId); };
    window.addEventListener('ai:ask', onAsk); return () => window.removeEventListener('ai:ask', onAsk);
  }, []);
  useEffect(() => { if (canSpeak()) speechSynthesis.getVoices(); }, []);
  useEffect(() => () => { callOn.current = false; recRef.current?.abort?.(); if (canSpeak()) speechSynthesis.cancel(); }, []);

  const wa = digits(whatsapp); const ph = digits(phone);
  const waLink = (body?: string) => (wa ? `https://wa.me/${intl(wa)}${body ? `?text=${encodeURIComponent(body)}` : ''}` : null);
  const transcript = () => [`Hello, I was chatting on your website.`, ...msgsRef.current.slice(-6).map((m) => `${m.role === 'user' ? t('you') : 'SLN'}: ${m.text}`)].join('\n').slice(0, 1500);
  const openNow = shopOpenNow();

  async function ask(q: string, pid: string | undefined, voice: boolean): Promise<Msg> {
    const next: Msg[] = [...msgsRef.current, { role: 'user', text: q, at: Date.now() }];
    setMsgs(next); msgsRef.current = next;
    const r = await shopAi('chat', { lang, product_id: pid, voice, messages: next.slice(-10).map((m) => ({ role: m.role, text: m.text })) });
    const a: Msg = r.error ? { role: 'assistant', text: r.error === 'busy' ? t('busy') : t('error'), action: 'whatsapp', at: Date.now() }
      : { role: 'assistant', text: r.reply ?? '', ids: r.ids, action: r.action ?? (r.whatsapp ? 'whatsapp' : 'none'), at: Date.now() };
    const all = [...next, a]; setMsgs(all); msgsRef.current = all;
    if (a.action === 'callback') setCb(true);
    return a;
  }

  async function send(q: string, pid = productId) {
    const s = q.trim();
    if (!s || busy) return;
    setText(''); setBusy(true);
    const a = await ask(s, pid, false);
    setBusy(false);
    if (readAloud) void say(a.text, lang);
  }
  sendRef.current = (q, pid) => void send(q, pid);

  function chip(k: 's1' | 's2' | 's3' | 's4' | 's5' | 's6' | 's7' | 's8') {
    if (k === 's6') { setCb(true); return; }
    if (k === 's5') { setMsgs([...msgsRef.current, { role: 'user', text: t('s5'), at: Date.now() }, { role: 'assistant', text: t('trackHelp'), at: Date.now() }]); return; }
    void send(t(k));
  }

  async function dictate() {
    if (!canListen()) { setMsgs([...msgsRef.current, { role: 'assistant', text: t('voiceNo'), at: Date.now() }]); return; }
    if (mic) { recRef.current?.stop?.(); return; }
    setMic(true);
    const s = await listen(lang, (p) => setText(p), (r) => { recRef.current = r; });
    setMic(false);
    if (s) void send(s);
  }

  async function startCall() {
    if (!canListen() || !canSpeak()) { setMsgs([...msgsRef.current, { role: 'assistant', text: t('voiceNo'), at: Date.now() }]); return; }
    callOn.current = true;
    setCall('speak'); await say(t('hello').replace(/[🙏🎙]/g, ''), lang);
    while (callOn.current) {
      setCall('listen'); setHeard('');
      const s = await listen(lang, setHeard, (r) => { recRef.current = r; });
      if (!callOn.current) break;
      if (!s) { continue; }
      setCall('think');
      const a = await ask(s, productId, true);
      if (!callOn.current) break;
      setCall('speak'); await say(a.text, lang);
      if (a.action === 'callback' || a.action === 'whatsapp' || a.action === 'complaint') { stopCall(); break; }
    }
  }
  function stopCall() { callOn.current = false; recRef.current?.abort?.(); if (canSpeak()) speechSynthesis.cancel(); setCall(''); setHeard(''); }

  if (!on) return null;
  const pos = side === 'left' ? { bottom, left: 16, right: 'auto' } : { bottom };
  return (
    <>
      {!open && <button className="ai-bubble" style={pos} onClick={() => setOpen(true)} aria-label={t('ask')}>
        {logo ? <img src={logo} alt="" /> : '💬'} <span>{t('ask')}</span><i className="ai-dot" aria-hidden /></button>}
      {open && (
        <div className="ai-chat ai-care" role="dialog" aria-label={t('title')} style={pos}>
          <header>
            {logo && <img src={logo} alt="" className="ai-logo" />}
            <div className="ai-head"><b>{t('title')}</b><small><i className={`ai-dot ${openNow ? '' : 'off'}`} aria-hidden /> {openNow ? t('online') : t('closedNow')}</small></div>
            <button className="ai-hbtn" title={readAloud ? t('speakOff') : t('speakOn')} aria-pressed={readAloud}
              onClick={() => { const v = !readAloud; setReadAloud(v); if (!v && canSpeak()) speechSynthesis.cancel(); try { localStorage.setItem('ai.read', v ? '1' : '0'); } catch { /* */ } }}>{readAloud ? '🔊' : '🔈'}</button>
            <button className="ai-hbtn" title={t('newChat')} onClick={() => { setMsgs([]); setCb(false); }}>⟲</button>
            <button className="ai-hbtn" onClick={() => { stopCall(); setOpen(false); }} aria-label="close">✕</button>
          </header>
          <nav className="ai-actions" aria-label={t('care')}>
            {ph && <a href={`tel:+${intl(ph)}`}>📞 {t('callShop')}</a>}
            {wa && <a href={waLink(msgs.length ? transcript() : 'Hello')!} target="_blank" rel="noreferrer">🟢 WhatsApp</a>}
            <button onClick={() => void startCall()}>🎙 {t('voiceCall')}</button>
            <button onClick={() => setCb(true)}>↩ {t('s6')}</button>
          </nav>

          {call ? (
            <div className="ai-call" aria-live="polite">
              {logo && <img src={logo} alt="" className={`ai-call-logo ${call}`} />}
              <p className="ai-call-state">{call === 'listen' ? t('listening') : call === 'think' ? t('thinking') : t('speaking')}</p>
              <p className="ai-call-heard">{call === 'listen' ? heard : msgs[msgs.length - 1]?.role === 'assistant' ? msgs[msgs.length - 1].text : heard}</p>
              <button className="ai-call-end" onClick={stopCall}>✕ {t('endCall')}</button>
            </div>
          ) : (<>
            <div className="ai-body">
              <div className="ai-msg a">{t('hello')}</div>
              {msgs.length === 0 && <div className="ai-sugg">{(['s5', 's1', 's2', 's3', 's7', 's6', 's4', 's8'] as const).map((k) => <button key={k} onClick={() => chip(k)}>{t(k)}</button>)}</div>}
              {msgs.map((m, i) => (
                <div key={i} className={`ai-msg ${m.role === 'user' ? 'u' : 'a'}`}>
                  {m.text}
                  {m.ids && m.ids.length > 0 && <div className="ai-cards">{cardsFor(m.ids, cards).map((c) => <Mini key={c.key} c={c} img={img} />)}</div>}
                  {m.role === 'assistant' && (m.action === 'whatsapp' || m.action === 'complaint') && wa && <a className="ai-wa" href={waLink(transcript())!} target="_blank" rel="noreferrer">🟢 {t('handoff')}</a>}
                  {m.role === 'assistant' && m.action === 'call' && ph && <a className="ai-wa" href={`tel:+${intl(ph)}`}>📞 {t('callShop')} {ph}</a>}
                  <time>{clock(m.at)}</time>
                </div>
              ))}
              {busy && <div className="ai-msg a ai-typing" aria-label={t('thinking')}><i /><i /><i /></div>}
              {cb && <Callback t={t} lang={lang} productId={productId} onDone={(s) => { setCb(false); setMsgs([...msgsRef.current, { role: 'assistant', text: `✅ ${s}`, at: Date.now() }]); }} />}
              <div ref={end} />
            </div>
            <form onSubmit={(e) => { e.preventDefault(); void send(text); }}>
              <button type="button" className={`ai-micbtn ${mic ? 'on' : ''}`} onClick={() => void dictate()} title={mic ? t('stopMic') : t('mic')} aria-label={mic ? t('stopMic') : t('mic')}>🎙</button>
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder={mic ? t('listening') : t('placeholder')} maxLength={500} aria-label={t('placeholder')} />
              <button disabled={busy || !text.trim()}>{t('send')}</button>
            </form>
            <p className="ai-note">{t('note')} {t('privacy')}</p>
          </>)}
        </div>
      )}
    </>
  );
}
