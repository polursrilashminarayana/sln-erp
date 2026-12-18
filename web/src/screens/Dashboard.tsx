import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { inDate } from '../lib/format';

export default function Dashboard() {
  const { t, me, session } = useSession();
  const [fy, setFy] = useState<{ label: string; start_date: string; end_date: string } | null>(null);
  const [counters, setCounters] = useState<number>(0);
  const today = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    supabase.from('financial_year').select('label,start_date,end_date').eq('is_current', true).maybeSingle()
      .then(({ data }) => setFy(data));
    supabase.from('counter').select('id').eq('is_active', true)
      .then(({ data }) => setCounters(data?.length ?? 0));
  }, []);

  return (
    <section>
      <h1>{t('welcome')}, {me?.full_name || session?.user.email}</h1>
      <div className="tiles">
        <div className="tile"><div className="tile-label">{t('todayDate')}</div><div className="tile-value">{inDate(today)}</div></div>
        <div className="tile"><div className="tile-label">{t('year')}</div><div className="tile-value">{fy?.label ?? '—'}</div>
          <div className="muted small">{fy ? `${inDate(fy.start_date)} → ${inDate(fy.end_date)}` : ''}</div></div>
        <div className="tile"><div className="tile-label">{t('counter')}</div><div className="tile-value">{counters}</div></div>
        <div className="tile"><div className="tile-label">{t('yourRole')}</div><div className="tile-value">{me ? t(me.role) : ''}</div></div>
      </div>
      <div className="card status">
        <p className="ok">✔ {t('phaseDone')}</p>
        <p className="muted">{t('phaseNext')}</p>
      </div>
    </section>
  );
}
