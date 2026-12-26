import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase, type AppUser } from './supabase';
import { translate, type Key, type Lang } from './i18n';

interface Ctx {
  session: Session | null;
  me: AppUser | null;
  ready: boolean;
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (k: Key) => string;
  refreshMe: () => Promise<void>;
  isOwner: boolean;
}

const SessionCtx = createContext<Ctx | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [me, setMe] = useState<AppUser | null>(null);
  const [ready, setReady] = useState(false);
  const [lang, setLangState] = useState<Lang>(() => {
    try { return (localStorage.getItem('sln.lang') as Lang) || 'en'; } catch { return 'en'; }
  });

  const loadMe = useCallback(async (s: Session | null) => {
    if (!s) { setMe(null); try { localStorage.removeItem('sln.me'); } catch { /* blocked */ } return; }
    const { data, error } = await supabase.from('app_user').select('*').eq('id', s.user.id).maybeSingle();
    if (error) {
      // no internet: use what this device knew about this login, so billing can go on (the database checks rights again when bills are sent)
      try { const kept = JSON.parse(localStorage.getItem('sln.me') ?? 'null') as AppUser | null; setMe((cur) => cur ?? (kept?.id === s.user.id ? kept : null)); } catch { /* blocked */ }
      return;
    }
    setMe((data as AppUser) ?? null);
    try { localStorage.setItem('sln.me', JSON.stringify(data ?? null)); } catch { /* blocked */ }
    if (data?.language) setLangState(data.language);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      await loadMe(data.session);
      setReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s);
      void loadMe(s);
    });
    return () => sub.subscription.unsubscribe();
  }, [loadMe]);

  const setLang = (l: Lang) => {
    setLangState(l);
    try { localStorage.setItem('sln.lang', l); } catch { /* storage may be blocked */ }
    if (me) void supabase.from('app_user').update({ language: l }).eq('id', me.id);
  };

  const value: Ctx = {
    session, me, ready, lang, setLang,
    t: (k) => translate(lang, k),
    refreshMe: () => loadMe(session),
    isOwner: !!me && me.is_active && me.role === 'owner',
  };
  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}

export function useSession(): Ctx {
  const c = useContext(SessionCtx);
  if (!c) throw new Error('useSession outside provider');
  return c;
}
