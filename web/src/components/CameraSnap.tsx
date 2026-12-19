import { useEffect, useRef, useState } from 'react';
import { useSession } from '../lib/session';

/** Live camera: take several photos one after another, then Done. Falls back to the phone's camera app. */
export default function CameraSnap({ onDone, onClose }: { onDone: (files: File[]) => void; onClose: () => void }) {
  const { t } = useSession();
  const video = useRef<HTMLVideoElement>(null);
  const fallback = useRef<HTMLInputElement>(null);
  const [shots, setShots] = useState<File[]>([]);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [err, setErr] = useState('');
  const [torch, setTorch] = useState(false);
  const stream = useRef<MediaStream | null>(null);

  useEffect(() => {
    let off = false;
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false })
      .then((s) => { if (off) { s.getTracks().forEach((x) => x.stop()); return; } stream.current = s; if (video.current) { video.current.srcObject = s; void video.current.play(); } })
      .catch(() => setErr(t('cameraBlocked')));
    if (!navigator.mediaDevices?.getUserMedia) setErr(t('cameraBlocked'));
    return () => { off = true; stream.current?.getTracks().forEach((x) => x.stop()); thumbs.forEach((u) => URL.revokeObjectURL(u)); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function snap() {
    const v = video.current; if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d')!.drawImage(v, 0, 0);
    c.toBlob((b) => {
      if (!b) return;
      const f = new File([b], `stock-${Date.now()}.jpg`, { type: 'image/jpeg' });
      setShots((s) => [...s, f]); setThumbs((s) => [...s, URL.createObjectURL(b)]);
    }, 'image/jpeg', 0.9);
  }
  async function flash() {
    const tr = stream.current?.getVideoTracks()[0];
    try { await tr?.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] }); setTorch(!torch); } catch { /* no torch */ }
  }

  return (
    <div className="cam-modal" role="dialog">
      <div className="cam-box">
        {err ? <p className="small">{err}</p> : <video ref={video} playsInline muted className="cam-video" />}
        <div className="row gap wrap cam-bar">
          {!err && <button className="btn primary cam-shoot" onClick={snap}>📸 {t('takePhoto')}</button>}
          {!err && <button className="btn ghost mini" onClick={flash}>{torch ? '🔦 ✓' : '🔦'}</button>}
          <button className="btn ghost" onClick={() => fallback.current?.click()}>🖼 {t('phoneCamera')}</button>
          <input ref={fallback} type="file" accept="image/*" capture="environment" hidden onChange={(e) => {
            const f = e.target.files?.[0]; if (f) { setShots((s) => [...s, f]); setThumbs((s) => [...s, URL.createObjectURL(f)]); } e.target.value = '';
          }} />
          <span className="grow" />
          <button className="btn" onClick={onClose}>{t('cancel')}</button>
          <button className="btn primary" disabled={!shots.length} onClick={() => onDone(shots)}>✓ {t('readPhotos')} ({shots.length})</button>
        </div>
        {thumbs.length > 0 && <div className="cam-thumbs">{thumbs.map((u, i) => (
          <span key={u}><img src={u} alt="" /><button className="btn ghost mini" onClick={() => { setShots((s) => s.filter((_, j) => j !== i)); setThumbs((s) => s.filter((_, j) => j !== i)); }}>✕</button></span>))}</div>}
        <p className="small muted">{t('cameraTip')}</p>
      </div>
    </div>
  );
}
