import { useState } from 'react';
import { useSession } from '../lib/session';
import { listen, parseSpeech, speechSupported, type Spoken } from '../lib/voice';

/** 🎤 Say the item: Tamil or English (tap த/EN to switch). */
export default function VoiceButton({ onSpoken }: { onSpoken: (s: Spoken, said: string) => void }) {
  const { t, lang } = useSession();
  const [l, setL] = useState<'ta-IN' | 'en-IN'>(() => { try { return (localStorage.getItem('sln.voiceLang') as 'ta-IN' | 'en-IN') || (lang === 'ta' ? 'ta-IN' : 'en-IN'); } catch { return 'en-IN'; } });
  const [on, setOn] = useState<null | (() => void)>(null);
  const [msg, setMsg] = useState('');
  if (!speechSupported()) return null;
  async function go() {
    if (on) { on(); return; }
    setMsg('');
    const h = listen(l);
    setOn(() => h.stop);
    try {
      const said = (await h.done).trim();
      if (said) { setMsg(`“${said}”`); onSpoken(parseSpeech(said), said); } else setMsg(t('didNotHear'));
    } catch (e) { setMsg((e as Error).message); }
    setOn(null);
  }
  const flip = () => { const n = l === 'ta-IN' ? 'en-IN' : 'ta-IN'; setL(n); try { localStorage.setItem('sln.voiceLang', n); } catch { /* ignore */ } };
  return (
    <span className="voice">
      <button type="button" className={`btn ${on ? 'warn listening' : ''}`} onClick={go} title={t('sayItem')}>🎤</button>
      <button type="button" className="btn ghost mini" onClick={flip} title={t('voiceLanguage')}>{l === 'ta-IN' ? 'த' : 'EN'}</button>
      {(on || msg) && <span className="small muted voice-msg">{on ? t('listening') : msg}</span>}
    </span>
  );
}
