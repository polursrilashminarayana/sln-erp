import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { inDateTime } from '../lib/format';

interface Snap { id: number; taken_at: string; kind: 'nightly' | 'manual'; size_bytes: number }
interface KeyStatus { set: boolean; set_at?: string; last_used_at?: string | null }

const SECRET_URL = 'https://github.com/polursrilashminarayana/sln-erp/settings/secrets/actions/new';

function saveJson(data: unknown, name: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

function kb(n: number) { return n < 1024 * 1024 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`; }

export default function Backup() {
  const { t } = useSession();
  const [snaps, setSnaps] = useState<Snap[]>([]);
  const [status, setStatus] = useState<KeyStatus | null>(null);
  const [key, setKey] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const s = await supabase.from('backup_snapshot').select('id,taken_at,kind,size_bytes').order('taken_at', { ascending: false });
    setSnaps((s.data as Snap[]) ?? []);
    const k = await supabase.rpc('backup_key_status');
    setStatus((k.data as KeyStatus) ?? null);
  }
  useEffect(() => { void load(); }, []);

  async function backupNow() {
    setBusy(true);
    const { error } = await supabase.rpc('snapshot_now');
    setMsg(error ? error.message : t('saved'));
    await load(); setBusy(false);
  }

  async function downloadSnap(s: Snap) {
    const { data, error } = await supabase.rpc('get_snapshot', { p_id: s.id });
    if (error) { setMsg(error.message); return; }
    saveJson(data, `sln-erp-backup-${s.taken_at.slice(0, 16).replace(/[:T]/g, '-')}.json`);
  }

  async function downloadLive() {
    const { data, error } = await supabase.rpc('export_backup');
    if (error) { setMsg(error.message); return; }
    saveJson(data, `sln-erp-backup-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`);
  }

  async function saveKey() {
    const { error } = await supabase.rpc('set_backup_key', { p_key: key });
    if (error) { setMsg(error.message); return; }
    setKey(''); setMsg(t('saved')); await load();
  }

  return (
    <section>
      <h1>{t('backup')}</h1>

      <div className="card">
        <h3>{t('autoBackup')}</h3>
        <p className="muted small">{t('autoBackupHelp')}</p>
        <table>
          <thead><tr><th>{t('when')}</th><th>{t('kind')}</th><th>{t('size')}</th><th /></tr></thead>
          <tbody>
            {snaps.map((s) => (
              <tr key={s.id}>
                <td className="nowrap">{inDateTime(s.taken_at)}</td>
                <td>{t(s.kind)}</td>
                <td className="small">{kb(s.size_bytes)}</td>
                <td><button className="btn" onClick={() => downloadSnap(s)}>⬇ {t('download')}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="row">
          <button className="btn primary" disabled={busy} onClick={backupNow}>{t('backupNow')}</button>
          <button className="btn" onClick={downloadLive}>⬇ {t('downloadBackup')}</button>
        </div>
      </div>

      <div className="card narrow-left">
        <h3>{t('offsite')}</h3>
        <p className="muted small">{t('offsiteHelp')}</p>
        <p className="small">
          {status?.set
            ? <>✔ {t('keySet')} {inDateTime(status.set_at!)} · {t('lastCollected')}: {status.last_used_at ? inDateTime(status.last_used_at) : t('never')}</>
            : <b>{t('keyNotSet')}</b>}
        </p>
        <label>{t('backupKey')}
          <input type="password" value={key} onChange={(e) => setKey(e.target.value)} minLength={20} autoComplete="new-password" />
        </label>
        <p className="muted small">{t('keyHint')}</p>
        <button className="btn primary" disabled={key.length < 20} onClick={saveKey}>{t('setKey')}</button>
        <p className="small">{t('keyStep')} <a href={SECRET_URL} target="_blank" rel="noreferrer">{t('openGithub')}</a></p>
      </div>
      <span className="msg">{msg}</span>
    </section>
  );
}
