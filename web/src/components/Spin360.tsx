import { useEffect, useRef, useState } from 'react';
import { frameAt } from '../lib/spinFrames';
import './spin.css';

/**
 * 360° viewer for photo frames (drag/swipe to turn) with deep zoom for fabric, zari and border detail.
 * With one frame it is a plain zoom/pan viewer. Pinch, mouse wheel or double-tap zooms; when zoomed, dragging pans.
 */
export default function Spin360({ frames, alt, labels, autoTurn = true, className = '' }: {
  frames: string[]; alt: string; autoTurn?: boolean; className?: string;
  labels?: { drag?: string; zoomIn?: string; zoomOut?: string; reset?: string; turn?: string };
}) {
  const box = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const [loaded, setLoaded] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [touched, setTouched] = useState(false);
  const [playing, setPlaying] = useState(false);
  const drag = useRef<{ x: number; y: number; i: number; px: number; py: number } | null>(null);
  const pinch = useRef<{ d: number; z: number } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const lastTap = useRef(0);
  const spin = frames.length > 1;
  const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // preload every frame so turning is smooth
  useEffect(() => {
    setI(0); setLoaded(0); setZoom(1); setPan({ x: 0, y: 0 }); setTouched(false);
    let alive = true;
    frames.forEach((src) => { const im = new Image(); im.onload = im.onerror = () => alive && setLoaded((n) => n + 1); im.src = src; });
    return () => { alive = false; };
  }, [frames.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  // one slow turn to show it can rotate, then stop (or keep turning while "playing")
  const ready = loaded >= frames.length;
  useEffect(() => {
    if (!spin || !ready || reduce || (!playing && (touched || !autoTurn))) return;
    let n = 0; const id = setInterval(() => {
      setI((x) => (x + 1) % frames.length); n++;
      if (!playing && n >= frames.length) clearInterval(id);
    }, 90);
    return () => clearInterval(id);
  }, [spin, ready, touched, playing, autoTurn, frames.length, reduce]);

  const clampPan = (p: { x: number; y: number }, z: number) => {
    const el = box.current; if (!el) return p;
    const mx = ((z - 1) * el.clientWidth) / 2, my = ((z - 1) * el.clientHeight) / 2;
    return { x: Math.max(-mx, Math.min(mx, p.x)), y: Math.max(-my, Math.min(my, p.y)) };
  };
  const setZ = (z: number, at?: { x: number; y: number }) => {
    const nz = Math.max(1, Math.min(4, z));
    if (nz === 1) { setZoom(1); setPan({ x: 0, y: 0 }); return; }
    // keep the point under the finger/cursor in place
    const el = box.current;
    if (at && el) {
      const r = el.getBoundingClientRect();
      const cx = at.x - r.left - r.width / 2, cy = at.y - r.top - r.height / 2;
      setPan((p) => clampPan({ x: cx - ((cx - p.x) * nz) / zoom, y: cy - ((cy - p.y) * nz) / zoom }, nz));
    } else setPan((p) => clampPan(p, nz));
    setZoom(nz);
  };

  function down(e: React.PointerEvent) {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setTouched(true); setPlaying(false);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), z: zoom }; drag.current = null; return;
    }
    const now = Date.now();
    if (now - lastTap.current < 300) { setZ(zoom > 1 ? 1 : 2.5, { x: e.clientX, y: e.clientY }); lastTap.current = 0; return; }
    lastTap.current = now;
    drag.current = { x: e.clientX, y: e.clientY, i, px: pan.x, py: pan.y };
  }
  function move(e: React.PointerEvent) {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      setZ((pinch.current.z * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.current.d, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }); return;
    }
    const d = drag.current; if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (zoom > 1) setPan(clampPan({ x: d.px + dx, y: d.py + dy }, zoom));
    else if (spin) setI(frameAt(d.i, dx, (box.current?.clientWidth ?? 400) * 0.9, frames.length));
  }
  function up(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (!pointers.current.size) drag.current = null;
  }
  function wheel(e: React.WheelEvent) {
    if (!e.ctrlKey && zoom === 1 && Math.abs(e.deltaY) < 30 && !spin) return;
    e.preventDefault();
    setZ(zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2), { x: e.clientX, y: e.clientY });
  }
  function key(e: React.KeyboardEvent) {
    if (e.key === 'ArrowLeft' && spin) { setTouched(true); setI((x) => (x - 1 + frames.length) % frames.length); }
    if (e.key === 'ArrowRight' && spin) { setTouched(true); setI((x) => (x + 1) % frames.length); }
    if (e.key === '+' || e.key === '=') setZ(zoom * 1.4);
    if (e.key === '-') setZ(zoom / 1.4);
  }

  return (
    <div className={`s360 ${zoom > 1 ? 'zoomed' : ''} ${className}`} ref={box} tabIndex={0} role="img" aria-label={alt}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onWheel={wheel} onKeyDown={key}>
      <div className="s360-stage" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}>
        {frames.map((src, j) => <img key={src} src={src} alt={j === 0 ? alt : ''} draggable={false} className={j === i ? 'on' : ''} loading={j === 0 ? 'eager' : 'lazy'} />)}
      </div>
      {spin && !ready && <div className="s360-load"><i style={{ width: `${(100 * loaded) / frames.length}%` }} /></div>}
      {spin && <span className="s360-badge">360°</span>}
      {spin && !touched && ready && <span className="s360-hint">⟷ {labels?.drag ?? 'Drag to turn'}</span>}
      <div className="s360-tools" onPointerDown={(e) => e.stopPropagation()}>
        {spin && <button type="button" aria-label={labels?.turn ?? 'Turn'} className={playing ? 'on' : ''} onClick={() => { setTouched(true); setPlaying(!playing); }}>⟳</button>}
        <button type="button" aria-label={labels?.zoomIn ?? 'Zoom in'} onClick={() => setZ(zoom * 1.6)}>＋</button>
        <button type="button" aria-label={labels?.zoomOut ?? 'Zoom out'} disabled={zoom <= 1} onClick={() => setZ(zoom / 1.6)}>－</button>
        {zoom > 1 && <button type="button" aria-label={labels?.reset ?? 'Reset'} onClick={() => setZ(1)}>⤢</button>}
      </div>
      {spin && <div className="s360-scrub" onPointerDown={(e) => e.stopPropagation()}>
        <input type="range" min={0} max={frames.length - 1} value={i} aria-label={labels?.turn ?? 'Turn'} onChange={(e) => { setTouched(true); setPlaying(false); setI(Number(e.target.value)); }} />
      </div>}
    </div>
  );
}
