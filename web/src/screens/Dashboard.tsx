import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { inDate } from '../lib/format';
import { rs } from '../lib/gst';
import OwnerDashboard from './OwnerDashboard';

export default function Dashboard() {
  const { isOwner } = useSession();
  return isOwner ? <OwnerDashboard /> : <CashierDashboard />;
}

function CashierDashboard() {
  const { t, me, session } = useSession();
  const [fy, setFy] = useState<{ label: string; start_date: string; end_date: string } | null>(null);
  const [counters, setCounters] = useState<number>(0);
  const [sales, setSales] = useState<{ total: number; bills: number }>({ total: 0, bills: 0 });
  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

  useEffect(() => {
    supabase.from('financial_year').select('label,start_date,end_date').eq('is_current', true).maybeSingle()
      .then(({ data }) => setFy(data));
    supabase.from('counter').select('id').eq('is_active', true)
      .then(({ data }) => setCounters(data?.length ?? 0));
    supabase.from('sale_bill').select('net_total').eq('bill_date', today).eq('status', 'final')
      .then(({ data }) => setSales({ total: (data ?? []).reduce((a, b) => a + b.net_total, 0), bills: data?.length ?? 0 }));
  }, [today]);

  return (
    <section>
      <h1>{t('welcome')}, {me?.full_name || session?.user.email}</h1>
      <div className="tiles">
        <a className="tile tile-link" href="#/sales"><div className="tile-label">{t('todaySales')}</div><div className="tile-value">{rs(sales.total)}</div>
          <div className="muted small">{sales.bills} {t('bills').toLowerCase()}</div></a>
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
