import { useRef, useState } from 'react';
import { useSession } from '../lib/session';
import { useAiCfg } from '../lib/aiCfg';
import { askJson, fileToPart } from '../lib/ai';

export interface PhotoGuess { name: string; brand?: string; category?: string; colours?: string[]; description?: string; pattern?: string; fabric?: string }

/** "Fill from photo": a photo of the garment (or its tag) → name, brand, category, colours, description. */
export default function PhotoFill({ categories, colours, onFill }: { categories: string[]; colours: string[]; onFill: (g: PhotoGuess) => void }) {
  const { t } = useSession();
  const { cfg } = useAiCfg();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  if (cfg && !cfg.gemini_key) return null;

  async function read(f: File) {
    if (!cfg?.gemini_key) return;
    setBusy(true); setMsg('');
    try {
      const g = await askJson<PhotoGuess>(cfg, [await fileToPart(f, 1280), { text: [
        'This is a photo of a clothing item (or its label) in an Indian clothing shop. Describe it for the shop\'s product list.',
        `Choose the category from this list, copied exactly: ${categories.join(' | ')}`,
        `Colours (one or two main colours): copy from this list if one fits: ${colours.join(', ')}. If none fits, use the name an Indian saree/textile shop uses, like Rama Green, Bottle Green, Mehendi Green, Onion Pink, Rani Pink, Peacock Blue, Mango Yellow, Arakku, Kavi, Wine — in Title Case.`,
        'name: short product name a shop would use, like "Cotton Printed Kurti" or "Kanchipuram Silk Saree" (no brand, no colour, no size).',
        'brand: only if a brand is clearly printed on a label, else empty.',
        'description: 2–3 short lines in simple English for the website — look, likely fabric feel, occasions. Do not invent exact fabric percentages.',
      ].join('\n') }], {
        type: 'OBJECT', properties: {
          name: { type: 'STRING' }, brand: { type: 'STRING' }, category: { type: 'STRING' },
          colours: { type: 'ARRAY', items: { type: 'STRING' } }, pattern: { type: 'STRING' }, fabric: { type: 'STRING' }, description: { type: 'STRING' },
        }, required: ['name'],
      });
      onFill(g);
      setMsg(t('photoFilled'));
    } catch (e) { setMsg((e as Error).message); }
    setBusy(false);
  }
  return (
    <span>
      <button className="btn" disabled={busy} onClick={() => input.current?.click()}>📷 {busy ? t('looking') : t('fillFromPhoto')}</button>
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ''; }} />
      {msg && <span className="small muted"> {msg}</span>}
    </span>
  );
}
