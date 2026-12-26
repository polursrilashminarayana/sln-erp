import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { inDateTime } from '../lib/format';

interface Row { id: number; at: string; user_id: string | null; table_name: string; action: string; old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null }

function changed(r: Row): string {
  if (r.action !== 'UPDATE' || !r.old_data || !r.new_data) return '';
  return Object.keys(r.new_data)
    .filter((k) => k !== 'updated_at' && JSON.stringify(r.old_data![k]) !== JSON.stringify(r.new_data![k]))
    .map((k) => `${k}: ${String(r.old_data![k] ?? '—')} → ${String(r.new_data![k] ?? '—')}`)
    .join('; ');
}

export default function Activity() {
  const { t } = useSession();
  const [rows, setRows] = useState<Row[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});

  useEffect(() => {
    supabase.from('audit_log').select('*').order('at', { ascending: false }).limit(200).then(({ data }) => setRows(data ?? []));
    supabase.from('app_user').select('id,full_name').then(({ data }) =>
      setNames(Object.fromEntries((data ?? []).map((u) => [u.id, u.full_name || 'User']))));
  }, []);

  return (
    <section>
      <h1>{t('activity')}</h1>
      <div className="card">
        <table>
          <thead><tr><th>{t('when')}</th><th>{t('who')}</th><th>{t('table')}</th><th>{t('what')}</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="small nowrap">{inDateTime(r.at)}</td>
                <td>{r.user_id ? names[r.user_id] ?? '—' : 'System'}</td>
                <td>{r.table_name.replace(/_/g, ' ')}</td>
                <td className="small"><b>{t(r.action === 'INSERT' ? 'actAdded' : r.action === 'DELETE' ? 'actDeleted' : 'actChanged')}</b>{changed(r) ? ` · ${changed(r)}` : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
