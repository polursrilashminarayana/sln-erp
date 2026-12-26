import React from 'react';
import ReactDOM from 'react-dom/client';
import { SessionProvider } from './lib/session';
import App from './App';
import './styles.css';
import './trend.css';

// A page file can be missing right after a new version is published: load the new version once.
addEventListener('vite:preloadError', (e) => {
  const last = Number(sessionStorage.getItem('sln.reload') ?? 0);
  if (Date.now() - last < 60000 || !navigator.onLine) return;
  e.preventDefault(); sessionStorage.setItem('sln.reload', String(Date.now())); location.reload();
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <SessionProvider>
      <App />
    </SessionProvider>
  </React.StrictMode>,
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  addEventListener('load', () => {
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).then(() => navigator.serviceWorker.ready).then(async () => {
      // keep every ERP page file (list made at build time), so all pages open without internet; done quietly after the first screen
      await new Promise((r) => setTimeout(r, 3000));
      const files = await fetch(`${import.meta.env.BASE_URL}erp-files.json`).then((r) => r.json() as Promise<string[]>).catch(() => []);
      const c = await caches.open('sln-v3');           // same name as VERSION in sw.js
      const have = new Set((await c.keys()).map((r) => r.url));
      for (const f of files) {
        const u = new URL(`${import.meta.env.BASE_URL}${f}`, location.origin).href;
        if (!have.has(u)) await c.add(u).catch(() => undefined);
      }
      await c.add(location.href.split('#')[0]).catch(() => undefined);
    });
  });
}
