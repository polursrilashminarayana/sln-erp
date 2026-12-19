import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { rs } from '../lib/gst';
import { inDate } from '../lib/format';
import BarChart from '../components/BarChart';
import AiBrief from '../components/AiBrief';
import { whatsappUrl } from '../components/Receipt';
import { change, summaryText, type Dash, type Split, type SplitPart } from '../lib/summary';

const SHOP = 'Sri Lashmi Narayana Silks & Readymades';
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

export default function OwnerDashboard() {
  const { t } = useSession();
  const [day, setDay] = useState(today());
  const [d, setD] = useState<Dash | null>(null);
  const [sp, setSp] = useState<Split | null>(null);
  const [ownerWa, setOwnerWa] = useState('');
  const [err, setErr] = useState('');

  async function load() {
    const [r, s, c] = await Promise.all([
      supabase.rpc('dashboard', { p_day: day }),
      supabase.rpc('sales_split', { p_day: day }),
      supabase.from('company').select('whatsapp,phone').eq('id', 1).maybeSingle(),
    ]);
    if (r.error) setErr(r.error.message); else { setErr(''); setD(r.data as Dash); }
    setSp(s.error ? null : (s.data as Split));
    const co = c.data as { whatsapp: string | null; phone: string | null } | null;
    setOwnerWa(localStorage.getItem('sln.ownerWa') ?? co?.whatsapp ?? co?.phone ?? '');
  }
  useEffect(() => {
    void load();
    if (day !== today()) return;
    const id = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 60000);
    return () => clearInterval(id);
  }, [day]); // eslint-disable-line react-hooks/exhaustive-deps

  if (err) return <section><h1>{t('dashboard')}</h1><p className="bad-text">{err}</p></section>;
  if (!d) return <section><h1>{t('dashboard')}</h1><p className="muted">{t('loading')}</p></section>;

  const avg = d.today.bills ? d.today.sales / d.today.bills : 0;
  const margin = d.today.taxable ? (100 * d.today.profit) / d.today.taxable : 0;
  const mMargin = d.mtd.taxable ? (100 * d.mtd.profit) / d.mtd.taxable : 0;
  const drawer = d.cash_today.cash_sales + d.cash_today.cash_in_other - d.cash_today.cash_out;
  const payTotal = d.payments.reduce((s, p) => s + p.amount, 0) || 1;
  const staffMax = Math.max(...d.staff.map((s) => s.sales), 1);
  const alerts = [
    d.stock.low + d.stock.out > 0 && { text: `${d.stock.low} ${t('lowStockItems')}, ${d.stock.out} ${t('soldOutItems')}`, href: '#/reports', report: 'low_stock' },
    d.stock.dead_value > 0 && { text: `${rs(d.stock.dead_value)} ${t('deadStockValue')}`, href: '#/reports', report: 'dead_stock' },
    d.customer_dues > 0 && { text: `${rs(d.customer_dues)} ${t('customersOwe')}`, href: '#/customers' },
    d.supplier_dues > 0 && { text: `${rs(d.supplier_dues)} ${t('toPaySuppliers')}`, href: '#/suppliers' },
    d.open_credit_notes > 0 && { text: `${rs(d.open_credit_notes)} ${t('openCreditNotes')}`, href: '#/reports', report: 'credit_notes' },
    d.present_today < d.staff_count && day === today() && { text: `${t('attendance')}: ${d.present_today}/${d.staff_count}`, href: '#/attendance' },
  ].filter(Boolean) as { text: string; href: string; report?: string }[];

  function sendSummary() {
    let num = ownerWa;
    if (!num) { num = prompt(t('ownerWaPrompt')) ?? ''; if (!num) return; localStorage.setItem('sln.ownerWa', num); setOwnerWa(num); }
    window.open(whatsappUrl(num, summaryText(d!, SHOP, sp)), '_blank', 'noopener');
  }

  return (
    <section className="owner-dash">
      <div className="row gap wrap">
        <h1 className="grow">{t('dashboard')}</h1>
        <input type="date" value={day} max={today()} onChange={(e) => setDay(e.target.value || today())} />
        <button className="btn ghost" onClick={() => void load()}>↻</button>
        <button className="btn primary" onClick={sendSummary}>📲 {t('sendSummary')}</button>
      </div>

      {day === today() && <AiBrief />}

      <div className="kpi-row">
        <Kpi label={day === today() ? t('todaySales') : inDate(day)} value={rs(d.today.sales)} delta={change(d.today.sales, d.last_week)} deltaLabel={t('vsLastWeek')} big />
        <Kpi label={t('bills')} value={String(d.today.bills)} sub={`${t('avgBill')} ${rs(avg)}`} />
        <Kpi label={t('profitToday')} value={rs(d.today.profit)} sub={`${margin.toFixed(1)}% ${t('margin')}`} />
        <Kpi label={t('cashInDrawer')} value={rs(drawer)} sub={`${t('cashSales')} ${rs(d.cash_today.cash_sales)} − ${t('paidOut')} ${rs(d.cash_today.cash_out)}`} />
        <Kpi label={t('monthSoFar')} value={rs(d.mtd.sales)} delta={change(d.mtd.sales, d.mtd.last_month_same)} deltaLabel={t('vsLastMonth')} />
        <Kpi label={t('profitMonth')} value={rs(d.mtd.profit - d.expenses_mtd)} sub={`${t('gross')} ${rs(d.mtd.profit)} (${mMargin.toFixed(1)}%) − ${t('expenses')} ${rs(d.expenses_mtd)}`} />
      </div>

      {sp && <SplitCard sp={sp} isToday={day === today()} />}

      {alerts.length > 0 && (
        <div className="card alerts">
          {alerts.map((a, i) => <a key={i} href={a.href} onClick={() => a.report && localStorage.setItem('sln.report', a.report)}>⚠ {a.text}</a>)}
        </div>
      )}

      <div className="dash-grid">
        <div className="card wide">
          <h3>{t('last30Days')}</h3>
          <BarChart bars={d.trend.map((x) => ({ label: x.day.slice(8), hint: `${inDate(x.day)} · ${x.bills} ${t('bills').toLowerCase()}`, value: x.sales }))}
            format={(v) => rs(v)} highlightLast ariaLabel={t('last30Days')} />
        </div>
        <div className="card">
          <h3>{t('byHour')}</h3>
          {d.hours.length ? <BarChart height={150} bars={d.hours.map((h) => ({ label: `${h.hour}`, hint: `${h.hour}:00–${h.hour + 1}:00`, value: h.sales }))} format={(v) => rs(v)} ariaLabel={t('byHour')} />
            : <p className="muted small">{t('noSalesYet')}</p>}
        </div>
        <div className="card">
          <h3>{t('howPaid')}</h3>
          {d.payments.length === 0 && <p className="muted small">{t('noSalesYet')}</p>}
          {d.payments.map((p) => (
            <div key={p.mode} className="hbar"><span>{t(`pay_${p.mode}` as never)}</span>
              <div className="track"><div style={{ width: `${(100 * p.amount) / payTotal}%` }} /></div><b>{rs(p.amount)}</b></div>
          ))}
        </div>
        <div className="card">
          <h3>{t('staffToday')}</h3>
          {d.staff.length === 0 && <p className="muted small">{t('noSalesYet')}</p>}
          {d.staff.map((s) => (
            <div key={s.name} className="hbar"><span>{s.name} <span className="muted small">({s.bills})</span></span>
              <div className="track"><div style={{ width: `${(100 * s.sales) / staffMax}%` }} /></div><b>{rs(s.sales)}</b></div>
          ))}
        </div>
        <div className="card">
          <h3>{t('topThisWeek')}</h3>
          {d.top_items.length === 0 && <p className="muted small">—</p>}
          <table className="list small"><tbody>
            {d.top_items.map((x) => <tr key={x.name}><td>{x.name}</td><td className="num">{x.qty}</td><td className="num">{rs(x.sales)}</td></tr>)}
          </tbody></table>
        </div>
        <div className="card">
          <h3>{t('shopHealth')}</h3>
          <div className="tl"><span>{t('stockValue')}</span><b>{rs(d.stock.value)}</b></div>
          <div className="tl"><span>{t('piecesInStock')}</span><b>{d.stock.pieces.toLocaleString('en-IN')}</b></div>
          <div className="tl"><span>{t('newCustomersMonth')}</span><b>{d.new_customers_mtd}</b></div>
          <div className="tl"><span>{t('pointsOut')}</span><b>{d.points_out.toLocaleString('en-IN')}</b></div>
          <div className="tl"><span>{t('rating30')}</span><b>{d.rating_30 != null ? `${d.rating_30} ★ (${d.ratings_30})` : '—'}</b></div>
          <a className="btn ghost mini" href="#/reports">{t('allReports')} →</a>
        </div>
      </div>
      <p className="small muted">{t('dashHelp')}</p>
    </section>
  );
}

function SplitCard({ sp, isToday }: { sp: Split; isToday: boolean }) {
  const { t } = useSession();
  const o = sp.orders;
  const rows = (p: SplitPart) => [
    { k: t('websiteSale'), v: p.website }, { k: 'Meesho', v: p.meesho }, { k: 'Amazon', v: p.amazon }, { k: 'Flipkart', v: p.flipkart },
  ].filter((x) => x.v !== 0);
  const block = (label: string, p: SplitPart) => {
    const pct = p.total > 0 ? Math.round((100 * p.online) / p.total) : 0;
    return (
      <div className="split-block">
        <div className="split-title">{label}</div>
        <div className="split-row">
          <div><span className="muted small">🏬 {t('shopSale')}</span><b>{rs(p.shop)}</b><span className="muted small">{p.shop_bills} {t('bills').toLowerCase()}</span></div>
          <div><span className="muted small">🌐 {t('onlineSale')}</span><b>{rs(p.online)}</b><span className="muted small">{p.online_bills} {t('bills').toLowerCase()}{rows(p).length ? ' · ' + rows(p).map((x) => `${x.k} ${rs(x.v)}`).join(' · ') : ''}</span></div>
          <div className="split-total"><span className="small">{t('totalSale')}</span><b>{rs(p.total)}</b></div>
        </div>
        <div className="split-bar" title={`${t('onlineSale')} ${pct}%`}><div style={{ width: `${100 - pct}%` }} /><div style={{ width: `${pct}%` }} /></div>
      </div>
    );
  };
  return (
    <div className="card split-card">
      <div className="row gap wrap"><h3 className="grow">{t('salesSplit')}</h3>
        <a className="btn ghost mini" href="#/online">🛍 {o.new} {t('ordersNew')} · {o.to_bill} {t('ordersToBill')} ({rs(o.to_bill_value)})</a></div>
      <div className="split-grid">
        {block(isToday ? t('todaySales') : inDate(sp.day), sp.today)}
        {block(t('thisMonth'), sp.mtd)}
      </div>
      <p className="small muted">{isToday && o.placed_today > 0 ? `${o.placed_today} ${t('ordersPlacedToday')} (${rs(o.placed_today_value)}). ` : ''}{t('splitHelp')}</p>
    </div>
  );
}

function Kpi({ label, value, sub, delta, deltaLabel, big }: { label: string; value: string; sub?: string; delta?: number | null; deltaLabel?: string; big?: boolean }) {
  return (
    <div className={`kpi ${big ? 'big' : ''}`}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {delta != null && <div className={`kpi-delta ${delta >= 0 ? 'up' : 'down'}`}>{delta >= 0 ? '▲' : '▼'} {Math.abs(delta)}% <span className="muted">{deltaLabel}</span></div>}
      {sub && <div className="kpi-sub">{sub}</div>}
    </div>
  );
}
