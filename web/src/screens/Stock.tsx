import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fetchAll } from '../lib/fetchAll';
import { useSession } from '../lib/session';
import type { CatalogueRow } from '../lib/catalogue';
import { rs } from '../lib/gst';
import { inDateTime } from '../lib/format';
import ItemPicker from '../components/ItemPicker';
import { stagePo } from './PurchaseOrders';
import { parseStockNotes, missingToZero, type NoteProblem } from '../lib/stockNotes';
import { matchesItem, sizeOptions, colourOptions } from '../lib/itemSearch';

interface SRow extends CatalogueRow { cost_paise: number | null; value_at_cost: number; last_in_at: string | null; last_supplier_id: string | null; last_cost: number | null }
interface Move { id: number; at: string; qty: number; kind: string; note: string | null; ref_type: string | null }
type Tab = 'stock' | 'reorder' | 'history' | 'count';

const days = (iso: string | null) => (iso ? Math.floor((Date.now() - Date.parse(iso)) / 864e5) : null);

export default function Stock() {
  const { t } = useSession();
  const [tab, setTab] = useState<Tab>('stock');
  const [raw, setRaw] = useState<SRow[]>([]);
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  const [bal, setBal] = useState<Map<string, number>>(new Map());
  const [branch, setBranch] = useState('');
  const [suppliers, setSuppliers] = useState<Record<string, string>>({});
  const [q, setQ] = useState('');
  const [size, setSize] = useState('');
  const [colour, setColour] = useState('');
  const [filter, setFilter] = useState<'all' | 'low' | 'out' | 'old' | 'over'>('all');
  const [maxOf, setMaxOf] = useState<Map<string, number>>(new Map());
  const [hist, setHist] = useState<{ row: SRow; moves: Move[] } | null>(null);
  const [adj, setAdj] = useState<{ row: SRow; qty: string; reason: string } | null>(null);
  const [count, setCount] = useState<Record<string, number>>({});
  const [pick, setPick] = useState<Record<string, boolean>>({});
  const [msg, setMsg] = useState('');
  const [notes, setNotes] = useState('');
  const [zeroMissing, setZeroMissing] = useState(true);
  const [noteIssues, setNoteIssues] = useState<NoteProblem[]>([]);

  async function load() {
    const [s, sup, br, sb] = await Promise.all([fetchAll((a, b) => supabase.from('stock_value').select('*').eq('is_active', true).order('variant_id').range(a, b)), supabase.from('supplier').select('id,name'),
      supabase.from('branch').select('id,name').eq('is_active', true).order('created_at'),
      fetchAll<{ variant_id: string; branch_id: string; qty: number }>((a, b) => supabase.from('stock_balance').select('variant_id,branch_id,qty').order('variant_id').order('branch_id').range(a, b))]);
    setRaw((s.data as SRow[]) ?? []);
    setBranches(br.data ?? []);
    const mx = await fetchAll<{ id: string; max_stock: number | null }>((a, b) => supabase.from('product_variant').select('id,max_stock').not('max_stock', 'is', null).order('id').range(a, b));
    setMaxOf(new Map(mx.data.map((x) => [x.id, x.max_stock as number])));
    setBal(new Map(sb.data.map((x) => [`${x.variant_id}|${x.branch_id}`, x.qty])));
    setSuppliers(Object.fromEntries((sup.data ?? []).map((x) => [x.id, x.name])));
  }
  useEffect(() => { void load(); }, []);

  // one branch: its own pieces; all branches: the total
  const rows = useMemo(() => (branch ? raw.map((r) => { const q = bal.get(`${r.variant_id}|${branch}`) ?? 0;
    return { ...r, stock_qty: q, value_at_cost: q * (r.cost_paise ?? 0) }; }) : raw), [raw, bal, branch]);
  const shown = useMemo(() => {
    return rows.filter((r) => matchesItem(r, q) && (!size || r.size === size) && (!colour || r.colour === colour)
      && (filter === 'all' || (filter === 'out' && r.stock_qty <= 0) || (filter === 'low' && r.stock_qty > 0 && r.stock_qty <= r.reorder_level)
        || (filter === 'old' && r.stock_qty > 0 && (days(r.last_in_at) ?? 0) > 90)
        || (filter === 'over' && maxOf.has(r.variant_id) && r.stock_qty > maxOf.get(r.variant_id)!)))
      .sort((a, b) => a.product_name.localeCompare(b.product_name) || a.sku.localeCompare(b.sku));
  }, [rows, q, size, colour, filter, maxOf]);
  const sizes = useMemo(() => sizeOptions(rows), [rows]);
  const colours = useMemo(() => colourOptions(rows), [rows]);
  const totals = useMemo(() => ({
    pieces: rows.reduce((a, r) => a + Math.max(0, r.stock_qty), 0),
    value: rows.reduce((a, r) => a + Math.max(0, r.value_at_cost), 0),
    mrp: rows.reduce((a, r) => a + Math.max(0, r.stock_qty) * r.price_paise, 0),
    low: rows.filter((r) => r.stock_qty > 0 && r.stock_qty <= r.reorder_level).length,
    out: rows.filter((r) => r.stock_qty <= 0).length,
  }), [rows]);

  const reorder = useMemo(() => rows.filter((r) => r.stock_qty <= r.reorder_level && (r.reorder_level > 0 || r.stock_qty <= 0)), [rows]);
  const groups = useMemo(() => {
    const g = new Map<string, SRow[]>();
    for (const r of reorder) { const k = r.last_supplier_id ?? ''; g.set(k, [...(g.get(k) ?? []), r]); }
    return [...g.entries()];
  }, [reorder]);

  async function saveLimit(id: string, patch: { reorder_level?: number; max_stock?: number | null }) {
    const { error } = await supabase.from('product_variant').update(patch).eq('id', id);
    if (error) setMsg(error.message.includes('Max stock') ? t('maxBelowMin') : error.message); else { setMsg(t('saved')); void load(); }
  }
  async function showHistory(r: SRow) {
    const { data } = await supabase.from('stock_ledger').select('id,at,qty,kind,note,ref_type').eq('variant_id', r.variant_id).order('at', { ascending: false }).limit(300);
    setHist({ row: r, moves: (data as Move[]) ?? [] }); setTab('history');
  }
  async function doAdjust() {
    if (!adj) return;
    const n = parseInt(adj.qty, 10);
    const { data, error } = await supabase.rpc('adjust_stock', { p_variant: adj.row.variant_id, p_qty: n, p_reason: adj.reason, p_branch: branch || null });
    setMsg(error ? error.message : `${t('saved')} ${data}`); if (!error) { setAdj(null); void load(); }
  }
  async function postCount() {
    if (branches.length > 1 && !branch) return setMsg(t('chooseBranchFirst'));
    const lines = Object.entries(count).map(([variant_id, counted]) => ({ variant_id, counted }));
    const { data, error } = await supabase.rpc('post_stock_count', { p: { lines, branch_id: branch || null } });
    if (error) return setMsg(error.message);
    const d = data as { doc_no: string; items: number; diff_pieces: number };
    setMsg(`${t('saved')} ${d.doc_no}: ${d.items} ${t('items')}, ${d.diff_pieces} ${t('pieces')} ${t('corrected')}`);
    setCount({}); void load();
  }
  function readNotes() {
    const { hits, problems } = parseStockNotes(notes, rows);
    const zero = zeroMissing ? missingToZero(hits, rows) : [];
    setCount((c) => { const n = { ...c }; for (const z of zero) n[z.variant_id] = 0; for (const h of hits) n[h.row.variant_id] = h.qty; return n; });
    setNoteIssues(problems);
    setMsg(`${t('notesRead')}: ${hits.length} ${t('items')}${zero.length ? ` · ${zero.length} ${t('notWrittenZero')}` : ''}${problems.length ? ` · ${problems.length} ${t('notesUnclear')}` : ''}`);
  }
  function makePo(supplierId: string, items: SRow[]) {
    const chosen = items.filter((r) => pick[r.variant_id] !== false);
    stagePo(supplierId || null, chosen.map((r) => ({ variant_id: r.variant_id, qty: Math.max(1, (maxOf.get(r.variant_id) ?? r.reorder_level * 2) - Math.max(0, r.stock_qty)), cost: r.last_cost ?? r.cost_paise ?? 0 })));
    location.hash = '#/orders';
  }

  const byId = new Map(rows.map((r) => [r.variant_id, r]));
  const tabs: [Tab, string][] = [['stock', t('stock')], ['reorder', `${t('reorder')} (${reorder.length})`], ['history', t('itemHistory')], ['count', t('stockCount')]];

  return (
    <section>
      <div className="row between wrap"><h1>{t('stockTitle')}</h1>
        {branches.length > 1 && <select value={branch} onChange={(e) => setBranch(e.target.value)} style={{ width: 'auto' }}>
          <option value="">{t('allBranches')}</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}</div>
      <div className="tiles">
        <div className="tile"><div className="tile-label">{t('pieces')}</div><div className="tile-value">{totals.pieces}</div></div>
        <div className="tile"><div className="tile-label">{t('valueAtCost')}</div><div className="tile-value">{rs(totals.value)}</div></div>
        <div className="tile"><div className="tile-label">{t('valueAtPrice')}</div><div className="tile-value">{rs(totals.mrp)}</div></div>
        <div className="tile"><div className="tile-label">{t('lowStock')} / {t('outOfStock')}</div><div className="tile-value">{totals.low} / {totals.out}</div></div>
      </div>
      <div className="tabs">{tabs.map(([k, l]) => <button key={k} className={tab === k ? 'tab on' : 'tab'} onClick={() => { setTab(k); setMsg(''); }}>{l}</button>)}</div>
      {msg && <p className="msg">{msg}</p>}

      {tab === 'stock' && (<>
        <div className="row wrap filters">
          <input className="grow" placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} />
          <select value={size} onChange={(e) => setSize(e.target.value)} style={{ width: 'auto' }}>
            <option value="">{t('allSizes')}</option>{sizes.map((x) => <option key={x} value={x}>{x}</option>)}</select>
          <select value={colour} onChange={(e) => setColour(e.target.value)} style={{ width: 'auto' }}>
            <option value="">{t('allColoursF')}</option>{colours.map((x) => <option key={x} value={x}>{x}</option>)}</select>
          <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} style={{ width: 'auto' }}>
            <option value="all">{t('all')}</option><option value="low">{t('lowStock')}</option><option value="out">{t('outOfStock')}</option><option value="old">{t('oldStock')}</option><option value="over">{t('overMax')}</option>
          </select>
        </div>
        {adj && (
          <div className="card row wrap">
            <b>{adj.row.sku} {adj.row.product_name} {adj.row.size}</b> · {t('stock')} {adj.row.stock_qty}
            <label className="inline">{t('addOrRemove')}<input className="tiny" value={adj.qty} placeholder="-1" onChange={(e) => setAdj({ ...adj, qty: e.target.value })} /></label>
            <input className="small-input" placeholder={t('reason')} value={adj.reason} onChange={(e) => setAdj({ ...adj, reason: e.target.value })} />
            <button className="btn primary" disabled={!parseInt(adj.qty, 10) || !adj.reason.trim()} onClick={doAdjust}>{t('save')}</button>
            <button className="btn ghost" onClick={() => setAdj(null)}>{t('cancel')}</button>
          </div>
        )}
        <div className="card flush">
          <table className="list">
            <thead><tr><th>{t('sku')}</th><th>{t('productName')}</th><th>{t('size')}</th><th>{t('colour')}</th><th className="num">{t('stock')}</th><th className="num">{t('minMax')}</th><th className="num">{t('cost')}</th><th className="num">{t('valueAtCost')}</th><th className="num">{t('age')}</th><th /></tr></thead>
            <tbody>{shown.slice(0, 600).map((r) => {
              const low = r.stock_qty <= 0 ? 'out' : r.stock_qty <= r.reorder_level ? 'low' : '';
              const age = days(r.last_in_at);
              return (
                <tr key={r.variant_id}>
                  <td className="mono"><b>{r.sku}</b></td><td><span className="muted small">{r.brand}</span> {r.product_name}</td><td>{r.size}</td><td>{r.colour ?? '—'}</td>
                  <td className="num"><span className={`stock ${low}`}>{r.stock_qty}</span>{maxOf.has(r.variant_id) && r.stock_qty > maxOf.get(r.variant_id)! && <div className="small warn-text">{t('overMax')}</div>}</td>
                  <td className="num nowrap"><Limit v={r.reorder_level} on={(n) => saveLimit(r.variant_id, { reorder_level: n ?? 0 })} /> – <Limit v={maxOf.get(r.variant_id) ?? null} on={(n) => saveLimit(r.variant_id, { max_stock: n })} /></td>
                  <td className="num small">{r.cost_paise != null ? rs(r.cost_paise) : '—'}</td><td className="num">{rs(Math.max(0, r.value_at_cost))}</td>
                  <td className={`num small ${age != null && age > 90 ? 'warn-text' : 'muted'}`}>{age != null ? `${age} ${t('days')}` : ''}</td>
                  <td className="nowrap"><button className="btn ghost mini" onClick={() => showHistory(r)}>{t('itemHistory')}</button>
                    <button className="btn ghost mini" onClick={() => setAdj({ row: r, qty: '', reason: '' })}>±</button></td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      </>)}

      {tab === 'reorder' && (
        groups.length === 0 ? <p className="muted">{t('nothingToReorder')}</p> : groups.map(([sid, items]) => (
          <div className="card" key={sid}>
            <div className="row between wrap"><h3>{sid ? suppliers[sid] : t('noSupplierYet')}</h3>
              <button className="btn primary" onClick={() => makePo(sid, items)}>{t('makePo')}</button></div>
            <table className="list"><thead><tr><th /><th>{t('sku')}</th><th>{t('productName')}</th><th className="num">{t('stock')}</th><th className="num">{t('reorderLevel')}</th><th className="num">{t('lastCost')}</th></tr></thead>
              <tbody>{items.map((r) => (
                <tr key={r.variant_id}>
                  <td><input type="checkbox" style={{ width: 'auto' }} checked={pick[r.variant_id] !== false} onChange={(e) => setPick({ ...pick, [r.variant_id]: e.target.checked })} /></td>
                  <td className="mono"><b>{r.sku}</b></td><td>{r.brand} {r.product_name} <span className="muted small">{r.size} {r.colour}</span></td>
                  <td className="num"><span className={`stock ${r.stock_qty <= 0 ? 'out' : 'low'}`}>{r.stock_qty}</span></td><td className="num">{r.reorder_level}</td>
                  <td className="num small">{r.last_cost != null ? rs(r.last_cost) : '—'}</td>
                </tr>))}</tbody></table>
          </div>
        ))
      )}

      {tab === 'history' && (
        <div className="card">
          <ItemPicker rows={rows} onPick={(r) => showHistory(r as SRow)} />
          {hist && (<>
            <h3>{hist.row.sku} · {hist.row.brand} {hist.row.product_name} {hist.row.size} {hist.row.colour} — {t('stock')} {hist.row.stock_qty}</h3>
            <table className="list"><thead><tr><th>{t('when')}</th><th>{t('what')}</th><th className="num">{t('qty')}</th><th>{t('note')}</th></tr></thead>
              <tbody>{hist.moves.map((m) => (
                <tr key={m.id}><td className="small nowrap">{inDateTime(m.at)}</td><td>{t(`mv_${m.kind}` as never)}</td>
                  <td className={`num ${m.qty < 0 ? 'bad-text' : 'ok-text'}`}><b>{m.qty > 0 ? `+${m.qty}` : m.qty}</b></td><td className="small muted">{m.note}</td></tr>))}</tbody></table>
          </>)}
        </div>
      )}

      {tab === 'count' && (
        <div className="card">
          <p className="small muted">{t('countHelp')}</p>
          <details open style={{ marginBottom: 12 }}>
            <summary><b>✍ {t('typeStockNotes')}</b></summary>
            <p className="small muted">{t('stockNotesHelp')}</p>
            <textarea rows={6} value={notes} onChange={(e) => setNotes(e.target.value)} style={{ width: '100%', fontFamily: 'inherit' }}
              placeholder={'Ankle length black 21 is L, 22 is XL, 0 is XXL\nAnkle length red L 5 XL 3 XXL 2\n\nFull length\nblack 4 6 1\nwhite 2 0 3'} />
            <label className="inline small"><input type="checkbox" style={{ width: 'auto' }} checked={zeroMissing} onChange={(e) => setZeroMissing(e.target.checked)} /> {t('zeroMissingLabel')}</label>
            <div className="row gap"><button className="btn" disabled={!notes.trim()} onClick={readNotes}>✓ {t('readNotes')}</button>
              {notes && <button className="btn ghost mini" onClick={() => { setNotes(''); setNoteIssues([]); }}>✕</button>}</div>
            {noteIssues.map((p, i) => <p key={i} className="bad-text small">{t('line')} {p.line} “{p.text}” — {t(`note_${p.why}` as never)}{p.detail ? `: ${p.detail}` : ''}</p>)}
          </details>
          <ItemPicker rows={rows} onPick={(r) => setCount((c) => ({ ...c, [r.variant_id]: (c[r.variant_id] ?? 0) + 1 }))} placeholder={t('scanToCount')} />
          <table className="list"><thead><tr><th>{t('sku')}</th><th>{t('productName')}</th><th className="num">{t('inSystem')}</th><th className="c">{t('counted')}</th><th className="num">{t('difference')}</th></tr></thead>
            <tbody>{Object.entries(count).map(([id, n]) => { const r = byId.get(id); const d = n - (r?.stock_qty ?? 0); return (
              <tr key={id}><td className="mono"><b>{r?.sku}</b></td><td>{r?.product_name} <span className="muted small">{r?.size} {r?.colour}</span>{n === 0 && <span className="stock out small"> {t('outOfStock')}</span>}</td><td className="num">{r?.stock_qty}</td>
                <td className="c"><input className="tiny" inputMode="numeric" value={n} onChange={(e) => setCount({ ...count, [id]: Math.max(0, parseInt(e.target.value, 10) || 0) })} /></td>
                <td className={`num ${d === 0 ? 'muted' : d < 0 ? 'bad-text' : 'ok-text'}`}><b>{d > 0 ? `+${d}` : d}</b></td></tr>); })}</tbody></table>
          <div className="row"><button className="btn primary" disabled={!Object.keys(count).length} onClick={postCount}>{t('postCount')}</button>
            <button className="btn ghost" onClick={() => setCount({})}>{t('clear')}</button></div>
        </div>
      )}
    </section>
  );
}

/** Small number box that saves when you leave it; empty = no limit. */
function Limit({ v, on }: { v: number | null; on: (n: number | null) => void }) {
  return <input key={String(v)} className="tiny limit" inputMode="numeric" defaultValue={v ?? ''} placeholder="—"
    onBlur={(e) => { const t = e.target.value.trim(); const n = t === '' ? null : Math.max(0, parseInt(t, 10) || 0); if (n !== v) on(n); }} />;
}
