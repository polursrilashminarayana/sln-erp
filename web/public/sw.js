// SLN service worker: lets the ERP and the website open without internet once visited.
// Pages: try the network first (always the newest version), fall back to the saved copy.
// Built files (/assets/*, names change every release): saved once, served from the phone.
// Database calls (supabase.co) are never cached — the app keeps its own offline copy for billing.
const VERSION = 'sln-v3';   // same name in web/src/main.tsx
const SHELL = ['./', './index.html', './shop.html', './logo.png?v=2', './logo-192.png', './manifest.webmanifest', './shop.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;            // database, WhatsApp, fonts: straight to the network
  if (req.mode === 'navigate' || url.pathname.endsWith('.html')) {
    e.respondWith(fetch(req).then((res) => {
      const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); return res;
    }).catch(() => caches.match(req, { ignoreVary: true, ignoreSearch: true }).then((r) => r || caches.match(url.pathname.endsWith('shop.html') ? './shop.html' : './index.html'))));
    return;
  }
  if (url.pathname.includes('/assets/') || /\.(png|jpg|webp|svg|webmanifest|woff2?)$/.test(url.pathname)) {
    e.respondWith(caches.match(req, { ignoreVary: true, ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    })));
  }
});

// Tapping a "new online order" notification opens (or focuses) the ERP on Online orders.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './#/online';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const win = list.find((c) => c.url.split('#')[0] === url.split('#')[0]);
    if (win) { return win.focus().then((w) => (w && 'navigate' in w ? w.navigate(url) : w)); }
    return self.clients.openWindow(url);
  }));
});
