import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { rs } from '../lib/gst';
import { ding, freshOrders, loadSeen, mergeSeen, saveSeen, unlockSound, type NewOrder } from '../lib/orderAlerts';

const BASE_TITLE = document.title;

/** Owner only: checks for new website orders every 30 s; rings, vibrates and shows a phone notification for each new one. */
export default function OrderAlerts({ onCount, page }: { onCount: (n: number) => void; page: string }) {
  const { t } = useSession();
  const [orders, setOrders] = useState<NewOrder[]>([]);
  const [perm, setPerm] = useState<NotificationPermission | 'none'>(typeof Notification === 'undefined' ? 'none' : Notification.permission);
  const [soundOn, setSoundOn] = useState(() => localStorage.getItem('sln.orderSound') !== 'off');
  const soundRef = useRef(soundOn);
  soundRef.current = soundOn;

  async function check() {
    const { data, error } = await supabase.from('online_order').select('id,order_no,name,total,created_at')
      .eq('status', 'new').order('created_at', { ascending: false }).limit(50);
    if (error || !data) return;
    const list = data as NewOrder[];
    setOrders(list);
    const seen = loadSeen();
    const fresh = freshOrders(list, seen);
    saveSeen(mergeSeen(seen, list));
    if (fresh.length) announce(fresh);
  }

  function announce(fresh: NewOrder[]) {
    if (soundRef.current) ding();
    try { navigator.vibrate?.([300, 150, 300, 150, 300]); } catch { /* ignore */ }
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const title = fresh.length === 1 ? `🛍 ${t('newOnlineOrder')} ${fresh[0].order_no}` : `🛍 ${fresh.length} ${t('newOnlineOrders')}`;
    const body = fresh.map((o) => `${o.name} · ${rs(o.total)}`).join('\n');
    const opts: NotificationOptions = { body, tag: 'sln-order', icon: `${import.meta.env.BASE_URL}logo-192.png`, data: { url: `${location.href.split('#')[0]}#/online` } };
    (opts as NotificationOptions & { renotify?: boolean }).renotify = true;
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      void navigator.serviceWorker.ready.then((r) => r.showNotification(title, opts)).catch(() => new Notification(title, opts));
    } else {
      const n = new Notification(title, opts);
      n.onclick = () => { window.focus(); location.hash = '#/online'; n.close(); };
    }
  }

  useEffect(() => {
    void check();
    const id = setInterval(() => void check(), 30000);
    const onVis = () => { if (document.visibilityState === 'visible') void check(); };
    const unlock = () => unlockSound();
    document.addEventListener('visibilitychange', onVis);
    addEventListener('pointerdown', unlock);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVis); removeEventListener('pointerdown', unlock); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const n = orders.length;
    onCount(n);
    document.title = n ? `(${n}) ${BASE_TITLE}` : BASE_TITLE;
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    try { if (n) void nav.setAppBadge?.(n); else void nav.clearAppBadge?.(); } catch { /* not supported */ }
  }, [orders.length]); // eslint-disable-line react-hooks/exhaustive-deps

  async function turnOn() {
    unlockSound();
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') setPerm(await Notification.requestPermission());
    localStorage.setItem('sln.orderSound', 'on'); setSoundOn(true);
    ding();
  }
  function toggleSound() {
    const v = !soundOn; setSoundOn(v); localStorage.setItem('sln.orderSound', v ? 'on' : 'off');
    if (v) ding();
  }

  const onHere = page === 'online';
  return (
    <>
      {perm === 'default' && (onHere || page === 'dashboard') && (
        <div className="order-alert setup">
          🔔 {t('alertsAsk')} <button className="btn primary mini" onClick={() => void turnOn()}>{t('alertsTurnOn')}</button>
        </div>
      )}
      {orders.length > 0 && !onHere && (
        <a className="order-alert" href="#/online">
          <b>🛍 {orders.length} {orders.length === 1 ? t('newOnlineOrder') : t('newOnlineOrders')}</b>
          <span className="grow">{orders.slice(0, 3).map((o) => `${o.order_no} · ${o.name} · ${rs(o.total)}`).join('   |   ')}</span>
          <span>{t('openIt')} →</span>
        </a>
      )}
      {perm !== 'default' && (onHere || page === 'dashboard') && (
        <button className="btn ghost mini sound-toggle" title={t('orderSound')} onClick={toggleSound}>{soundOn ? '🔔' : '🔕'} {t('orderSound')}</button>
      )}
    </>
  );
}
