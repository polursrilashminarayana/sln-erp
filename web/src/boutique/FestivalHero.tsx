import { useEffect, useRef } from 'react';
import { img, type Hero } from './api';
import { useStore } from './store';

const THEME: Record<Hero['theme'], { kicker: string; glyph: string }> = {
  deepavali: { kicker: 'Deepavali collection', glyph: '🪔' },
  pongal: { kicker: 'Pongal collection', glyph: '🌾' },
  wedding: { kicker: 'Wedding silks', glyph: '✦' },
  plain: { kicker: 'New collection', glyph: '✦' },
};

/**
 * Scroll-driven festival hero for the home page only: as you scroll, the saree "unfolds" from the top and the scene settles.
 * One CSS variable (--p, 0→1) drives everything, so it stays smooth on phones; product lists and the bag stay normal and fast.
 */
export default function FestivalHero({ hero }: { hero: Hero }) {
  const s = useStore();
  const box = useRef<HTMLElement>(null);
  const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    const el = box.current; if (!el) return;
    if (reduce) { el.style.setProperty('--p', '1'); return; }
    let raf = 0;
    const tick = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const run = Math.max(1, r.height - innerHeight);
      const p = Math.min(1, Math.max(0, -r.top / run));
      el.style.setProperty('--p', p.toFixed(3));
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(tick); };
    tick(); addEventListener('scroll', on, { passive: true }); addEventListener('resize', on);
    return () => { removeEventListener('scroll', on); removeEventListener('resize', on); if (raf) cancelAnimationFrame(raf); };
  }, [reduce]);

  const th = THEME[hero.theme] ?? THEME.plain;
  const fallback = s.cards.find((c) => c.product.featured && c.photo)?.photo ?? s.cards.find((c) => c.photo)?.photo ?? null;
  const fg = hero.fg ?? fallback;
  const link = hero.link || '#/all';

  return (
    <section ref={box} className={`b-fest t-${hero.theme} ${reduce ? 'still' : ''}`} aria-label={hero.title}>
      <div className="b-fest-stick">
        <div className="b-fest-bg">{hero.bg && <img src={img(hero.bg)} alt="" />}</div>
        <div className="b-fest-orn" aria-hidden="true">
          {hero.theme === 'deepavali' && Array.from({ length: 14 }, (_, i) => <i key={i} style={{ '--i': i } as React.CSSProperties} />)}
          {hero.theme === 'wedding' && <b className="ring" />}
          {hero.theme === 'pongal' && <b className="kolam" />}
        </div>
        <div className="b-fest-copy">
          <small>{hero.kicker || th.kicker}</small>
          <h1>{hero.title}</h1>
          {hero.subtitle && <p>{hero.subtitle}</p>}
          <a className="b-btn gold" href={link}>{hero.cta || s.t('shopNow')} →</a>
        </div>
        {fg && <div className="b-fest-drape"><img src={img(fg)} alt="" /><span className="sheen" /></div>}
        <span className="b-fest-scroll" aria-hidden="true">{th.glyph} {s.t('scrollExplore')}</span>
      </div>
    </section>
  );
}
