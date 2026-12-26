import { useEffect, useState } from 'react';
import type { SKey } from '../shop/i18n';
import { call, rs, wa, type Me, type Session } from './api';
import { useStore } from './store';
import { KeptOrders } from './More';

export default function Account() {
  const s = useStore();
  const [me, setMe] = useState<Me | null>(null);
  const [off, setOff] = useState(false);
  useEffect(() => {
    if (!s.session) { setMe(null); return; }
    void call<Me>('shop_me', { p_token: s.session.token }).then((r) => {
      if (r.missing) { setOff(true); return; }
      if (!r.data) { s.setLogin(null); return; }   // expired login
      setMe(r.data);
    });
  }, [s.session?.token]); // eslint-disable-line react-hooks/exhaustive-deps

  if (off) return <section className="b-page b-card-box narrow center"><h1 className="b-h1">{s.t('account')}</h1><p className="b-muted">Customer login is coming soon.</p></section>;
  if (!s.session) return <Login />;
  return (
    <section className="b-page">
      <div className="b-acct-head">
        <span className="b-avatar">{(s.session.name[0] ?? '?').toUpperCase()}</span>
        <div><h1 className="b-h1">{s.t('hello')}, {s.session.name}</h1><p className="b-muted">+91 {s.session.mobile}</p></div>
        <button className="b-btn ghost small" onClick={() => { void call('shop_logout', { p_token: s.session!.token }); s.setLogin(null); }}>{s.t('logout')}</button>
      </div>
      <div className="b-acct-grid">
        <div className="b-card-box">
          <h3>{s.t('myOrders')}</h3>
          {!me ? <p className="b-muted">{s.t('loading')}</p> : me.orders.length === 0 ? <p className="b-muted">{s.t('noOrders')}</p> : me.orders.map((o) => (
            <div key={o.order_no} className="b-order">
              <div><b>{o.order_no}</b><small>{new Date(o.created_at).toLocaleDateString('en-IN', { dateStyle: 'medium' })} · {o.items.map((i) => `${i.description} × ${i.qty}`).join(', ')}</small></div>
              <span className={`b-pill ${o.status}`}>{s.t(`status_${o.status}` as SKey)}</span>
              <b>{rs(o.total)}</b>
              <span className="b-order-links">
                <a className="b-link" href={`#/track/${o.track_key}`}>{s.t('track')} →</a>
                {o.status === 'delivered' && o.items[0] && <a className="b-link" href={`#/p/${o.items[0].product_id}/-`}>✎ {s.t('writeReview')}</a>}
              </span>
            </div>
          ))}
        </div>
        <div className="b-card-box">
          <h3>{s.t('savedAddress')}</h3>
          {me?.address ? <p>{me.address.address}<br />{me.address.city} {me.address.pincode}</p> : <p className="b-muted">—</p>}
          <p><a className="b-link" href="#/help">{s.t('help')}</a></p>
          <p><a className="b-link" href="#/wish">♡ {s.t('wishlist')} ({s.wish.length})</a></p>
          <p><a className="b-link" href={wa(s.site!.whatsapp, 'Hello')} target="_blank" rel="noreferrer">💬 WhatsApp</a></p>
        </div>
      </div>
    </section>
  );
}

function Login() {
  const s = useStore();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [mobile, setMobile] = useState('');
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true); setErr('');
    const r = await call<Session & { error?: string }>(mode === 'login' ? 'shop_login' : 'shop_signup', { p: { mobile, pin, name } });
    setBusy(false);
    if (r.missing) { setErr('Customer login is coming soon.'); return; }
    if (r.error || !r.data) { setErr(r.error ?? 'Error'); return; }
    if (r.data.error) { setErr(r.data.error); return; }
    s.setLogin({ token: r.data.token, mobile: r.data.mobile, name: r.data.name });
    s.toast(`${s.t('hello')}, ${r.data.name}!`);
  }
  return (
    <section className="b-page">
      <div className="b-card-box narrow b-login">
        <div className="b-tabs2"><button className={mode === 'login' ? 'on' : ''} onClick={() => setMode('login')}>{s.t('login')}</button><button className={mode === 'signup' ? 'on' : ''} onClick={() => setMode('signup')}>{s.t('signup')}</button></div>
        <p className="b-muted">{s.t('loginWhy')}</p>
        <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          {mode === 'signup' && <label className="b-field">{s.t('name')}<input value={name} autoComplete="name" onChange={(e) => setName(e.target.value)} /></label>}
          <label className="b-field">{s.t('mobile')}<input value={mobile} inputMode="tel" autoComplete="tel" maxLength={13} onChange={(e) => setMobile(e.target.value)} /></label>
          <label className="b-field">{mode === 'signup' ? s.t('newPin') : s.t('pin')}<input value={pin} type="password" inputMode="numeric" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} maxLength={6} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} /></label>
          {err && <p className="b-bad small">{err}</p>}
          <button className="b-btn wide" disabled={busy || pin.length < 4 || mobile.replace(/\D/g, '').length < 10}>{mode === 'login' ? s.t('login') : s.t('signup')}</button>
        </form>
        <p className="b-muted small">{mode === 'login' ? <>{s.t('noAccount')} <button className="b-link" onClick={() => setMode('signup')}>{s.t('signup')}</button></> : <>{s.t('haveAccount')} <button className="b-link" onClick={() => setMode('login')}>{s.t('login')}</button></>}</p>
        <p className="b-muted small"><a href={wa(s.site!.whatsapp, 'Hello, I forgot my website PIN')} target="_blank" rel="noreferrer">{s.t('forgotPin')}</a></p>
      </div>
      <KeptOrders />
    </section>
  );
}
