import { Fragment, useEffect, useMemo, useState } from 'react';
import { readSheet } from 'read-excel-file/browser';
import writeExcelFile from 'write-excel-file/browser';
import { supabase } from '../lib/supabase';
import { fetchAll } from '../lib/fetchAll';
import { useSession } from '../lib/session';
import { gstForPiece, rs, toPaise } from '../lib/gst';
import { inDate } from '../lib/format';
import { shopImageUrl } from '../lib/image';
import { loadMasters, type CatalogueRow } from '../lib/catalogue';
import {
  CHANNELS, CHANNEL_NAME, FIELDS, SELLER_LINKS, STATES, STATE_NAME, detectColumns, listQty, mpPrice, parseDelimited, readOrders,
  type Channel, type Field, type Mapping, type MpRow,
} from '../lib/mp';

interface ChCfg { on: boolean; markup_pct: number; eco_gstin: string }
interface Cfg { channels: Record<Channel, ChCfg>; stock_buffer: number; counter_id: string | null; staff_id: string | null }
interface Order {
  id: string; channel: Channel; order_ref: string; order_date: string | null; sku: string; variant_id: string | null; qty: number; price: number;
  state_name: string | null; pos_state: string; mp_status: string | null; status: 'new' | 'billed' | 'returned' | 'cancelled';
  bill: { bill_no: string } | null; ret: { bill_no: string } | null;
}
type Summary = Record<Channel, { owed: number; new: number; billed_30: number }>;
type Tab = 'orders' | 'listing' | 'money' | 'setup';
type St = Order['status'];
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

export default function Marketplaces() {
  const { t } = useSession();
  const [tab, setTab] = useState<Tab>('orders');
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [sum, setSum] = useState<Summary | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [counters, setCounters] = useState<{ id: string; code: string; name: string; branch_id: string; branch: { name: string } | null }[]>([]);
  const [staff, setStaff] = useState<{ id: string; name: string }[]>([]);
  const [msg, setMsg] = useState('');

  async function load() {
    const [c, s, o, ct, st] = await Promise.all([
      supabase.from('setting').select('value').eq('key', 'marketplace').single(),
      supabase.rpc('mp_summary'),
      fetchAll<Order>((a, z) => supabase.from('marketplace_order')
        .select('*,bill:sale_bill!marketplace_order_sale_bill_id_fkey(bill_no),ret:sale_bill!marketplace_order_return_bill_id_fkey(bill_no)')
        .order('imported_at', { ascending: false }).order('order_ref').range(a, z) as never),
      supabase.from('counter').select('id,code,name,branch_id,branch(name)').eq('is_active', true).order('code'),
      supabase.from('staff').select('id,name').eq('is_active', true).order('sort_order'),
    ]);
    setCfg((c.data?.value as Cfg) ?? null); setSum((s.data as Summary) ?? null); setOrders(o.data);
    setCounters((ct.data as never) ?? []); setStaff(st.data ?? []);
    if (o.error) setMsg(o.error.message);
  }
  useEffect(() => { void load(); }, []);

  const anyOn = cfg && CHANNELS.some((c) => cfg.channels[c]?.on);
  const tabs: [Tab, string][] = [['orders', t('mpOrders')], ['listing', t('mpListing')], ['money', t('mpMoney')], ['setup', t('setup')]];

  return (
    <section>
      <h1>{t('marketplaces')}</h1>
      {sum && (
        <div className="tiles">
          {CHANNELS.filter((c) => cfg?.channels[c]?.on || sum[c].owed || sum[c].new).map((c) => (
            <div className="tile" key={c}><div className="tile-label">{CHANNEL_NAME[c]}</div>
              <div className="tile-value">{rs(sum[c].owed)}</div>
              <div className="small muted">{t('theyOweYou')} · {sum[c].new} {t('newOrders')} · {rs(sum[c].billed_30)} {t('in30Days')}</div></div>
          ))}
        </div>
      )}
      {cfg && !anyOn && tab !== 'setup' && <p className="card warn-text">{t('mpTurnOn')} <button className="btn mini" onClick={() => setTab('setup')}>{t('setup')}</button></p>}
      <div className="tabs">{tabs.map(([k, l]) => <button key={k} className={tab === k ? 'tab on' : 'tab'} onClick={() => { setTab(k); setMsg(''); }}>{l}</button>)}</div>
      <span className="msg">{msg}</span>
      {cfg && tab === 'orders' && <Orders cfg={cfg} orders={orders} counters={counters} staff={staff} onMsg={setMsg} reload={load} />}
      {cfg && tab === 'listing' && <Listing cfg={cfg} counters={counters} onMsg={setMsg} />}
      {cfg && tab === 'money' && <Money cfg={cfg} onMsg={setMsg} reload={load} />}
      {cfg && tab === 'setup' && <Setup cfg={cfg} counters={counters} staff={staff} onSaved={(c) => { setCfg(c); setMsg(t('saved')); }} onMsg={setMsg} />}
    </section>
  );
}

// ---------------------------------------------------------------- orders
function Orders({ cfg, orders, counters, staff, onMsg, reload }: {
  cfg: Cfg; orders: Order[]; counters: { id: string; code: string; name: string; branch: { name: string } | null }[]; staff: { id: string; name: string }[];
  onMsg: (m: string) => void; reload: () => Promise<void>;
}) {
  const { t } = useSession();
  const on = CHANNELS.filter((c) => cfg.channels[c]?.on);
  const [ch, setCh] = useState<Channel>(on[0] ?? 'meesho');
  const [sheet, setSheet] = useState<{ rows: unknown[][]; head: string[]; headerRow: number; map: Mapping; total: boolean; name: string } | null>(null);
  const [st, setSt] = useState<St>('new');
  const [chF, setChF] = useState<'' | Channel>('');
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [counter, setCounter] = useState(cfg.counter_id ?? '');
  const [who, setWho] = useState(cfg.staff_id ?? '');
  const [busy, setBusy] = useState(false);
  const [fix, setFix] = useState<Record<string, string>>({});

  async function readFile(f: File) {
    try {
      const name = f.name.toLowerCase();
      const rows: unknown[][] = name.endsWith('.xlsx') ? (await readSheet(f)) as unknown[][] : parseDelimited(await f.text());
      const asText = rows.map((r) => r.map((c) => String(c ?? '')));
      const d = detectColumns(asText);
      setSheet({ rows, head: asText[d.headerRow] ?? [], headerRow: d.headerRow, map: d.map, total: ch === 'amazon', name: f.name });
      onMsg('');
    } catch (e) { onMsg(`${t('error')}: ${(e as Error).message}`); }
  }
  const parsed: MpRow[] = useMemo(() => (sheet ? readOrders(sheet.rows, sheet.headerRow, sheet.map, sheet.total) : []), [sheet]);

  async function doImport() {
    if (!sheet || !parsed.length) return;
    setBusy(true);
    let added = 0, updated = 0; const unknown = new Set<string>();
    for (let i = 0; i < parsed.length; i += 400) {
      const { data, error } = await supabase.rpc('import_mp_orders', { p: { channel: ch, rows: parsed.slice(i, i + 400) } });
      if (error) { setBusy(false); return onMsg(error.message); }
      const d = data as { added: number; updated: number; unknown_skus: string[] };
      added += d.added; updated += d.updated; d.unknown_skus.forEach((s) => unknown.add(s));
    }
    setBusy(false); setSheet(null); setSt('new');
    onMsg(`${t('imported')}: ${added} ${t('new')}, ${updated} ${t('updated')}${unknown.size ? ` · ${t('skuNotFound')}: ${[...unknown].slice(0, 8).join(', ')}` : ''}`);
    await reload();
  }

  const shown = orders.filter((o) => o.status === st && (!chF || o.channel === chF));
  const groups = useMemo(() => {
    const m = new Map<string, Order[]>();
    for (const o of shown) { const k = `${o.channel}|${o.order_ref}`; m.set(k, [...(m.get(k) ?? []), o]); }
    return [...m.entries()];
  }, [shown]);
  const count = (s: St) => orders.filter((o) => o.status === s && (!chF || o.channel === chF)).length;
  const chosen = orders.filter((o) => pick.has(o.id) && o.status === 'new');

  async function bill() {
    const c = counter || counters[0]?.id;
    if (!who) return onMsg(t('chooseStaff'));
    setBusy(true);
    const { data, error } = await supabase.rpc('bill_mp_orders', { p_ids: chosen.map((o) => o.id), p_counter: c, p_staff: who });
    setBusy(false);
    if (error) return onMsg(error.message);
    const d = data as { billed: { order_ref: string; bill_no: string }[]; errors: { order_ref: string; error: string }[] };
    onMsg(`${t('billsMade')}: ${d.billed.length}${d.errors.length ? ` · ${t('notBilled')}: ${d.errors.map((e) => `${e.order_ref} (${e.error})`).join('; ')}` : ''}`);
    setPick(new Set()); await reload();
  }
  async function setStatus(ids: string[], s: St) {
    setBusy(true);
    for (const id of ids) { const { error } = await supabase.rpc('set_mp_order', { p_id: id, p_status: s }); if (error) { onMsg(error.message); break; } }
    setBusy(false); setPick(new Set()); await reload();
  }
  async function setState(o: Order, code: string) {
    const { error } = await supabase.rpc('set_mp_order', { p_id: o.id, p_status: null, p_pos_state: code });
    if (error) onMsg(error.message); else await reload();
  }
  async function fixSku(o: Order) {
    const { error } = await supabase.rpc('set_mp_order', { p_id: o.id, p_status: null, p_sku: fix[o.id] ?? '' });
    if (error) onMsg(error.message); else { onMsg(t('saved')); await reload(); }
  }
  async function takeReturn(o: Order) {
    if (!who) return onMsg(t('chooseStaff'));
    if (!confirm(`${t('takeReturn')} ${CHANNEL_NAME[o.channel]} ${o.order_ref}?`)) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('return_mp_order', { p_id: o.id, p_counter: counter || counters[0]?.id, p_staff: who });
    setBusy(false);
    onMsg(error ? error.message : `${t('returnDone')} ${(data as { bill_no?: string }).bill_no ?? ''}`); await reload();
  }

  return (<>
    <div className="card">
      <h3>{t('importOrders')}</h3>
      <div className="row gap wrap">
        <select value={ch} onChange={(e) => setCh(e.target.value as Channel)} style={{ width: 'auto' }}>
          {CHANNELS.map((c) => <option key={c} value={c}>{CHANNEL_NAME[c]}</option>)}</select>
        <input type="file" accept=".csv,.txt,.tsv,.xlsx" onChange={(e) => { const f = e.target.files?.[0]; if (f) void readFile(f); e.target.value = ''; }} style={{ width: 'auto', maxWidth: '100%' }} />
      </div>
      <p className="small muted">{t(`mpHowOrders_${ch}` as never)}</p>
      {sheet && (<>
        <p className="small"><b>{sheet.name}</b> · {parsed.length} {t('rowsFound')}</p>
        <div className="map-grid">
          {FIELDS.map((f: Field) => (
            <label key={f} className="small">{t(`mpf_${f}` as never)}
              <select value={sheet.map[f]} onChange={(e) => setSheet({ ...sheet, map: { ...sheet.map, [f]: Number(e.target.value) } })}>
                <option value={-1}>—</option>{sheet.head.map((h, i) => <option key={i} value={i}>{h || `#${i + 1}`}</option>)}</select></label>
          ))}
        </div>
        <label className="inline small"><input type="checkbox" checked={sheet.total} onChange={(e) => setSheet({ ...sheet, total: e.target.checked })} style={{ width: 'auto' }} /> {t('priceIsTotal')}</label>
        <table className="list small"><thead><tr><th>{t('order')}</th><th>SKU</th><th className="num">{t('qty')}</th><th className="num">{t('pricePerPiece')}</th><th>{t('state')}</th><th>{t('status')}</th></tr></thead>
          <tbody>{parsed.slice(0, 6).map((r, i) => <tr key={i}><td className="mono">{r.order_ref}</td><td className="mono">{r.sku}</td><td className="num">{r.qty}</td><td className="num">{rs(r.price)}</td><td>{STATE_NAME[r.pos_state]}</td><td>{r.mp_status}</td></tr>)}</tbody></table>
        <div className="row gap"><button className="btn primary" disabled={busy || !parsed.length || sheet.map.order_ref < 0 || sheet.map.sku < 0} onClick={doImport}>⬆ {t('import')} {parsed.length}</button>
          <button className="btn ghost" onClick={() => setSheet(null)}>{t('cancel')}</button></div>
      </>)}
    </div>

    <div className="row gap wrap">
      <div className="tabs grow">{(['new', 'billed', 'returned', 'cancelled'] as St[]).map((s) => <button key={s} className={st === s ? 'tab on' : 'tab'} onClick={() => { setSt(s); setPick(new Set()); }}>{t(`mps_${s}` as never)} ({count(s)})</button>)}</div>
      <select value={chF} onChange={(e) => setChF(e.target.value as Channel | '')} style={{ width: 'auto' }}><option value="">{t('all')}</option>{CHANNELS.map((c) => <option key={c} value={c}>{CHANNEL_NAME[c]}</option>)}</select>
    </div>

    {(st === 'new' || st === 'billed') && (
      <div className="card row gap wrap">
        <select value={who} onChange={(e) => setWho(e.target.value)} style={{ width: 'auto' }}><option value="">— {t('servedBy')} —</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <select value={counter || counters[0]?.id} onChange={(e) => setCounter(e.target.value)} style={{ width: 'auto' }}>{counters.map((c) => <option key={c.id} value={c.id}>{c.branch?.name} · {c.name}</option>)}</select>
        {st === 'new' && <>
          <button className="btn ghost mini" onClick={() => setPick(new Set(shown.filter((o) => o.variant_id).map((o) => o.id)))}>{t('selectAll')}</button>
          <button className="btn primary" disabled={busy || !chosen.length} onClick={bill}>🧾 {t('makeBills')} ({new Set(chosen.map((o) => o.channel + o.order_ref)).size})</button>
          <button className="btn ghost danger" disabled={busy || !chosen.length} onClick={() => setStatus(chosen.map((o) => o.id), 'cancelled')}>{t('markCancelled')}</button>
        </>}
      </div>
    )}

    <div className="card flush scroll-x">
      <table className="list">
        <thead><tr>{st === 'new' && <th />}<th>{t('order')}</th><th>{t('item')}</th><th className="num">{t('qty')}</th><th className="num">{t('pricePerPiece')}</th><th>{t('state')}</th><th>{t('mpSays')}</th><th /></tr></thead>
        <tbody>
          {groups.map(([k, os]) => (
            <Fragment key={k}>
              {os.map((o, i) => (
                <tr key={o.id} className={pick.has(o.id) ? 'sel' : ''}>
                  {st === 'new' && <td><input type="checkbox" disabled={!o.variant_id} checked={pick.has(o.id)} style={{ width: 'auto' }}
                    onChange={() => { const was = pick.has(o.id); const n = new Set(pick); for (const x of os) { if (was) n.delete(x.id); else if (x.variant_id) n.add(x.id); } setPick(n); }} /></td>}
                  <td>{i === 0 && <><b className="mono">{o.order_ref}</b><div className="small muted">{CHANNEL_NAME[o.channel]} · {inDate(o.order_date)}</div></>}</td>
                  <td><span className="mono">{o.sku}</span>{!o.variant_id && <div className="row gap"><span className="bad-text small">{t('skuNotFound')}</span>
                    <input className="tiny" placeholder={t('yourSku')} value={fix[o.id] ?? ''} onChange={(e) => setFix({ ...fix, [o.id]: e.target.value })} />
                    <button className="btn mini" onClick={() => fixSku(o)}>✓</button></div>}</td>
                  <td className="num">{o.qty}</td>
                  <td className="num">{rs(o.price)}</td>
                  <td>{o.status === 'new'
                    ? <select value={o.pos_state} onChange={(e) => setState(o, e.target.value)} className="small" style={{ width: 'auto' }}>{STATES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
                    : <span className="small">{STATE_NAME[o.pos_state]}</span>}{o.pos_state !== '33' && <span className="pill">IGST</span>}</td>
                  <td className="small">{o.mp_status}</td>
                  <td className="small nowrap">{i === 0 && <>{o.bill && <div className="mono">{o.bill.bill_no}</div>}{o.ret && <div className="mono muted">↩ {o.ret.bill_no}</div>}
                    {o.status === 'billed' && <button className="btn ghost mini" disabled={busy} onClick={() => takeReturn(o)}>↩ {t('takeReturn')}</button>}
                    {o.status === 'cancelled' && <button className="btn ghost mini" disabled={busy} onClick={() => setStatus(os.map((x) => x.id), 'new')}>{t('undo')}</button>}</>}</td>
                </tr>
              ))}
            </Fragment>
          ))}
          {groups.length === 0 && <tr><td colSpan={8} className="muted pad">{t('noOrders')}</td></tr>}
        </tbody>
      </table>
    </div>
    <p className="small muted">{t('mpOrdersHelp')}</p>
  </>);
}

// ---------------------------------------------------------------- listing sheets
function Listing({ cfg, counters, onMsg }: { cfg: Cfg; counters: { id: string; branch_id: string }[]; onMsg: (m: string) => void }) {
  const { t } = useSession();
  const [onlyStock, setOnlyStock] = useState(true);
  const [onlyWeb, setOnlyWeb] = useState(false);
  const [busy, setBusy] = useState(false);
  const branchId = counters.find((c) => c.id === cfg.counter_id)?.branch_id ?? counters[0]?.branch_id;

  async function data() {
    const [cat, bal, prod, ph, m] = await Promise.all([
      fetchAll<CatalogueRow>((a, z) => supabase.from('catalogue').select('*').eq('is_active', true).order('product_name').order('sku').range(a, z)),
      fetchAll<{ variant_id: string; qty: number }>((a, z) => supabase.from('stock_balance').select('variant_id,qty').eq('branch_id', branchId).order('variant_id').range(a, z)),
      fetchAll<{ id: string; description: string | null; web_description: string | null; web_visible: boolean }>((a, z) => supabase.from('product').select('id,description,web_description,web_visible').order('id').range(a, z)),
      fetchAll<{ product_id: string; colour_id: string | null; path: string; sort_order: number; variant_ids: string[] | null }>((a, z) => supabase.from('product_photo').select('product_id,colour_id,path,sort_order,variant_ids').eq('kind', 'photo').order('sort_order').range(a, z)),
      loadMasters(),
    ]);
    const rules = new Map(m.rules.map((r) => [r.id, r]));
    const stock = new Map(bal.data.map((b) => [b.variant_id, b.qty]));
    const pr = new Map(prod.data.map((p) => [p.id, p]));
    return { rows: cat.data.filter((r) => (!onlyStock || (stock.get(r.variant_id) ?? 0) > cfg.stock_buffer) && (!onlyWeb || pr.get(r.product_id)?.web_visible)),
      stock, pr, photos: ph.data, rules };
  }
  async function listing(c: Channel) {
    setBusy(true);
    try {
      const { rows, stock, pr, photos, rules } = await data();
      const b = (v: string) => ({ value: v, fontWeight: 'bold' as const });
      const head = ['SKU', 'Group ID', 'Title', 'Brand', 'Category', 'Colour', 'Size', 'MRP', 'Selling price', 'GST %', 'HSN', 'Stock', 'Description', 'Barcode', 'Image 1', 'Image 2', 'Image 3', 'Image 4'];
      const body = rows.map((r) => {
        const p = pr.get(r.product_id);
        const fits = photos.filter((x) => x.product_id === r.product_id && (!x.colour_id || x.colour_id === r.colour_id));
        const own = fits.filter((x) => x.variant_ids?.includes(r.variant_id));
        const imgs = (own.length ? own : fits.filter((x) => !x.variant_ids)).slice(0, 4).map((x) => shopImageUrl(x.path));
        const sell = mpPrice(r.price_paise, r.mrp_paise, cfg.channels[c].markup_pct);
        const rule = r.tax_rule_id ? rules.get(r.tax_rule_id) : undefined;
        return [r.sku, r.product_id.slice(0, 8), [r.brand, r.product_name, r.colour].filter(Boolean).join(' '), r.brand ?? 'Generic', r.category, r.colour ?? '', r.size,
          r.mrp_paise / 100, sell / 100, rule ? gstForPiece(sell, rule).rate : '', r.hsn_code ?? '',
          listQty(stock.get(r.variant_id) ?? 0, cfg.stock_buffer), p?.web_description || p?.description || '', r.barcode, ...[0, 1, 2, 3].map((i) => imgs[i] ?? '')];
      });
      await writeExcelFile([{ sheet: `${CHANNEL_NAME[c]} listing`, data: [head.map(b), ...body] }]).toFile(`SLN-${CHANNEL_NAME[c]}-listing-${today()}.xlsx`);
      onMsg(`${rows.length} ${t('items')}`);
    } catch (e) { onMsg((e as Error).message); }
    setBusy(false);
  }
  async function stockSheet(c: Channel) {
    setBusy(true);
    try {
      const { rows, stock } = await data();
      const head = c === 'amazon' ? ['sku', 'quantity'] : c === 'flipkart' ? ['Seller SKU Id', 'Inventory'] : ['SKU', 'Stock'];
      await writeExcelFile([{ sheet: 'Stock', data: [head.map((v) => ({ value: v, fontWeight: 'bold' as const })), ...rows.map((r) => [r.sku, listQty(stock.get(r.variant_id) ?? 0, cfg.stock_buffer)])] }])
        .toFile(`SLN-${CHANNEL_NAME[c]}-stock-${today()}.xlsx`);
      onMsg(`${rows.length} ${t('items')}`);
    } catch (e) { onMsg((e as Error).message); }
    setBusy(false);
  }

  return (<>
    <div className="card">
      <label className="inline small"><input type="checkbox" checked={onlyStock} onChange={(e) => setOnlyStock(e.target.checked)} style={{ width: 'auto' }} /> {t('onlyInStock')}</label>
      <label className="inline small"><input type="checkbox" checked={onlyWeb} onChange={(e) => setOnlyWeb(e.target.checked)} style={{ width: 'auto' }} /> {t('onlyOnWebsite')}</label>
      <p className="small muted">{t('mpStockRule').replace('{n}', String(cfg.stock_buffer))}</p>
    </div>
    {CHANNELS.filter((c) => cfg.channels[c]?.on).map((c) => (
      <div className="card" key={c}>
        <div className="row between wrap"><h3>{CHANNEL_NAME[c]}</h3><a className="small" href={SELLER_LINKS[c]} target="_blank" rel="noreferrer">{t('openSellerPanel')} ↗</a></div>
        <p className="small muted">{t('priceRule').replace('{p}', String(cfg.channels[c].markup_pct))}</p>
        <div className="row gap wrap">
          <button className="btn" disabled={busy} onClick={() => listing(c)}>⬇ {t('listingSheet')}</button>
          <button className="btn" disabled={busy} onClick={() => stockSheet(c)}>⬇ {t('stockSheet')}</button>
        </div>
        <p className="small muted">{t(`mpHowList_${c}` as never)}</p>
      </div>
    ))}
  </>);
}

// ---------------------------------------------------------------- money from marketplaces
function Money({ cfg, onMsg, reload }: { cfg: Cfg; onMsg: (m: string) => void; reload: () => Promise<void> }) {
  const { t } = useSession();
  const on = CHANNELS.filter((c) => cfg.channels[c]?.on);
  const [f, setF] = useState({ channel: (on[0] ?? 'meesho') as Channel, vdate: today(), received: '', fees: '', fee_gst: '', tcs: '', tds: '', note: '' });
  const [busy, setBusy] = useState(false);
  const p = (s: string) => (s.trim() ? toPaise(s) : 0);
  const total = p(f.received) + p(f.fees) + p(f.fee_gst) + p(f.tcs) + p(f.tds);
  async function save() {
    setBusy(true);
    const { data, error } = await supabase.rpc('record_mp_settlement', { p: { channel: f.channel, vdate: f.vdate, received: p(f.received), fees: p(f.fees),
      fee_gst: p(f.fee_gst), tcs: p(f.tcs), tds: p(f.tds), note: f.note } });
    setBusy(false);
    if (error) return onMsg(error.message);
    onMsg(`${t('saved')} ${(data as { voucher_no: string }).voucher_no}`);
    setF({ ...f, received: '', fees: '', fee_gst: '', tcs: '', tds: '', note: '' }); await reload();
  }
  const fld = (k: 'received' | 'fees' | 'fee_gst' | 'tcs' | 'tds', label: string) =>
    <label>{label}<input inputMode="decimal" value={f[k]} placeholder="0" onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>;
  return (
    <div className="card">
      <h3>{t('recordPayout')}</h3>
      <div className="grid2">
        <label>{t('marketplace')}<select value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value as Channel })}>{CHANNELS.map((c) => <option key={c} value={c}>{CHANNEL_NAME[c]}</option>)}</select></label>
        <label>{t('date')}<input type="date" value={f.vdate} onChange={(e) => setF({ ...f, vdate: e.target.value })} /></label>
        {fld('received', t('cameToBank'))}
        {fld('fees', t('mpFees'))}
        {fld('fee_gst', t('gstOnFees'))}
        {fld('tcs', t('tcsCut'))}
        {fld('tds', t('tdsCut'))}
        <label>{t('noteOptional')}<input value={f.note} placeholder="Payment 12–18 Dec" onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      </div>
      <p><b>{t('ordersSettled')}: {rs(total)}</b></p>
      <button className="btn primary" disabled={busy || total <= 0} onClick={save}>{t('save')}</button>
      <p className="small muted">{t('payoutHelp')}</p>
    </div>
  );
}

// ---------------------------------------------------------------- setup
function Setup({ cfg, counters, staff, onSaved, onMsg }: {
  cfg: Cfg; counters: { id: string; name: string; branch: { name: string } | null }[]; staff: { id: string; name: string }[];
  onSaved: (c: Cfg) => void; onMsg: (m: string) => void;
}) {
  const { t } = useSession();
  const [c, setC] = useState<Cfg>(cfg);
  const setCh = (k: Channel, p: Partial<ChCfg>) => setC({ ...c, channels: { ...c.channels, [k]: { ...c.channels[k], ...p } } });
  async function save() {
    for (const k of CHANNELS) {
      const g = c.channels[k].eco_gstin.trim();
      if (g && !/^[0-9]{2}[A-Z0-9]{13}$/.test(g)) return onMsg(`${CHANNEL_NAME[k]}: ${t('gstinLooksWrong')}`);
    }
    const { error } = await supabase.from('setting').update({ value: c }).eq('key', 'marketplace');
    if (error) onMsg(error.message); else onSaved(c);
  }
  return (<>
    {CHANNELS.map((k) => (
      <div className="card" key={k}>
        <div className="row between wrap">
          <label className="inline"><input type="checkbox" checked={c.channels[k].on} onChange={(e) => setCh(k, { on: e.target.checked })} style={{ width: 'auto' }} /> <b>{CHANNEL_NAME[k]}</b></label>
          <a className="small" href={SELLER_LINKS[k]} target="_blank" rel="noreferrer">{t('openSellerPanel')} ↗</a>
        </div>
        {c.channels[k].on && <div className="grid2">
          <label>{t('markupPct')}<input inputMode="decimal" value={c.channels[k].markup_pct} onChange={(e) => setCh(k, { markup_pct: Math.max(0, Number(e.target.value) || 0) })} /></label>
          <label>{t('ecoGstin')}<input value={c.channels[k].eco_gstin} placeholder="33AA…" onChange={(e) => setCh(k, { eco_gstin: e.target.value.toUpperCase() })} /></label>
        </div>}
        <p className="small muted">{t(`mpAbout_${k}` as never)}</p>
      </div>
    ))}
    <div className="card">
      <div className="grid2">
        <label>{t('keepBack')}<input inputMode="numeric" value={c.stock_buffer} onChange={(e) => setC({ ...c, stock_buffer: Math.max(0, parseInt(e.target.value, 10) || 0) })} /></label>
        <label>{t('billAtCounter')}<select value={c.counter_id ?? ''} onChange={(e) => setC({ ...c, counter_id: e.target.value || null })}><option value="">—</option>{counters.map((x) => <option key={x.id} value={x.id}>{x.branch?.name} · {x.name}</option>)}</select></label>
        <label>{t('defaultStaff')}<select value={c.staff_id ?? ''} onChange={(e) => setC({ ...c, staff_id: e.target.value || null })}><option value="">—</option>{staff.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      </div>
      <button className="btn primary" onClick={save}>{t('save')}</button>
      <p className="small muted">{t('mpSetupHelp')}</p>
    </div>
  </>);
}
