import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';

interface Staff { id: string; name: string }
interface Row { staff_id: string; status: string; late: boolean; in_at: string | null; out_at: string | null }
interface Cfg { on: boolean; open_time: string; grace_min: number; secret?: string }

const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const hm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '');
export const punchUrl = (token: string) => `${location.origin}${import.meta.env.BASE_URL}#/qa/${token}`;

/** The counter screen: a QR that changes every 30 seconds, and who is in today. */
export default function AttendanceQr({ staff }: { staff: Staff[] }) {
  const { t, isOwner } = useSession();
  const [qr, setQr] = useState('');
  const [err, setErr] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [left, setLeft] = useState(30);
  const box = useRef<HTMLDivElement>(null);

  async function refresh() {
    const { data, error } = await supabase.rpc('att_qr_token');
    if (error) { setErr(error.message); setQr(''); return; }
    setErr('');
    setQr(await QRCode.toDataURL(punchUrl(data as string), { margin: 1, width: 420, errorCorrectionLevel: 'M' }));
    const r = await supabase.from('attendance').select('staff_id,status,late,in_at,out_at').eq('day', today());
    setRows((r.data as Row[]) ?? []);
  }
  useEffect(() => {
    void refresh();
    const tick = setInterval(() => {
      const s = 30 - (Math.floor(Date.now() / 1000) % 30);
      setLeft(s);
      if (s === 30 && document.visibilityState === 'visible') void refresh();
    }, 1000);
    return () => clearInterval(tick);
  }, []);

  const by = new Map(rows.map((r) => [r.staff_id, r]));
  return (
    <>
      <div className="card att-qr" ref={box}>
        <div className="att-qr-code">
          {qr ? <img src={qr} alt="QR" /> : <p className="bad-text">{err || t('loading')}</p>}
          <div className="small muted">{t('qrChangesIn')} {left}s</div>
        </div>
        <div className="att-qr-side">
          <h2>{t('scanForAttendance')}</h2>
          <ol className="small">
            <li>{t('qrStep1')}</li><li>{t('qrStep2')}</li><li>{t('qrStep3')}</li>
          </ol>
          <table className="list small">
            <tbody>{staff.map((s) => { const r = by.get(s.id);
              return <tr key={s.id}><td><b>{s.name}</b></td>
                <td>{r?.in_at ? <>IN {hm(r.in_at)}{r.late && <span className="pill warn">{t('late')}</span>}</> : <span className="muted">—</span>}</td>
                <td>{r?.out_at ? `OUT ${hm(r.out_at)}` : ''}</td></tr>; })}</tbody>
          </table>
          <button className="btn ghost" onClick={() => void box.current?.requestFullscreen?.()}>⛶ {t('fullScreen')}</button>
        </div>
      </div>
      {isOwner && <QrSetup staff={staff} />}
    </>
  );
}

function QrSetup({ staff }: { staff: Staff[] }) {
  const { t } = useSession();
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [has, setHas] = useState<string[]>([]);
  const [pins, setPins] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  async function load() {
    const [c, p] = await Promise.all([supabase.from('setting').select('value').eq('key', 'attendance_qr').maybeSingle(), supabase.rpc('staff_pin_status')]);
    setCfg((c.data?.value as Cfg) ?? null); setHas((p.data as string[]) ?? []);
  }
  useEffect(() => { void load(); }, []);
  if (!cfg) return null;

  async function saveCfg() {
    const { error } = await supabase.from('setting').update({ value: cfg }).eq('key', 'attendance_qr');
    setMsg(error ? error.message : t('saved'));
  }
  async function setPin(id: string, pin: string) {
    const { error } = await supabase.rpc('set_staff_pin', { p_staff: id, p_pin: pin });
    if (error) return setMsg(error.message);
    setPins({ ...pins, [id]: '' }); setMsg(t('saved')); void load();
  }
  return (
    <div className="card">
      <h3>{t('qrSetup')}</h3>
      <div className="row gap wrap">
        <label className="inline"><input type="checkbox" checked={cfg.on} onChange={(e) => setCfg({ ...cfg, on: e.target.checked })} style={{ width: 'auto' }} /> {t('qrOn')}</label>
        <label className="inline">{t('openingTime')} <input type="time" value={cfg.open_time} onChange={(e) => setCfg({ ...cfg, open_time: e.target.value })} style={{ width: 'auto' }} /></label>
        <label className="inline">{t('graceMin')} <input className="tiny" inputMode="numeric" value={cfg.grace_min} onChange={(e) => setCfg({ ...cfg, grace_min: Math.max(0, parseInt(e.target.value, 10) || 0) })} /></label>
        <button className="btn primary" onClick={saveCfg}>{t('save')}</button>
      </div>
      <p className="small muted">{t('lateRule').replace('{t}', cfg.open_time).replace('{m}', String(cfg.grace_min))}</p>
      <table className="list">
        <thead><tr><th>{t('name')}</th><th>PIN</th><th /></tr></thead>
        <tbody>{staff.map((s) => (
          <tr key={s.id}>
            <td><b>{s.name}</b> {has.includes(s.id) ? <span className="pill">✓ {t('pinSet')}</span> : <span className="pill warn">{t('noPin')}</span>}</td>
            <td><input className="tiny" type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} placeholder="••••" value={pins[s.id] ?? ''}
              onChange={(e) => setPins({ ...pins, [s.id]: e.target.value.replace(/\D/g, '').slice(0, 4) })} /></td>
            <td className="row gap">
              <button className="btn mini" disabled={(pins[s.id] ?? '').length !== 4} onClick={() => setPin(s.id, pins[s.id])}>{has.includes(s.id) ? t('changePin') : t('setPin')}</button>
              {has.includes(s.id) && <button className="btn ghost mini" onClick={() => setPin(s.id, '')}>{t('removePin')}</button>}
            </td>
          </tr>))}</tbody>
      </table>
      <p className="small muted">{t('pinHelp')}</p>
      <span className="msg">{msg}</span>
    </div>
  );
}
