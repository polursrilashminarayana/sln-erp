import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { inDateTime } from '../lib/format';

export default function Backup() {
  const { t } = useSession();
  const [last, setLast] = useState<string | null>(() => {
    try { return localStorage.getItem('sln.lastBackup'); } catch { return null; }
  });
  const [msg, setMsg] = useState('');

  async function download() {
    const { data, error } = await supabase.rpc('export_backup');
    if (error) { setMsg(error.message); return; }
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sln-erp-backup-${stamp}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    const now = new Date().toISOString();
    try { localStorage.setItem('sln.lastBackup', now); } catch { /* ignore */ }
    setLast(now); setMsg(t('saved'));
  }

  return (
    <section>
      <h1>{t('backup')}</h1>
      <div className="card narrow-left">
        <p>{t('backupHelp')}</p>
        <p className="muted small">{t('lastBackup')}: {last ? inDateTime(last) : t('never')}</p>
        <button className="btn primary" onClick={download}>⬇ {t('downloadBackup')}</button>
        <span className="msg">{msg}</span>
      </div>
    </section>
  );
}
