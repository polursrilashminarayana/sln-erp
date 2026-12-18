import { useEffect, useRef, useState } from 'react';

// One-series bar chart in the shop maroon. Rounded tops, 2px gaps, light grid, hover/tap shows the value.
export interface Bar { label: string; value: number; hint?: string }

export default function BarChart({ bars, format, height = 180, highlightLast = false, ariaLabel }: {
  bars: Bar[]; format: (v: number) => string; height?: number; highlightLast?: boolean; ariaLabel: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.floor(e.contentRect.width))));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  if (bars.length === 0) return <p className="muted small">—</p>;
  const max = Math.max(...bars.map((b) => b.value), 0);
  const min = Math.min(...bars.map((b) => b.value), 0);
  const span = max - min || 1;
  const W = width, H = height, top = 8, bottom = 22, left = 0;
  const plotH = H - top - bottom;
  const y = (v: number) => top + ((max - v) / span) * plotH;
  const step = W / bars.length;
  const bw = Math.max(2, Math.min(36, step - 2));
  const ticks = [max, max / 2, 0].filter((v, i, a) => a.indexOf(v) === i);
  const labelEvery = Math.max(1, Math.ceil(bars.length / Math.max(1, Math.floor(W / 56))));
  const h = hover != null ? bars[hover] : null;

  return (
    <div className="bar-chart" ref={box}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} onMouseLeave={() => setHover(null)}>
        {ticks.map((v) => <line key={v} x1={0} x2={W} y1={y(v)} y2={y(v)} className="grid" />)}
        {bars.map((b, i) => {
          const x = left + i * step + (step - bw) / 2;
          const y0 = y(0), y1 = y(b.value);
          const top_ = Math.min(y0, y1), hh = Math.max(Math.abs(y0 - y1), b.value === 0 ? 0 : 1.5);
          const r = Math.min(4, bw / 2, hh);
          const neg = b.value < 0;
          const path = neg
            ? `M${x},${top_} h${bw} v${hh - r} q0,${r} -${r},${r} h-${bw - 2 * r} q-${r},0 -${r},-${r} z`
            : `M${x},${top_ + hh} v-${hh - r} q0,-${r} ${r},-${r} h${bw - 2 * r} q${r},0 ${r},${r} v${hh - r} z`;
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onClick={() => setHover(i)}>
              <rect x={left + i * step} y={0} width={step} height={H} fill="transparent" />
              <path d={path} className={`bar ${neg ? 'neg' : ''} ${highlightLast && i === bars.length - 1 ? 'last' : ''} ${hover === i ? 'on' : ''}`} />
              {i % labelEvery === 0 && <text x={left + i * step + step / 2} y={H - 6} className="xl">{b.label}</text>}
            </g>
          );
        })}
      </svg>
      <div className="bar-tip" aria-live="polite">{h ? <><b>{h.hint ?? h.label}</b> {format(h.value)}</> : <span className="muted">{format(max)} max</span>}</div>
    </div>
  );
}
