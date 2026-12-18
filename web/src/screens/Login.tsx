import { useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { Brand } from '../App';

export default function Login() {
  const { t, lang, setLang } = useSession();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    if (mode === 'in') {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setMsg(error.message);
    } else {
      const { data, error } = await supabase.auth.signUp({
        email, password,
        options: { data: { full_name: fullName }, emailRedirectTo: location.origin + location.pathname },
      });
      if (error) setMsg(error.message);
      else if (!data.session) setMsg(t('checkEmail'));
    }
    setBusy(false);
  }

  return (
    <div className="center login-bg">
      <form className="card narrow" onSubmit={submit}>
        <div className="row between">
          <Brand />
          <select aria-label={t('language')} value={lang} onChange={(e) => setLang(e.target.value as 'en' | 'ta')}>
            <option value="en">English</option>
            <option value="ta">தமிழ்</option>
          </select>
        </div>
        <h2>{mode === 'in' ? t('signIn') : t('signUp')}</h2>
        {mode === 'up' && (
          <label>{t('fullName')}<input value={fullName} onChange={(e) => setFullName(e.target.value)} required autoComplete="name" /></label>
        )}
        <label>{t('email')}<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
        <label>{t('password')}<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8}
          autoComplete={mode === 'in' ? 'current-password' : 'new-password'} /></label>
        {msg && <p className="msg">{msg}</p>}
        <button className="btn primary" disabled={busy}>{mode === 'in' ? t('signIn') : t('signUp')}</button>
        <button type="button" className="link" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setMsg(null); }}>
          {mode === 'in' ? t('haveNoLogin') : t('haveLogin')}
        </button>
      </form>
    </div>
  );
}
