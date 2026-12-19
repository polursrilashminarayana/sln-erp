import { useEffect, useState } from 'react';
import { browserSupportsWebAuthn, platformAuthenticatorIsAvailable, startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { supabase } from '../lib/supabase';

// Public page a staff member opens by scanning the QR on the counter screen: #/qa/<token>. No login.
// Fingerprint (the phone's own fingerprint / face lock) or PIN; shop location checked when the owner switched it on.
interface S { id: string; name: string; in_at: string | null; out_at: string | null }
interface Info { staff: S[]; loc_on: boolean; finger_on: boolean; pin_allowed: boolean }
interface Done { name: string; action: string; at: string; late: boolean; in_at?: string; error?: string }
type Pos = { lat: number; lng: number; acc: number } | null;

const time = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '';
const ls = { get: (k: string) => { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
const fingerKey = (id: string) => `sln.attFinger.${id}`;

async function edge(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('attendance', { body });
  if (error) throw new Error('No internet or the server did not answer. Try again or use your PIN.');
  if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error);
  return data as Record<string, unknown>;
}

export default function AttendancePunch({ token }: { token: string }) {
  const [info, setInfo] = useState<Info | null | undefined>(undefined);
  const [err, setErr] = useState('');
  const [who, setWho] = useState(() => ls.get('sln.attStaff'));
  const [pin, setPin] = useState('');
  const [usePin, setUsePin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [pos, setPos] = useState<Pos>(null);
  const [posMsg, setPosMsg] = useState('');
  const [canFinger, setCanFinger] = useState(false);
  const [offer, setOffer] = useState<string>('');   // PIN kept only to link the fingerprint right after a PIN mark
  const [linked, setLinked] = useState(false);

  useEffect(() => {
    supabase.rpc('att_info', { p_token: token }).then(({ data, error }) => {
      if (error) { setErr(error.message); setInfo(null); return; }
      const d = data as Info;
      setInfo(d);
      setWho((w) => (d.staff.some((x) => x.id === w) ? w : ''));
      if (d.loc_on) getPos();
    });
    if (browserSupportsWebAuthn()) void platformAuthenticatorIsAvailable().then(setCanFinger);
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  function getPos(): Promise<Pos> {
    return new Promise((res) => {
      if (!navigator.geolocation) { setPosMsg('This phone cannot share location.'); res(null); return; }
      setPosMsg('Finding your location… · இடம் கண்டறிகிறது…');
      navigator.geolocation.getCurrentPosition(
        (p) => { const v = { lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) }; setPos(v); setPosMsg(`📍 Location found (±${v.acc} m)`); res(v); },
        () => { setPosMsg('Allow location for this page, and turn on GPS · இருப்பிட அனுமதி கொடுங்கள்'); res(null); },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
    });
  }
  const here = async () => (info?.loc_on ? (pos ?? (await getPos())) : null);

  async function byPin() {
    setBusy(true); setErr('');
    const p = await here();
    const { data, error } = await supabase.rpc('att_punch', { p_token: token, p_staff: who, p_pin: pin, p_lat: p?.lat ?? null, p_lng: p?.lng ?? null, p_acc: p?.acc ?? null });
    setBusy(false);
    if (error) { setPin(''); return setErr(error.message); }
    const d = data as Done;
    if (d.error) { setPin(''); return setErr(d.error === 'Wrong PIN' ? 'Wrong PIN · தவறான PIN' : d.error); }
    ls.set('sln.attStaff', who);
    if (info?.finger_on && canFinger && !ls.get(fingerKey(who))) setOffer(pin);
    setPin(''); setDone(d);
  }
  async function byFinger() {
    setBusy(true); setErr('');
    try {
      const p = await here();
      const o = await edge({ action: 'auth_options', token, staff: who });
      const response = await startAuthentication({ optionsJSON: o.options as never });
      const d = await edge({ action: 'auth_verify', token, staff: who, response, lat: p?.lat, lng: p?.lng, acc: p?.acc }) as unknown as Done;
      ls.set('sln.attStaff', who); setDone(d);
    } catch (e) {
      const m = (e as Error).message;
      setErr(/NotAllowed|cancel|timed out/i.test(m) ? 'Fingerprint cancelled. Try again or use your PIN.' : m);
    }
    setBusy(false);
  }
  async function linkFinger() {
    setBusy(true); setErr('');
    try {
      const o = await edge({ action: 'reg_options', token, staff: who, pin: offer });
      const response = await startRegistration({ optionsJSON: o.options as never });
      await edge({ action: 'reg_verify', token, staff: who, response, device: navigator.userAgent.replace(/.*\(([^)]*)\).*/, '$1') });
      ls.set(fingerKey(who), '1'); setLinked(true); setOffer('');
    } catch (e) {
      const m = (e as Error).message;
      setErr(/NotAllowed|cancel|timed out/i.test(m) ? 'Cancelled. You can do this next time.' : /expired/i.test(m) ? 'QR expired — scan again and use PIN once more to link.' : m);
    }
    setBusy(false);
  }

  const me = info?.staff.find((x) => x.id === who);
  const next = !me?.in_at ? 'IN · வருகை' : 'OUT · வெளியேறு';
  const fingerReady = !!who && !!info?.finger_on && canFinger && !!ls.get(fingerKey(who));
  const showPin = !fingerReady || (!!info?.pin_allowed && usePin);   // without a linked fingerprint the PIN always works

  return (
    <div className="center fb-page">
      <div className="card narrow att-punch">
        <img src={`${import.meta.env.BASE_URL}logo.png?v=2`} alt="" className="fb-logo" />
        <h2>Sri Lashmi Narayana</h2>
        <p className="muted">Staff attendance · ஊழியர் வருகை</p>
        {info === undefined && <p className="muted">…</p>}
        {info === null && <p className="bad-text">{err || 'This QR has expired.'}<br /><span className="ta">கவுண்டர் திரையில் உள்ள QR-ஐ மீண்டும் ஸ்கேன் செய்யவும்.</span></p>}
        {done && (
          <div className="att-done">
            <div className="att-big">✓</div>
            <h3>{done.name}</h3>
            {done.action === 'in' && <p><b>IN</b> · வருகை {time(done.at)}{done.late && <span className="pill warn">Late · தாமதம்</span>}</p>}
            {done.action === 'out' && <p><b>OUT</b> · வெளியேறினார் {time(done.at)}<br /><span className="small muted">IN {time(done.in_at)}</span></p>}
            {done.action === 'already_in' && <p>Already IN at {time(done.at)} · ஏற்கனவே வருகை பதிவானது.<br /><span className="small muted">Scan again when you leave · செல்லும்போது மீண்டும் ஸ்கேன் செய்யவும்</span></p>}
            {offer && !linked && (
              <div className="att-offer">
                <p>👆 Use your fingerprint next time instead of the PIN?<br /><span className="ta">அடுத்த முறை PIN-க்கு பதில் கைரேகை பயன்படுத்தவா?</span></p>
                <button className="btn primary" disabled={busy} onClick={linkFinger}>👆 Use fingerprint · கைரேகை</button>
                <button className="btn ghost" onClick={() => setOffer('')}>Not now</button>
              </div>)}
            {linked && <p className="ok-text">✓ Fingerprint linked to this phone · கைரேகை இணைந்தது</p>}
            {err && <p className="bad-text">{err}</p>}
          </div>
        )}
        {info && !done && (info.staff.length === 0
          ? <p>No staff PINs yet. Ask the owner. · உரிமையாளரிடம் PIN கேளுங்கள்.</p>
          : (<>
            <label>Who are you? · நீங்கள் யார்?
              <select value={who} onChange={(e) => { setWho(e.target.value); setErr(''); setUsePin(false); }}>
                <option value="">—</option>
                {info.staff.map((s) => <option key={s.id} value={s.id}>{s.name}{s.out_at ? ' ✓✓' : s.in_at ? ' ✓' : ''}</option>)}
              </select></label>
            {me?.in_at && <p className="small muted">IN {time(me.in_at)}{me.out_at ? ` · OUT ${time(me.out_at)}` : ''}</p>}
            {info.loc_on && <p className="small muted">{posMsg}</p>}
            {fingerReady && !usePin && (<>
              <button className="btn primary big" disabled={busy} onClick={byFinger}>👆 {busy ? '…' : next}</button>
              {info.pin_allowed && <button className="btn ghost" onClick={() => setUsePin(true)}>Use PIN instead · PIN பயன்படுத்து</button>}
            </>)}
            {showPin && (<>
              <label>PIN
                <input className="pin" type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  onKeyDown={(e) => { if (e.key === 'Enter' && who && pin.length === 4) void byPin(); }} /></label>
              <button className="btn primary big" disabled={busy || !who || pin.length !== 4} onClick={byPin}>{busy ? '…' : next}</button>
            </>)}
            {err && <p className="bad-text">{err}</p>}
          </>))}
      </div>
    </div>
  );
}
