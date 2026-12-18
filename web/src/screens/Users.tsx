import { useEffect, useState } from 'react';
import { supabase, type AppUser } from '../lib/supabase';
import { useSession } from '../lib/session';
import { inDate } from '../lib/format';

interface Counter { id: string; name: string }

export default function Users() {
  const { t, me, refreshMe } = useSession();
  const [users, setUsers] = useState<AppUser[]>([]);
  const [counters, setCounters] = useState<Counter[]>([]);
  const [msg, setMsg] = useState('');

  async function load() {
    const [u, c] = await Promise.all([
      supabase.from('app_user').select('*').order('created_at'),
      supabase.from('counter').select('id,name,branch(name)').eq('is_active', true).order('code'),
    ]);
    setUsers((u.data as AppUser[]) ?? []); setCounters(((c.data ?? []) as unknown as { id: string; name: string; branch: { name: string } | null }[]).map((x) => ({ id: x.id, name: `${x.branch?.name ?? ''} · ${x.name}` })));
  }
  useEffect(() => { void load(); }, []);

  async function patch(u: AppUser, change: Partial<AppUser>) {
    const { error } = await supabase.from('app_user').update(change).eq('id', u.id);
    setMsg(error ? error.message : t('saved'));
    await load(); if (u.id === me?.id) await refreshMe();
  }

  return (
    <section>
      <h1>{t('users')}</h1>
      <p className="muted small">New staff: open this app on their phone or counter and use “Create login”. Their login appears here switched off; switch it on and pick their counter.</p>
      <div className="card">
        <table>
          <thead><tr><th>{t('name')}</th><th>{t('role')}</th><th>{t('counter')}</th><th>{t('active')}</th><th>{t('from')}</th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td><input defaultValue={u.full_name} onBlur={(e) => e.target.value !== u.full_name && patch(u, { full_name: e.target.value })} /></td>
                <td>
                  <select value={u.role} onChange={(e) => patch(u, { role: e.target.value as AppUser['role'] })}>
                    <option value="owner">{t('owner')}</option>
                    <option value="cashier">{t('cashier')}</option>
                  </select>
                </td>
                <td>
                  <select value={u.counter_id ?? ''} onChange={(e) => patch(u, { counter_id: e.target.value || null })}>
                    <option value="">—</option>
                    {counters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </td>
                <td><button className={u.is_active ? 'chip on' : 'chip'} onClick={() => patch(u, { is_active: !u.is_active })}>
                  {u.is_active ? t('active') : t('inactive')}</button></td>
                <td className="small">{inDate(u.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <span className="msg">{msg}</span>
    </section>
  );
}
