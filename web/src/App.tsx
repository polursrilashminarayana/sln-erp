import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import Icon from './components/Icon';
import PageGuard from './components/PageGuard';
import { useSession } from './lib/session';
import { supabase } from './lib/supabase';
import type { Key } from './lib/i18n';
import Login from './screens/Login';
import Pos from './screens/Pos';
import OrderAlerts from './components/OrderAlerts';

// Each page is its own small file, fetched when first opened (and kept for offline use, see main.tsx)
const Dashboard = lazy(() => import('./screens/Dashboard'));
const ShopDetails = lazy(() => import('./screens/ShopDetails'));
const Branches = lazy(() => import('./screens/Branches'));
const YearSeries = lazy(() => import('./screens/YearSeries'));
const Users = lazy(() => import('./screens/Users'));
const Activity = lazy(() => import('./screens/Activity'));
const Backup = lazy(() => import('./screens/Backup'));
const Products = lazy(() => import('./screens/Products'));
const MastersScreen = lazy(() => import('./screens/MastersScreen'));
const ImportScreen = lazy(() => import('./screens/ImportScreen'));
const Tags = lazy(() => import('./screens/Tags'));
const Sales = lazy(() => import('./screens/Sales'));
const StaffScreen = lazy(() => import('./screens/StaffScreen'));
const Stock = lazy(() => import('./screens/Stock'));
const Purchases = lazy(() => import('./screens/Purchases'));
const PurchaseOrders = lazy(() => import('./screens/PurchaseOrders'));
const Suppliers = lazy(() => import('./screens/Suppliers'));
const Money = lazy(() => import('./screens/Money'));
const Books = lazy(() => import('./screens/Books'));
const GstScreen = lazy(() => import('./screens/GstScreen'));
const Attendance = lazy(() => import('./screens/Attendance'));
const Payroll = lazy(() => import('./screens/Payroll'));
const Customers = lazy(() => import('./screens/Customers'));
const FeedbackPage = lazy(() => import('./screens/FeedbackPage'));
const CardPage = lazy(() => import('./screens/CardPage'));
const AttendancePunch = lazy(() => import('./screens/AttendancePunch'));
const Reports = lazy(() => import('./screens/Reports'));
const OnlineOrders = lazy(() => import('./screens/OnlineOrders'));
const WebsiteAdmin = lazy(() => import('./screens/WebsiteAdmin'));
const AppsPage = lazy(() => import('./screens/AppsPage'));
const Smart = lazy(() => import('./screens/Smart'));
const Transfers = lazy(() => import('./screens/Transfers'));
const Marketplaces = lazy(() => import('./screens/Marketplaces'));
const Bookings = lazy(() => import('./screens/Bookings'));
const DayClose = lazy(() => import('./screens/DayClose'));
const Offers = lazy(() => import('./screens/Offers'));
const Tailoring = lazy(() => import('./screens/Tailoring'));
const StockHub = lazy(() => import('./screens/StockHub'));
const WebExtras = lazy(() => import('./screens/WebExtras'));

type Page = 'dashboard' | 'bookings' | 'dayclose' | 'offers' | 'tailoring' | 'hub' | 'webextras' | 'transfers' | 'marketplaces' | 'smart' | 'apps' | 'reports' | 'online' | 'website' | 'pos' | 'sales' | 'customers' | 'attendance' | 'payroll' | 'money' | 'books' | 'gst' | 'stock' | 'purchases' | 'orders' | 'suppliers' | 'staff' | 'products' | 'tags' | 'masters' | 'import' | 'shop' | 'branches' | 'years' | 'users' | 'activity' | 'backup';
interface NavItem { page: Page; label: Key; ownerOnly: boolean }
// Related pages sit together: one heading in the menu, and a tab strip on top of each page.
const GROUPS: { id: string; label: Key; items: NavItem[] }[] = [
  { id: 'home', label: 'dashboard', items: [
    { page: 'dashboard', label: 'dashboard', ownerOnly: false },
    { page: 'reports', label: 'reports', ownerOnly: true },
    { page: 'smart', label: 'smartHelpers', ownerOnly: true },
  ] },
  { id: 'sales', label: 'grpSales', items: [
    { page: 'pos', label: 'billing', ownerOnly: false },
    { page: 'bookings', label: 'bookings', ownerOnly: false },
    { page: 'tailoring', label: 'tailoring', ownerOnly: false },
    { page: 'sales', label: 'sales', ownerOnly: false },
    { page: 'dayclose', label: 'dayClose', ownerOnly: false },
    { page: 'offers', label: 'offers', ownerOnly: true },
    { page: 'customers', label: 'customers', ownerOnly: true },
  ] },
  { id: 'online', label: 'grpOnline', items: [
    { page: 'online', label: 'onlineOrders', ownerOnly: true },
    { page: 'website', label: 'website', ownerOnly: true },
    { page: 'webextras', label: 'webExtras', ownerOnly: true },
    { page: 'marketplaces', label: 'marketplaces', ownerOnly: true },
  ] },
  { id: 'stock', label: 'grpStock', items: [
    { page: 'hub', label: 'stockHub', ownerOnly: false },
    { page: 'products', label: 'products', ownerOnly: false },
    { page: 'stock', label: 'stockTitle', ownerOnly: true },
    { page: 'tags', label: 'priceTags', ownerOnly: false },
    { page: 'transfers', label: 'transfers', ownerOnly: false },
    { page: 'import', label: 'importItems', ownerOnly: true },
    { page: 'masters', label: 'masters', ownerOnly: true },
  ] },
  { id: 'purchase', label: 'grpPurchase', items: [
    { page: 'purchases', label: 'purchases', ownerOnly: true },
    { page: 'orders', label: 'purchaseOrders', ownerOnly: true },
    { page: 'suppliers', label: 'suppliers', ownerOnly: true },
  ] },
  { id: 'staff', label: 'grpStaff', items: [
    { page: 'attendance', label: 'attendance', ownerOnly: false },
    { page: 'staff', label: 'salesStaff', ownerOnly: true },
    { page: 'payroll', label: 'grpSalaryIncentive', ownerOnly: true },
  ] },
  { id: 'accounts', label: 'grpAccounts', items: [
    { page: 'money', label: 'moneyTitle', ownerOnly: true },
    { page: 'books', label: 'books', ownerOnly: true },
    { page: 'gst', label: 'gstReturns', ownerOnly: true },
  ] },
  { id: 'settings', label: 'grpSettings', items: [
    { page: 'shop', label: 'shop', ownerOnly: true },
    { page: 'branches', label: 'branches', ownerOnly: true },
    { page: 'years', label: 'years', ownerOnly: true },
    { page: 'users', label: 'users', ownerOnly: true },
    { page: 'activity', label: 'activity', ownerOnly: true },
    { page: 'backup', label: 'backup', ownerOnly: true },
    { page: 'apps', label: 'apps', ownerOnly: false },
  ] },
];
const NAV: NavItem[] = GROUPS.flatMap((g) => g.items);

function pageFromHash(): Page {
  const h = location.hash.replace('#/', '') as Page;
  return NAV.some((n) => n.page === h) ? h : 'dashboard';
}

export default function App() {
  const { ready, session, me, t, lang, setLang, isOwner } = useSession();
  const [page, setPage] = useState<Page>(pageFromHash());
  const [online, setOnline] = useState(navigator.onLine);
  const [menuOpen, setMenuOpen] = useState(false);
  const [newOrders, setNewOrders] = useState(0);
  const tabsRef = useRef<HTMLDivElement>(null);
  // the open page's tab is always in view, and a new page starts at its top
  useEffect(() => {
    const box = tabsRef.current, on = box?.querySelector<HTMLElement>('.on');
    if (box && on) box.scrollTo({ left: on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2 });
    scrollTo(0, 0);
  }, [page, me, lang]);
  const [openGroups, setOpenGroups] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('sln.navOpen') ?? '[]') as string[]; } catch { return []; } });
  const toggleGroup = (id: string) => {
    const next = openGroups.includes(id) ? openGroups.filter((x) => x !== id) : [...openGroups, id];
    setOpenGroups(next); localStorage.setItem('sln.navOpen', JSON.stringify(next));
  };

  useEffect(() => {
    const onHash = () => setPage(pageFromHash());
    const on = () => setOnline(true), off = () => setOnline(false);
    addEventListener('hashchange', onHash); addEventListener('online', on); addEventListener('offline', off);
    return () => { removeEventListener('hashchange', onHash); removeEventListener('online', on); removeEventListener('offline', off); };
  }, []);

  const fb = location.hash.match(/^#\/f\/([0-9a-fA-F-]{36})/);
  if (fb) return <Suspense fallback={<div className="center muted">…</div>}><FeedbackPage billKey={fb[1]} /></Suspense>;
  const lc = location.hash.match(/^#\/card\/([0-9a-fA-F-]{36})/);
  if (lc) return <Suspense fallback={<div className="center muted">…</div>}><CardPage cardKey={lc[1]} /></Suspense>;
  const qa = location.hash.match(/^#\/qa\/([0-9]+\.[0-9a-f]{20})/);
  if (qa) return <Suspense fallback={<div className="center muted">…</div>}><AttendancePunch token={qa[1]} /></Suspense>;
  if (!ready) return <div className="center muted">{t('loading')}</div>;
  if (!session) return <Login />;
  if (!me || !me.is_active) {
    return (
      <div className="center">
        <div className="card narrow">
          <Brand />
          <h2>{t('pendingTitle')}</h2>
          <p className="muted">{t('pendingText')}</p>
          <button className="btn ghost" onClick={() => supabase.auth.signOut()}>{t('signOut')}</button>
        </div>
      </div>
    );
  }

  const visible = NAV.filter((n) => !n.ownerOnly || isOwner);
  const current = visible.some((n) => n.page === page) ? page : 'dashboard';
  const groups = GROUPS.map((g) => ({ ...g, items: g.items.filter((n) => !n.ownerOnly || isOwner) })).filter((g) => g.items.length > 0);
  const currentGroup = groups.find((g) => g.items.some((n) => n.page === current));

  return (
    <div className="shell">
      <header className="topbar">
        <button className="btn ghost menu-btn" aria-label="Menu" onClick={() => setMenuOpen(!menuOpen)}>☰{newOrders > 0 && <span className="nav-badge">{newOrders}</span>}</button>
        <Brand />
        <div className="spacer" />
        <select aria-label={t('language')} value={lang} onChange={(e) => setLang(e.target.value as 'en' | 'ta')}>
          <option value="en">English</option>
          <option value="ta">தமிழ்</option>
        </select>
        <span className="who">{me.full_name || session.user.email} · {t(me.role)}</span>
        <button className="btn ghost" onClick={() => supabase.auth.signOut()}>{t('signOut')}</button>
      </header>
      {!online && <div className="offline">{t('offline')}</div>}
      <nav className={menuOpen ? 'side open' : 'side'}>
        {groups.map((g) => {
          if (g.items.length === 1) {
            const n = g.items[0];
            return <a key={g.id} href={`#/${n.page}`} className={current === n.page ? 'active' : ''} onClick={() => setMenuOpen(false)}><Icon name={g.id} /> {t(n.label)}</a>;
          }
          const isOpen = openGroups.includes(g.id) || g === currentGroup;
          const badge = g.id === 'online' && newOrders > 0;
          return (
            <div key={g.id} className="nav-group">
              <button className={`nav-head ${g === currentGroup ? 'here' : ''}`} aria-expanded={isOpen} onClick={() => toggleGroup(g.id)}>
                <span><Icon name={g.id} /> {t(g.label)}{badge && !isOpen && <span className="nav-badge">{newOrders}</span>}</span><span className="caret">{isOpen ? '▾' : '▸'}</span>
              </button>
              {isOpen && g.items.map((n) => (
                <a key={n.page} href={`#/${n.page}`} className={`sub ${current === n.page ? 'active' : ''}`} onClick={() => setMenuOpen(false)}>
                  {t(n.label)}{n.page === 'online' && newOrders > 0 && <span className="nav-badge">{newOrders}</span>}
                </a>
              ))}
            </div>
          );
        })}
      </nav>
      <main className="content">
        {isOwner && <OrderAlerts page={current} onCount={setNewOrders} />}
        {currentGroup && currentGroup.items.length > 1 && (
          <div className="group-tabs no-print" role="tablist" ref={tabsRef}>
            {currentGroup.items.map((n) => (
              <a key={n.page} role="tab" aria-selected={current === n.page} href={`#/${n.page}`} className={current === n.page ? 'on' : ''}>
                {t(n.label)}{n.page === 'online' && newOrders > 0 && <span className="nav-badge">{newOrders}</span>}
              </a>
            ))}
          </div>
        )}
        <PageGuard page={current} text={t('pageBroke')} button={t('reload')}><Suspense fallback={<div className="skeleton" aria-label={t('loading')}><i /><i /><i /></div>}>
        {current === 'dashboard' && <Dashboard />}
        {current === 'pos' && <Pos />}
        {current === 'sales' && <Sales />}
        {current === 'bookings' && <Bookings />}
        {current === 'dayclose' && <DayClose />}
        {current === 'offers' && <Offers />}
        {current === 'tailoring' && <Tailoring />}
        {current === 'staff' && <StaffScreen />}
        {current === 'hub' && <StockHub />}
        {current === 'webextras' && <WebExtras />}
        {current === 'stock' && <Stock />}
        {current === 'purchases' && <Purchases />}
        {current === 'orders' && <PurchaseOrders />}
        {current === 'suppliers' && <Suppliers />}
        {current === 'money' && <Money />}
        {current === 'books' && <Books />}
        {current === 'gst' && <GstScreen />}
        {current === 'attendance' && <Attendance />}
        {current === 'payroll' && <Payroll />}
        {current === 'customers' && <Customers />}
        {current === 'reports' && <Reports />}
        {current === 'online' && <OnlineOrders />}
        {current === 'website' && <WebsiteAdmin />}
        {current === 'apps' && <AppsPage />}
        {current === 'smart' && <Smart />}
        {current === 'transfers' && <Transfers />}
        {current === 'marketplaces' && <Marketplaces />}
        {current === 'products' && <Products />}
        {current === 'tags' && <Tags />}
        {current === 'masters' && <MastersScreen />}
        {current === 'import' && <ImportScreen />}
        {current === 'shop' && <ShopDetails />}
        {current === 'branches' && <Branches />}
        {current === 'years' && <YearSeries />}
        {current === 'users' && <Users />}
        {current === 'activity' && <Activity />}
        {current === 'backup' && <Backup />}
        </Suspense></PageGuard>
      </main>
      {menuOpen && <div className="side-back" onClick={() => setMenuOpen(false)} />}
      <nav className="phone-bar no-print" aria-label="Quick menu">
        {([['dashboard', 'home', 'dashboard'], ['pos', 'bill', 'billing'], ['sales', 'sales', 'sales'], ['hub', 'stock', 'stockHub']] as const).map(([p, ic, l]) =>
          <a key={p} href={`#/${p}`} className={current === p ? 'on' : ''} aria-current={current === p ? 'page' : undefined} onClick={() => setMenuOpen(false)}><Icon name={ic} size={22} /><span>{t(l)}</span></a>)}
        <button className={menuOpen ? 'on' : ''} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}><Icon name="menu" size={22} /><span>{t('menu')}</span>{newOrders > 0 && <span className="nav-badge">{newOrders}</span>}</button>
      </nav>
    </div>
  );
}

export function Brand() {
  return (
    <div className="brand">
      <img src={`${import.meta.env.BASE_URL}logo.png?v=2`} alt="SLN" width={44} height={44} />
      <div>
        <div className="brand-name">Sri Lashmi Narayana</div>
        <div className="brand-tag">Silks &amp; Readymades</div>
      </div>
    </div>
  );
}
