import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import { DEFAULT_MODEL, type AiCfg } from './ai';

/** The owner's Gemini settings (owner only; other users get an empty key). */
export function useAiCfg() {
  const [cfg, setCfg] = useState<AiCfg | null>(null);
  const reload = () => supabase.from('setting').select('value').eq('key', 'ai').maybeSingle()
    .then(({ data }) => setCfg((data as { value: AiCfg } | null)?.value ?? { gemini_key: '', model: DEFAULT_MODEL }));
  useEffect(() => { void reload(); }, []);
  return { cfg, reload };
}
