import React from 'react';
import ReactDOM from 'react-dom/client';
import { SessionProvider } from './lib/session';
import App from './App';
import './styles.css';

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
      // keep the files this page just loaded, so it opens next time without internet
      const urls = performance.getEntriesByType('resource').map((e) => e.name)
        .filter((u) => u.startsWith(location.origin) && /\/assets\/|\.(png|webmanifest)$/.test(u));
      const c = await caches.open('sln-v1');
      await Promise.all([location.href.split('#')[0], ...urls].map((u) => c.add(u).catch(() => undefined)));
    });
  });
}
