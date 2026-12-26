import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { StoreProvider } from './store';
import './boutique.css';
import './market.css';
import './flip.css';
import './more.css';
import './trend.css';

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><StoreProvider><App /></StoreProvider></React.StrictMode>);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  addEventListener('load', () => { void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`); });
}
