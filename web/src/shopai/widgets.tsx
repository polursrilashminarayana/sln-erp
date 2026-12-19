import { useEffect, useRef, useState, type ReactNode } from 'react';
import { aiOn, photoBase64, shopAi, type AiLang } from './api';
import { aiT } from './text';
import './shopai.css';

export function useAiOn() {
  const [on, setOn] = useState(false);
  useEffect(() => { void aiOn().then(setOn); }, []);
  return on;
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
