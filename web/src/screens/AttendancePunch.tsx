import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

// Public page a staff member opens by scanning the QR on the counter screen: #/qa/<token>. No login.
interface S { id: string; name: string; in_at: string | null; out_at: string | null }
const time = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '';

export default function AttendancePunch({ token }: { token: string }) {
  const [list, setList] = useState<S[] | null | undefined>(undefined);
  const [err, setErr] = useState('');
  const [who, setWho] = useState(() => { try { return localStorage.getItem('sln.attStaff') ?? ''; } catch { return ''; } });
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ name: string; action: string; at: string; late: boolean; in_at?: string } | null>(null);

  useEffect(() => {
    supabase.rpc('att_staff_list', { p_token: token }).then(({ data, error }) => {
      if (error) { setErr(error.message); setList(null); return; }
      const l = (data as S[]) ?? [];
      setList(l);
      setWho((w) => (l.some((x) => x.id === w) ? w : ''));
    });
  }, [token]);

  async function punch() {
    setBusy(true); setErr('');
    const { data, error } = await supabase.rpc('att_punch', { p_token: token, p_staff: who, p_pin: pin });
    setBusy(false); setPin('');
    if (error) return setErr(error.message);
    const d = data as { error?: string; name: string; action: string; at: string; late: boolean; in_at?: string };
    if (d.error) return setErr(d.error === 'Wrong PIN' ? 'Wrong PIN · தவறான PIN' : d.error);
    try { localStorage.setItem('sln.attStaff', who); } catch { /* private mode */ }
    setDone(d);
  }

  const me = list?.find((x) => x.id === who);
  const next = !me?.in_at ? 'IN · வருகை' : 'OUT · வெளியேறு';

  return (
    <div className="center fb-page">
      <div className="card narrow att-punch">
        <img src={`${import.meta.env.BASE_URL}logo.png`} alt="" className="fb-logo" />
        <h2>Sri Lashmi Narayana</h2>
        <p className="muted">Staff attendance · ஊழியர் வருகை</p>
        {list === undefined && <p className="muted">…</p>}
        {list === null && <p className="bad-text">{err || 'This QR has expired.'}<br /><span className="ta">கவுண்டர் திரையில் உள்ள QR-ஐ மீண்டும் ஸ்கேன் செய்யவும்.</span></p>}
        {done && (
          <div className="att-done">
            <div className="att-big">✓</div>
            <h3>{done.name}</h3>
            {done.action === 'in' && <p><b>IN</b> · வருகை {time(done.at)}{done.late && <span className="pill warn">Late · தாமதம்</span>}</p>}
            {done.action === 'out' && <p><b>OUT</b> · வெளியேறினார் {time(done.at)}<br /><span className="small muted">IN {time(done.in_at)}</span></p>}
            {done.action === 'already_in' && <p>Already IN at {time(done.at)} · ஏற்கனவே வருகை பதிவானது.<br /><span className="small muted">Scan again when you leave · செல்லும்போது மீண்டும் ஸ்கேன் செய்யவும்</span></p>}
          </div>
        )}
        {list && !done && (list.length === 0
          ? <p>No staff PINs yet. Ask the owner. · உரிமையாளரிடம் PIN கேளுங்கள்.</p>
          : (<>
            <label>Who are you? · நீங்கள் யார்?
              <select value={who} onChange={(e) => { setWho(e.target.value); setErr(''); }}>
                <option value="">—</option>
                {list.map((s) => <option key={s.id} value={s.id}>{s.name}{s.out_at ? ' ✓✓' : s.in_at ? ' ✓' : ''}</option>)}
              </select></label>
            {me?.in_at && <p className="small muted">IN {time(me.in_at)}{me.out_at ? ` · OUT ${time(me.out_at)}` : ''}</p>}
            <label>PIN
              <input className="pin" type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                onKeyDown={(e) => { if (e.key === 'Enter' && who && pin.length === 4) void punch(); }} /></label>
            <button className="btn primary big" disabled={busy || !who || pin.length !== 4} onClick={punch}>{busy ? '…' : next}</button>
            {err && <p className="bad-text">{err}</p>}
          </>))}
      </div>
    </div>
  );
}
