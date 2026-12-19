import { useEffect, useMemo, useState } from 'react';
import { addLine, type Colour, type Product } from '../shop/cart';
import { img, LOGO, rs } from './api';
import { useStore } from './store';

interface Pick { on: boolean; colour: string; size: string }
const ck = (c: Colour) => c.colour_id ?? '-';

/** "Build your set": choose colour and size for every piece (saree + blouse, kurti + leggings + dupatta …) and add the exact choices to the bag. */
export default function SetBuilder({ set, current, colourId = '-', sizeId = '', addLabel }: {
  set: { title: string; text?: string; product_ids: string[] }; current?: Product; colourId?: string; sizeId?: string; addLabel?: string;
}) {
  const s = useStore();
  const items = useMemo(() => [...(current ? [current] : []), ...set.product_ids.filter((id) => id !== current?.id).map((id) => s.products!.find((p) => p.id === id)).filter(Boolean) as Product[]],
    [current, set.product_ids, s.products]);
  const first = (p: Product, colour?: string) => {
    const c = p.colours.find((x) => ck(x) === colour) ?? p.colours.find((x) => x.sizes.some((z) => z.in_stock)) ?? p.colours[0];
    const z = c?.sizes.filter((x) => x.in_stock);
    return { on: true, colour: c ? ck(c) : '-', size: z?.length === 1 ? z[0].variant_id : '' };
  };
  const [pick, setPick] = useState<Record<string, Pick>>({});
  useEffect(() => { setPick(Object.fromEntries(items.map((p) => [p.id, current && p.id === current.id ? { on: true, colour: colourId, size: sizeId } : first(p)]))); }, [items.map((p) => p.id).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  // keep the main piece in step with the colour/size chosen above
  useEffect(() => { if (current) setPick((pk) => ({ ...pk, [current.id]: { on: pk[current.id]?.on ?? true, colour: colourId, size: sizeId } })); }, [colourId, sizeId, current?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [warn, setWarn] = useState(false);
  if (items.length < (current ? 2 : 1)) return null;

  const rows = items.map((p) => {
    const k = pick[p.id] ?? first(p);
    const colour = p.colours.find((x) => ck(x) === k.colour) ?? p.colours[0];
    const size = colour?.sizes.find((z) => z.variant_id === k.size);
    const price = size?.price ?? Math.min(...(colour?.sizes ?? []).map((z) => z.price));
    const mrp = size?.mrp ?? colour?.sizes.find((z) => z.price === price)?.mrp ?? p.mrp;
    return { p, k, colour, size, price, mrp, photo: colour?.photos[0] ?? p.photos[0] ?? null, oos: !colour?.sizes.some((z) => z.in_stock) };
  });
  const chosen = rows.filter((r) => r.k.on && !r.oos);
  const total = chosen.reduce((a, r) => a + r.price, 0);
  const totalMrp = chosen.reduce((a, r) => a + Math.max(r.mrp, r.price), 0);
  const set1 = (id: string, v: Partial<Pick>) => setPick((pk) => ({ ...pk, [id]: { ...(pk[id] ?? { on: true, colour: '-', size: '' }), ...v } }));

  function addAll() {
    const missing = chosen.filter((r) => !r.size && r.colour?.sizes.length);
    if (missing.length || !chosen.length) { setWarn(true); return; }
    s.setCart((cart) => chosen.reduce((c, r) => addLine(c, { variant_id: r.size!.variant_id, product_id: r.p.id, colour_id: r.colour!.colour_id, name: r.p.name,
      colour: r.colour!.name, size: r.size!.size, price: r.size!.price, mrp: r.size!.mrp, photo: r.photo, qty: 1 }), cart));
    s.toast(`✓ ${s.t('setAdded', { n: chosen.length })}`);
  }

  return (
    <section className="b-sec b-set" aria-label={set.title}>
      <div className="b-sec-head"><h2 className="b-h2">{set.title || s.t('buildSet')}</h2></div>
      {set.text && <p className="b-muted">{set.text}</p>}
      <div className="b-set-rows">
        {rows.map((r) => (
          <div key={r.p.id} className={`b-set-row ${r.k.on && !r.oos ? '' : 'off'}`}>
            <label className="b-set-check"><input type="checkbox" checked={r.k.on && !r.oos} disabled={r.oos} onChange={(e) => set1(r.p.id, { on: e.target.checked })} /></label>
            <a className="b-set-img" href={`#/p/${r.p.id}/${r.k.colour}`}><img key={r.photo ?? ''} src={r.photo ? img(r.photo) : LOGO} alt="" loading="lazy" /></a>
            <div className="b-set-info">
              <b>{r.p.name}</b>{r.p.id === current?.id && <small className="b-muted"> · {s.t('thisItem')}</small>}
              {r.p.colours.length > 1 && <div className="b-set-dots">{r.p.colours.map((c) => (
                <button key={ck(c)} className={ck(c) === r.k.colour ? 'on' : ''} title={c.name} aria-label={c.name} disabled={r.p.id === current?.id}
                  onClick={() => set1(r.p.id, { colour: ck(c), size: '' })}>{c.photos[0] ? <img src={img(c.photos[0])} alt="" /> : <i style={{ background: c.hex ?? '#ddd' }} />}</button>))}</div>}
              {r.colour && r.colour.sizes.some((z) => z.size) && r.p.id !== current?.id && <div className="b-set-sizes">{r.colour.sizes.map((z) => (
                <button key={z.variant_id} disabled={!z.in_stock} className={z.variant_id === r.k.size ? 'on' : ''} onClick={() => set1(r.p.id, { size: z.variant_id, on: true })}>{z.size || '—'}</button>))}</div>}
              {r.p.id === current?.id && <small className="b-muted">{r.size ? `${s.t('size')} ${r.size.size}` : s.t('chooseSizeAbove')}</small>}
              {r.oos && <small className="b-bad">{s.t('outOfStock')}</small>}
              {warn && r.k.on && !r.size && !r.oos && <small className="b-bad">{s.t('chooseSize')}</small>}
            </div>
            <span className="b-set-price">{rs(r.price)}{r.mrp > r.price && <s>{rs(r.mrp)}</s>}</span>
          </div>))}
      </div>
      <div className="b-set-foot">
        <span>{s.t('setTotal', { n: chosen.length })}: <b>{rs(total)}</b>{totalMrp > total && <s>{rs(totalMrp)}</s>}</span>
        <button className="b-btn gold" disabled={!chosen.length} onClick={addAll}>👜 {addLabel ?? s.t('addSet')}</button>
      </div>
    </section>
  );
}
