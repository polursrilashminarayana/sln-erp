import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';

interface Staff { id: string; name: string; phone: string | null; is_active: boolean; sort_order: number }

export default function StaffScreen() {
  const { t } = useSession();
  const [list, setList] = useState<Staff[]>([]);
  const [name, setName] = useState('');
  const [msg, setMsg] = useState('');

  const load = async () => {
    const { data } = await supabase.from('staff').select('*').order('sort_order').order('name');
    setList((data as Staff[]) ?? []);
  };
  useEffect(() => { void load(); }, []);

  async function run(p: PromiseLike<{ error: { message: string } | null }>) {
    const { error } = await p; setMsg(error ? error.message : t('saved')); await load();
  }

  return (
    <section>
      <h1>{t('salesStaff')}</h1>
      <p className="muted small">{t('salesStaffHelp')}</p>
      <div className="card narrow-left">
        <form className="row addrow" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { void run(supabase.from('staff').insert({ name: name.trim(), sort_order: list.length + 1 })); setName(''); } }}>
          <input value={name} placeholder={t('name')} onChange={(e) => setName(e.target.value)} />
          <button className="btn">+ {t('add')}</button>
        </form>
        <table>
          <thead><tr><th>{t('name')}</th><th>{t('phone')}</th><th>{t('active')}</th></tr></thead>
          <tbody>
            {list.map((s) => (
              <tr key={s.id}>
                <td><input defaultValue={s.name} onBlur={(e) => e.target.value.trim() && e.target.value !== s.name && run(supabase.from('staff').update({ name: e.target.value.trim() }).eq('id', s.id))} /></td>
                <td><input defaultValue={s.phone ?? ''} inputMode="tel" onBlur={(e) => e.target.value !== (s.phone ?? '') && run(supabase.from('staff').update({ phone: e.target.value || null }).eq('id', s.id))} /></td>
                <td><button className={s.is_active ? 'chip on' : 'chip'} onClick={() => run(supabase.from('staff').update({ is_active: !s.is_active }).eq('id', s.id))}>{s.is_active ? t('active') : t('inactive')}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <span className="msg">{msg}</span>
      </div>
    </section>
  );
}
