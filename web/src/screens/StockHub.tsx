import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fetchAll } from '../lib/fetchAll';
import { useSession } from '../lib/session';
import { rs } from '../lib/gst';
import { inDate } from '../lib/format';
import { buildCards, daysLeft, type Cell, type HubRow, type ProductCard } from '../lib/stockHub';

type Show = 'all' | 'reorder' | 'out' | 'idle';
type Sort = 'name' | 'sold' | 'low' | 'value';
const PAGE = 40;

export default function StockHub() {
  const { t, isOwner } = useSession();
  const [raw, setRaw] = useState<HubRow[]>([]);
  const [sold, setSold] = useState<Map<string, number>>(new Map());
  const [maxOf, setMaxOf] = useState<Map<string, number>>(new Map());
  const [setOrders, setSetOrders] = useState<Map<string, string[]>>(new Map());
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  const [bal, setBal] = useState<Map<string, number>>(new Map());
  const [branch, setBranch] = useState('');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [show, setShow] = useState<Show>('all');
  const [sort, setSort] = useState<Sort>('name');
  const [limit, setLimit] = useState(PAGE);
  const [sel, setSel] = useState<Cell | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  async function load() {
    setLoading(true);
    const since = new Date(Date.now() - 30 * 864e5).toISOString();
    const view = isOwner ? 'stock_value' : 'catalogue';
    const [items, sales, mx, prods, sets, br, sb] = await Promise.all([
      fetchAll<HubRow>((a, b) => supabase.from(view).select('*').eq('is_active', true).order('variant_id').range(a, b)),
      fetchAll<{ variant_id: string; qty: number }>((a, b) => supabase.from('stock_ledger').select('variant_id,qty')
        .in('kind', ['SALE', 'ONLINE_SALE', 'EXCHANGE_OUT', 'EXCHANGE_IN']).gte('at', since).order('id').range(a, b)),
      fetchAll<{ id: string; max_stock: number | null }>((a, b) => supabase.from('product_variant').select('id,max_stock').not('max_stock', 'is', null).order('id').range(a, b)),
      fetchAll<{ id: string; size_set_id: string | null }>((a, b) => supabase.from('product').select('id,size_set_id').order('id').range(a, b)),
      supabase.from('size_set').select('id,sizes'),
      isOwner ? supabase.from('branch').select('id,name').eq('is_active', true).order('created_at') : Promise.resolve({ data: [] as { id: string; name: string }[] }),
      isOwner ? fetchAll<{ variant_id: string; branch_id: string; qty: number }>((a, b) => supabase.from('stock_balance').select('variant_id,branch_id,qty').order('variant_id').order('branch_id').range(a, b))
        : Promise.resolve({ data: [] as { variant_id: string; branch_id: string; qty: number }[] }),
    ]);
    if (items.error) { setErr(items.error.message); setLoading(false); return; }
    setErr('');
    setRaw(items.data ?? []);
    const s = new Map<string, number>();
    for (const x of sales.data ?? []) s.set(x.variant_id, (s.get(x.variant_id) ?? 0) - x.qty);   // sales are minus in the ledger
    setSold(s);
    setMaxOf(new Map((mx.data ?? []).map((x) => [x.id, x.max_stock as number])));
    const setMap = new Map(((sets.data ?? []) as { id: string; sizes: string[] }[]).map((x) => [x.id, x.sizes]));
    setSetOrders(new Map((prods.data ?? []).filter((p) => p.size_set_id && setMap.has(p.size_set_id)).map((p) => [p.id, setMap.get(p.size_set_id!)!])));
    setBranches(br.data ?? []);
    setBal(new Map((sb.data ?? []).map((x) => [`${x.variant_id}|${x.branch_id}`, x.qty])));
    setLoading(false);
  }
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => (branch ? raw.map((r) => ({ ...r, stock_qty: bal.get(`${r.variant_id}|${branch}`) ?? 0 })) : raw), [raw, bal, branch]);
  const allCards = useMemo(() => buildCards(rows, sold, maxOf, setOrders), [rows, sold, maxOf, setOrders]);

  const totals = useMemo(() => {
    let pieces = 0, value = 0, mrpValue = 0, low = 0, out = 0, over = 0, sold30 = 0;
    for (const c of allCards) for (const cell of c.cells.values()) {
      const qn = Math.max(0, cell.row.stock_qty);
      pieces += qn; value += qn * (cell.row.cost_paise ?? 0); mrpValue += qn * cell.row.price_paise; sold30 += cell.sold;
      if (cell.level === 'low') low++; else if (cell.level === 'out') out++; else if (cell.level === 'over') over++;
    }
    return { pieces, value, mrpValue, low, out, over, sold30, items: rows.length };
  }, [allCards, rows.length]);

  const cats = useMemo(() => {
    const m = new Map<string, { pieces: number; value: number; products: number }>();
    for (const c of allCards) { const x = m.get(c.category) ?? { pieces: 0, value: 0, products: 0 }; x.pieces += c.pieces; x.value += c.value; x.products++; m.set(c.category, x); }
    return [...m.entries()].sort((a, b) => b[1].pieces - a[1].pieces);
  }, [allCards]);

  const s = q.trim().toLowerCase();
  const cards = useMemo(() => {
    const list = allCards.filter((c) => {
      if (cat && c.category !== cat) return false;
      if (s && !(c.name.toLowerCase().includes(s) || (c.brand ?? '').toLowerCase().includes(s)
        || [...c.cells.values()].some((x) => x.row.sku.toLowerCase().startsWith(s) || (x.row.colour ?? '').toLowerCase().includes(s)))) return false;
      if (show === 'reorder') return c.low + c.out > 0;
      if (show === 'out') return c.out > 0;
      if (show === 'idle') return c.pieces > 0 && c.sold === 0;
      return true;
    });
    const by: Record<Sort, (a: ProductCard, b: ProductCard) => number> = {
      name: () => 0, sold: (a, b) => b.sold - a.sold, low: (a, b) => (b.low + b.out) - (a.low + a.out) || a.pieces - b.pieces, value: (a, b) => b.value - a.value,
    };
    return sort === 'name' ? list : [...list].sort(by[sort]);
  }, [allCards, cat, s, show, sort]);

  const left = daysLeft(totals.pieces, totals.sold30);
  const chip = (v: Show, label: string, n?: number) => (
    <button className={show === v ? 'tab on' : 'tab'} onClick={() => { setShow(v); setLimit(PAGE); }}>{label}{n != null ? ` (${n})` : ''}</button>
  );

  return (
    <section className="hub">
      <div className="row gap wrap">
        <h1 className="grow">📦 {t('stockHub')}</h1>
        {branches.length > 1 && (
          <select value={branch} onChange={(e) => setBranch(e.target.value)} aria-label={t('branches')}>
            <option value="">{t('hubAllBranches')}</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        )}
        <button className="btn ghost" onClick={() => void load()}>↻</button>
      </div>
      {err && <p className="bad-text">{err}</p>}

      <div className="kpi-row">
        <Tile label={t('piecesInStock')} value={totals.pieces.toLocaleString('en-IN')} sub={`${totals.items} ${t('hubItems')} · ${allCards.length} ${t('products').toLowerCase()}`} big />
        {isOwner && <Tile label={t('hubValueCost')} value={rs(totals.value)} sub={`${t('hubValueSelling')} ${rs(totals.mrpValue)}`} />}
        <Tile label={t('hubSold30')} value={totals.sold30.toLocaleString('en-IN')} sub={left != null ? `${t('hubDaysLeft')}: ${left}` : '—'} />
        <Tile label={t('hubLow')} value={String(totals.low)} tone="warn" onClick={() => { setShow('reorder'); setSort('low'); }} />
        <Tile label={t('hubOut')} value={String(totals.out)} tone="bad" onClick={() => { setShow('out'); setSort('low'); }} />
        {totals.over > 0 && <Tile label={t('hubOver')} value={String(totals.over)} />}
      </div>

      <div className="hub-actions">
        {isOwner && <a className="btn ghost mini" href="#/stock">🔁 {t('hubReorderCount')}</a>}
        {isOwner && <a className="btn ghost mini" href="#/purchases">🧾 {t('purchases')}</a>}
        {isOwner && <a className="btn ghost mini" href="#/orders">📝 {t('purchaseOrders')}</a>}
        <a className="btn ghost mini" href="#/transfers">🚚 {t('transfers')}</a>
        <a className="btn ghost mini" href="#/tags">🏷 {t('priceTags')}</a>
        <a className="btn ghost mini" href="#/products">➕ {t('products')}</a>
      </div>

      {cats.length > 1 && (
        <div className="hub-cats">
          <button className={!cat ? 'cat on' : 'cat'} onClick={() => setCat('')}><b>{t('hubAllCategories')}</b><span>{totals.pieces} {t('hubPcs')}</span></button>
          {cats.map(([name, x]) => (
            <button key={name} className={cat === name ? 'cat on' : 'cat'} onClick={() => { setCat(cat === name ? '' : name); setLimit(PAGE); }}>
              <b>{name}</b><span>{x.pieces} {t('hubPcs')}{isOwner ? ` · ${rs(x.value)}` : ''}</span>
            </button>
          ))}
        </div>
      )}

      <div className="row gap wrap hub-filter">
        <input className="grow" type="search" placeholder={t('hubSearch')} value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} />
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label={t('hubSort')}>
          <option value="name">{t('hubSortName')}</option>
          <option value="sold">{t('hubSortSold')}</option>
          <option value="low">{t('hubSortLow')}</option>
          {isOwner && <option value="value">{t('hubSortValue')}</option>}
        </select>
      </div>
      <div className="tabs">
        {chip('all', t('hubShowAll'))}
        {chip('reorder', t('hubNeedsReorder'), allCards.filter((c) => c.low + c.out > 0).length)}
        {chip('out', t('hubOut'), allCards.filter((c) => c.out > 0).length)}
        {chip('idle', t('hubNotSelling'), allCards.filter((c) => c.pieces > 0 && c.sold === 0).length)}
      </div>

      {loading && <p className="muted">{t('loading')}</p>}
      {!loading && cards.length === 0 && <p className="muted pad">{allCards.length ? t('hubNothing') : t('hubEmpty')}</p>}

      <div className="hub-grid">
        {cards.slice(0, limit).map((c) => <Card key={c.product_id} c={c} q={s} isOwner={isOwner} sel={sel} onSel={setSel} />)}
      </div>
      {cards.length > limit && <p className="center"><button className="btn ghost" onClick={() => setLimit(limit + PAGE)}>{t('hubShowMore')} ({cards.length - limit})</button></p>}

      <p className="small muted"><span className="lv ok">5</span> {t('hubKeyOk')} &nbsp; <span className="lv low">2</span> {t('hubKeyLow')} &nbsp; <span className="lv out">0</span> {t('hubKeyOut')} &nbsp; <span className="lv over">9</span> {t('hubKeyOver')}. {t('hubHelp')}</p>
    </section>
  );
}

function Tile({ label, value, sub, big, tone, onClick }: { label: string; value: string; sub?: string; big?: boolean; tone?: 'warn' | 'bad'; onClick?: () => void }) {
  const inner = <><div className="kpi-label">{label}</div><div className="kpi-value">{value}</div>{sub && <div className="kpi-sub">{sub}</div>}</>;
  const cls = `kpi ${big ? 'big' : ''} ${tone ?? ''} ${onClick ? 'click' : ''}`;
  return onClick ? <button className={cls} onClick={onClick}>{inner}</button> : <div className={cls}>{inner}</div>;
}

function Card({ c, q, isOwner, sel, onSel }: { c: ProductCard; q: string; isOwner: boolean; sel: Cell | null; onSel: (x: Cell | null) => void }) {
  const { t } = useSession();
  const left = daysLeft(c.pieces, c.sold);
  const mine = sel && sel.row.product_id === c.product_id ? sel : null;
  const colTot = (size: string) => c.colours.reduce((a, col) => a + Math.max(0, c.cells.get(`${size}|${col.name}`)?.row.stock_qty ?? 0), 0);
  return (
    <div className="card hub-card">
      <div className="hub-head">
        <div className="grow"><b>{c.name}</b>{c.brand && <span className="muted"> · {c.brand}</span>}<div className="small muted">{c.category}</div></div>
        {c.out > 0 && <span className="pill bad">{c.out} {t('hubOutShort')}</span>}
        {c.low > 0 && <span className="pill warn">{c.low} {t('hubLowShort')}</span>}
      </div>
      <div className="hub-stats small">
        <span><b>{c.pieces}</b> {t('hubPcs')}</span>
        {isOwner && <span>{rs(c.value)}</span>}
        <span>{t('hubSold30Short')} <b>{c.sold}</b></span>
        <span>{left != null ? `≈ ${left} ${t('hubDays')}` : c.pieces > 0 ? t('hubNoSale') : ''}</span>
      </div>
      <div className="hub-table-wrap">
        <table className="hub-table">
          <thead><tr><th>{t('colour')}</th>{c.sizes.map((z) => <th key={z}>{z}</th>)}<th>Σ</th></tr></thead>
          <tbody>
            {c.colours.map((col) => {
              let rowTot = 0;
              return (
                <tr key={col.name}>
                  <th><span className="dot" style={{ background: col.hex ?? '#ddd' }} />{col.name}</th>
                  {c.sizes.map((z) => {
                    const cell = c.cells.get(`${z}|${col.name}`);
                    if (!cell) return <td key={z} className="none">·</td>;
                    rowTot += Math.max(0, cell.row.stock_qty);
                    const hit = q && cell.row.sku.toLowerCase().startsWith(q);
                    const on = mine?.row.variant_id === cell.row.variant_id;
                    return (
                      <td key={z}>
                        <button className={`lv ${cell.level} ${hit ? 'hit' : ''} ${on ? 'sel' : ''}`} title={`SKU ${cell.row.sku}`}
                          onClick={() => onSel(on ? null : cell)}>{cell.row.stock_qty}</button>
                      </td>
                    );
                  })}
                  <td className="tot">{rowTot}</td>
                </tr>
              );
            })}
            {c.colours.length > 1 && <tr className="foot"><th>Σ</th>{c.sizes.map((z) => <td key={z} className="tot">{colTot(z)}</td>)}<td className="tot">{c.pieces}</td></tr>}
          </tbody>
        </table>
      </div>
      {mine && (
        <div className="hub-detail small">
          <div><span className="muted">SKU</span> <b className="mono">{mine.row.sku}</b> · {mine.row.colour ?? ''} {mine.row.size}</div>
          <div><span className="muted">{t('hubInStock')}</span> <b>{mine.row.stock_qty}</b> · <span className="muted">{t('hubReorderAt')}</span> {mine.row.reorder_level || '—'} · <span className="muted">{t('hubSold30Short')}</span> {mine.sold}</div>
          <div><span className="muted">{t('hubPrice')}</span> {rs(mine.row.price_paise)}{isOwner && mine.row.cost_paise != null ? <> · <span className="muted">{t('hubCost')}</span> {rs(mine.row.cost_paise)}</> : null}
            {mine.row.last_in_at ? <> · <span className="muted">{t('hubLastIn')}</span> {inDate(mine.row.last_in_at.slice(0, 10))}</> : null}</div>
        </div>
      )}
    </div>
  );
}
