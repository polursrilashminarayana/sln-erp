import { useEffect, useState } from 'react';
import { addLine, type Colour, type Product } from '../shop/cart';
import { img, LOGO, rs, type Spot } from './api';
import { useStore } from './store';
import { Sheet } from './ui';
import SetBuilder from './SetBuilder';

/** Lookbook page: a styled photo with tap-points on each piece; tap to see it, pick colour & size, add to bag — or add the whole look. */
export default function LookPage({ index }: { index: number }) {
  const s = useStore();
  const look = s.siteX.lookbook[index];
  const [open, setOpen] = useState<Spot | null>(null);
  useEffect(() => { window.scrollTo({ top: 0 }); }, [index]);
  if (!look) return <p className="b-center">{s.t('notFound')}</p>;
  const spots = (look.spots ?? []).filter((sp) => s.products!.some((p) => p.id === sp.product_id));
  const ids = [...new Set([...spots.map((sp) => sp.product_id), ...look.product_ids])];
  const prev = (index - 1 + s.siteX.lookbook.length) % s.siteX.lookbook.length, next = (index + 1) % s.siteX.lookbook.length;

  return (
    <div className="b-lookpage">
      <div className="b-look-hero">
        <div className="b-look-frame">
          <img src={img(look.path)} alt={look.title} />
          {spots.map((sp, i) => {
            const p = s.products!.find((x) => x.id === sp.product_id)!;
            return (
              <button key={i} className={`b-spot ${open === sp ? 'on' : ''}`} style={{ left: `${sp.x}%`, top: `${sp.y}%` }} aria-label={p.name}
                onClick={() => setOpen(open === sp ? null : sp)}><span /><em>{p.name}</em></button>
            );
          })}
        </div>
        <div className="b-look-copy">
          <small>{s.t('lookbook')} · {index + 1} / {s.siteX.lookbook.length}</small>
          <h1>{look.title}</h1>
          {look.text && <p>{look.text}</p>}
          {spots.length > 0 && <p className="b-look-tip">◉ {s.t('tapPoints')}</p>}
          {s.siteX.lookbook.length > 1 && <div className="b-look-nav"><a href={`#/look/${prev}`}>‹ {s.t('prevLook')}</a><a href={`#/look/${next}`}>{s.t('nextLook')} ›</a></div>}
        </div>
      </div>
      {ids.length > 0 && <div className="b-page"><SetBuilder set={{ title: s.t('shopLook'), product_ids: ids }} addLabel={s.t('addLook')} /></div>}
      {open && <SpotSheet spot={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function SpotSheet({ spot, onClose }: { spot: Spot; onClose: () => void }) {
  const s = useStore();
  const p = s.products!.find((x) => x.id === spot.product_id) as Product;
  const [colour, setColour] = useState<Colour>(() => p.colours.find((c) => c.colour_id === spot.colour_id) ?? p.colours.find((c) => c.sizes.some((z) => z.in_stock)) ?? p.colours[0]);
  const [size, setSize] = useState('');
  const [warn, setWarn] = useState(false);
  const sz = colour.sizes.find((z) => z.variant_id === size);
  const price = sz?.price ?? Math.min(...colour.sizes.map((z) => z.price));
  const photo = colour.photos[0] ?? p.photos[0] ?? null;
  function add() {
    const only = colour.sizes.filter((z) => z.in_stock);
    const z = sz ?? (only.length === 1 ? only[0] : undefined);
    if (!z) { setWarn(true); return; }
    s.setCart((c) => addLine(c, { variant_id: z.variant_id, product_id: p.id, colour_id: colour.colour_id, name: p.name, colour: colour.name, size: z.size, price: z.price, mrp: z.mrp, photo, qty: 1 }));
    s.toast(`✓ ${s.t('added')}`); onClose();
  }
  return (
    <Sheet open onClose={onClose} title={p.name}>
      <div className="b-spot-card">
        <img src={photo ? img(photo) : LOGO} alt="" />
        <div>
          {p.brand && <span className="b-brand">{p.brand}</span>}
          <p className="b-price"><b>{rs(price)}</b></p>
          {p.colours.length > 1 && <div className="b-set-dots">{p.colours.map((c) => (
            <button key={c.colour_id ?? '-'} className={c === colour ? 'on' : ''} title={c.name} onClick={() => { setColour(c); setSize(''); }}>
              {c.photos[0] ? <img src={img(c.photos[0])} alt="" /> : <i style={{ background: c.hex ?? '#ddd' }} />}</button>))}</div>}
          {colour.sizes.some((z) => z.size) && <div className="b-set-sizes">{colour.sizes.map((z) => (
            <button key={z.variant_id} disabled={!z.in_stock} className={z.variant_id === size ? 'on' : ''} onClick={() => { setSize(z.variant_id); setWarn(false); }}>{z.size}</button>))}</div>}
          {warn && <p className="b-bad small">{s.t('chooseSize')}</p>}
        </div>
      </div>
      <div className="b-spot-btns">
        <button className="b-btn" onClick={add}>👜 {s.t('addToCart')}</button>
        <a className="b-btn ghost" href={`#/p/${p.id}/${colour.colour_id ?? '-'}`}>{s.t('viewDetails')}</a>
      </div>
    </Sheet>
  );
}
