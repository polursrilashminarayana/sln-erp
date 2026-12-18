import { Fragment, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fetchAll } from '../lib/fetchAll';
import { useSession } from '../lib/session';
import type { CatalogueRow } from '../lib/catalogue';
import { inDateTime } from '../lib/format';
import ItemPicker from '../components/ItemPicker';

interface Branch { id: string; code: string; name: string; is_active: boolean }
interface TLine { id: number; variant_id: string; qty: number; received_qty: number | null }
interface Transfer {
  id: string; doc_no: string; from_branch: string; to_branch: string; status: 'sent' | 'received' | 'cancelled'; note: string | null;
  pieces: number; received_pieces: number | null; sent_at: string; received_at: string | null; stock_transfer_line: TLine[];
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export default function Transfers() {
  const { t, isOwner, session } = useSession();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [items, setItems] = useState<CatalogueRow[]>([]);
  const [bal, setBal] = useState<{ variant_id: string; branch_id: string; qty: number }[]>([]);
  const [list, setList] = useState<Transfer[]>([]);
  const [here, setHere] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [lines, setLines] = useState<{ variant_id: string; qty: number }[]>([]);
  const [note, setNote] = useState('');
  const [tab, setTab] = useState<'way' | 'all'>('way');
  const [open, setOpen] = useState<string | null>(null);
  const [got, setGot] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function load() {
    const [b, c, s, tr, wb] = await Promise.all([
      supabase.from('branch').select('id,code,name,is_active').order('created_at'),
      fetchAll<CatalogueRow>((a, z) => supabase.from('catalogue').select('*').eq('is_active', true).order('variant_id').range(a, z)),
      fetchAll<{ variant_id: string; branch_id: string; qty: number }>((a, z) => supabase.from('stock_balance').select('variant_id,branch_id,qty').order('variant_id').order('branch_id').range(a, z)),
      supabase.from('stock_transfer').select('*,stock_transfer_line(*)').order('sent_at', { ascending: false }).limit(200),
      supabase.rpc('work_branch'),
    ]);
    const bs = (b.data as Branch[]) ?? [];
    setBranches(bs); setItems(c.data); setBal(s.data); setList((tr.data as Transfer[]) ?? []);
    const h = (wb.data as string) ?? bs[0]?.id ?? '';
    setHere(h); setFrom((f) => f || h);
    setTo((x) => x || bs.find((y) => y.id !== h && y.is_active)?.id || '');
  }
  useEffect(() => { void load(); }, [session?.user.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const bName = (id: string) => branches.find((b) => b.id === id)?.name ?? '?';
  const item = useMemo(() => new Map(items.map((i) => [i.variant_id, i])), [items]);
  const stockAt = (variant: string, branch: string) => bal.find((x) => x.variant_id === variant && x.branch_id === branch)?.qty ?? 0;
  const activeOthers = branches.filter((b) => b.is_active && b.id !== from);
  const shown = list.filter((x) => tab === 'all' || x.status === 'sent');
  const pieces = lines.reduce((a, l) => a + l.qty, 0);

  function add(r: CatalogueRow) {
    const have = stockAt(r.variant_id, from);
    setLines((ls) => {
      const ex = ls.find((l) => l.variant_id === r.variant_id);
      if (ex) return ls.map((l) => (l === ex ? { ...l, qty: Math.min(have, l.qty + 1) } : l));
      if (have <= 0) { setMsg(`${r.sku}: ${t('noStockHere')}`); return ls; }
      return [...ls, { variant_id: r.variant_id, qty: 1 }];
    });
  }
  async function send() {
    if (!to || !lines.length) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('send_transfer', { p: { from_branch: from, to_branch: to, note, lines } });
    setBusy(false);
    if (error) return setMsg(error.message);
    const d = data as { id: string; doc_no: string; pieces: number };
    setMsg(`${t('sentQty')} ${d.doc_no} · ${d.pieces} ${t('pieces')}`);
    setLines([]); setNote(''); setTab('way'); setOpen(d.id); await load();
  }
  async function receive(x: Transfer) {
    setBusy(true);
    const { data, error } = await supabase.rpc('receive_transfer', { p: { id: x.id, lines: x.stock_transfer_line.map((l) => ({ variant_id: l.variant_id, qty: got[`${x.id}|${l.variant_id}`] ?? l.qty })) } });
    setBusy(false);
    if (error) return setMsg(error.message);
    const d = data as { received: number; short: number };
    setMsg(`${t('received')} ${d.received}${d.short ? ` · ${t('short')} ${d.short}` : ''}`); setGot({}); void load();
  }
  async function cancel(x: Transfer) {
    if (!confirm(`${t('cancelTransfer')} ${x.doc_no}?`)) return;
    const { error } = await supabase.rpc('cancel_transfer', { p_id: x.id });
    setMsg(error ? error.message : t('saved')); void load();
  }
  function slip(x: Transfer) {
    const rows = x.stock_transfer_line.map((l) => { const i = item.get(l.variant_id);
      return `<tr><td>${esc(i?.sku ?? '')}</td><td>${esc([i?.brand, i?.product_name, i?.size, i?.colour].filter(Boolean).join(' '))}</td><td style="text-align:right">${l.qty}</td><td style="text-align:right">${l.received_qty ?? ''}</td></tr>`; }).join('');
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(`<!doctype html><title>${esc(x.doc_no)}</title><style>body{font:14px system-ui;margin:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:4px 6px}h2{margin:0}</style>
      <h2>Sri Lashmi Narayana Silks &amp; Readymades</h2><p><b>Stock transfer ${esc(x.doc_no)}</b> · ${esc(inDateTime(x.sent_at))}<br>From <b>${esc(bName(x.from_branch))}</b> to <b>${esc(bName(x.to_branch))}</b>${x.note ? `<br>${esc(x.note)}` : ''}</p>
      <table><tr><th>SKU</th><th>Item</th><th>Sent</th><th>Received</th></tr>${rows}<tr><th colspan="2" style="text-align:right">Pieces</th><th style="text-align:right">${x.pieces}</th><th style="text-align:right">${x.received_pieces ?? ''}</th></tr></table>
      <p style="margin-top:40px">Sent by ____________________ &nbsp;&nbsp; Received by ____________________</p><script>print()</script>`);
    w.document.close();
  }

  if (branches.filter((b) => b.is_active).length < 2) {
    return <section><h1>{t('transfers')}</h1><div className="card"><p>{t('needTwoBranches')}</p><a className="btn" href="#/branches">{t('branches')}</a></div></section>;
  }

  return (
    <section>
      <h1>{t('transfers')}</h1>
      <div className="card">
        <h3>{t('newTransfer')}</h3>
        <div className="row gap wrap">
          <label className="inline">{t('from')}
            {isOwner ? <select value={from} onChange={(e) => { setFrom(e.target.value); setLines([]); if (e.target.value === to) setTo(''); }} style={{ width: 'auto' }}>
              {branches.filter((b) => b.is_active).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select> : <b> {bName(here)}</b>}
          </label>
          <span>→</span>
          <label className="inline">{t('to')}
            <select value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 'auto' }}>
              <option value="">—</option>{activeOthers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
          </label>
        </div>
        <ItemPicker rows={items} onPick={add} />
        {lines.length > 0 && (
          <table className="list">
            <thead><tr><th>SKU</th><th>{t('item')}</th><th className="num">{t('inStockHere')}</th><th className="num">{t('qty')}</th><th /></tr></thead>
            <tbody>{lines.map((l) => { const i = item.get(l.variant_id)!; const have = stockAt(l.variant_id, from);
              return <tr key={l.variant_id}><td className="mono">{i.sku}</td><td>{[i.brand, i.product_name, i.size, i.colour].filter(Boolean).join(' · ')}</td>
                <td className="num">{have}</td>
                <td className="num"><input type="number" min={1} max={have} value={l.qty} style={{ width: 70 }}
                  onChange={(e) => setLines(lines.map((x) => (x === l ? { ...x, qty: Math.max(1, Math.min(have, parseInt(e.target.value, 10) || 1)) } : x)))} /></td>
                <td><button className="btn ghost mini" onClick={() => setLines(lines.filter((x) => x !== l))}>✕</button></td></tr>; })}</tbody>
          </table>
        )}
        <div className="row gap wrap">
          <input className="grow" placeholder={t('noteOptional')} value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="btn primary" disabled={busy || !to || !lines.length} onClick={send}>⇄ {t('send')} {pieces > 0 ? `${pieces} ${t('pieces')}` : ''}</button>
        </div>
      </div>

      <div className="tabs">
        <button className={tab === 'way' ? 'tab on' : 'tab'} onClick={() => setTab('way')}>{t('tr_sent')} ({list.filter((x) => x.status === 'sent').length})</button>
        <button className={tab === 'all' ? 'tab on' : 'tab'} onClick={() => setTab('all')}>{t('all')}</button>
      </div>
      <span className="msg">{msg}</span>
      <div className="card flush">
        <table className="list">
          <tbody>
            {shown.map((x) => (<Fragment key={x.id}>
              <tr className={`click ${open === x.id ? 'sel' : ''}`} onClick={() => setOpen(open === x.id ? null : x.id)}>
                <td><b className="mono">{x.doc_no}</b><div className="small muted">{inDateTime(x.sent_at)}</div></td>
                <td>{bName(x.from_branch)} → {bName(x.to_branch)}{x.note && <div className="small muted">{x.note}</div>}</td>
                <td className="num">{x.pieces} {t('pieces')}{x.received_pieces != null && x.received_pieces < x.pieces && <div className="small bad-text">{t('short')} {x.pieces - x.received_pieces}</div>}</td>
                <td><span className={`pill ${x.status === 'sent' ? 'warn' : ''}`}>{t(`tr_${x.status}` as never)}</span></td>
              </tr>
              {open === x.id && (
                <tr><td colSpan={4}>
                  <table className="list small"><thead><tr><th>SKU</th><th>{t('item')}</th><th className="num">{t('sentQty')}</th><th className="num">{t('received')}</th></tr></thead>
                    <tbody>{x.stock_transfer_line.map((l) => { const i = item.get(l.variant_id); const k = `${x.id}|${l.variant_id}`;
                      return <tr key={l.id}><td className="mono">{i?.sku}</td><td>{[i?.product_name, i?.size, i?.colour].filter(Boolean).join(' · ')}</td><td className="num">{l.qty}</td>
                        <td className="num">{x.status === 'sent'
                          ? <input type="number" min={0} max={l.qty} value={got[k] ?? l.qty} style={{ width: 70 }} onChange={(e) => setGot({ ...got, [k]: Math.max(0, Math.min(l.qty, parseInt(e.target.value, 10) || 0)) })} />
                          : (l.received_qty ?? '—')}</td></tr>; })}</tbody></table>
                  <div className="row gap wrap">
                    {x.status === 'sent' && (isOwner || here === x.to_branch) && <button className="btn primary" disabled={busy} onClick={() => receive(x)}>✓ {t('receiveGoods')}</button>}
                    {x.status === 'sent' && (isOwner || here === x.from_branch) && <button className="btn ghost danger" disabled={busy} onClick={() => cancel(x)}>{t('cancelTransfer')}</button>}
                    <button className="btn ghost" onClick={() => slip(x)}>🖨 {t('printSlip')}</button>
                  </div>
                </td></tr>
              )}
            </Fragment>))}
            {shown.length === 0 && <tr><td className="muted pad">{t('nothingYet')}</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="small muted">{t('transferHelp')}</p>
    </section>
  );
}
