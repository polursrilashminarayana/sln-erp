import { useEffect, useMemo, useState } from 'react';
import writeExcelFile from 'write-excel-file/browser';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { rs } from '../lib/gst';
import { inDate } from '../lib/format';
import BarChart from '../components/BarChart';
import { REPORTS, SECTIONS, colLabel, excelValue, presetRange, sortRows, totals, type Col, type ReportDef } from '../lib/reports';

type Row = Record<string, unknown>;
const PRESETS = ['today', 'yesterday', 'week', 'month', 'last_month', 'fy'] as const;

export default function Reports() {
  const { t, lang } = useSession();
  const L = lang === 'ta' ? 'ta' : 'en';
  const [key, setKey] = useState(() => localStorage.getItem('sln.report') ?? 'sales_day');
  const [range, setRange] = useState(presetRange('month'));
  const [rows, setRows] = useState<Row[] | null>(null);
  const [sort, setSort] = useState<{ k: string; dir: 1 | -1 } | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const def = REPORTS.find((r) => r.key === key) ?? REPORTS[0];

  async function run() {
    setBusy(true); setErr(''); setRows(null);
    const { data, error } = await supabase.rpc('report', { p_name: def.key, p_from: range.from, p_to: range.to });
    setBusy(false);
    if (error) setErr(error.message); else setRows((data as Row[]) ?? []);
  }
  useEffect(() => { localStorage.setItem('sln.report', key); setSort(null); setQ(''); void run(); }, [key, range.from, range.to]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => {
    let r = rows ?? [];
    if (q.trim()) { const s = q.toLowerCase(); r = r.filter((x) => Object.values(x).some((v) => String(v ?? '').toLowerCase().includes(s))); }
    return sort ? sortRows(r, sort.k, sort.dir) : r;
  }, [rows, sort, q]);
  const tot = useMemo(() => totals(shown, def.cols), [shown, def]);

  async function excel() {
    const bold = (v: string) => ({ value: v, fontWeight: 'bold' as const });
    const head = def.cols.map((c) => bold(colLabel(c.k, 'en')));
    const body = shown.map((r) => def.cols.map((c) => ({ value: excelValue(r[c.k], c.type), ...(c.type === 'money' ? { format: '#,##0.00' } : {}) })));
    const totalRow = def.cols.map((c, i) => (i === 0 ? bold('Total') : c.total ? { value: excelValue(tot[c.k], c.type), fontWeight: 'bold' as const, ...(c.type === 'money' ? { format: '#,##0.00' } : {}) } : null));
    const title = [[bold(`${def.en} · ${inDate(range.from)} to ${inDate(range.to)}`)], []];
    await writeExcelFile([{ sheet: def.en.slice(0, 30), data: [...title, head, ...body, ...(def.cols.some((c) => c.total) ? [totalRow] : [])],
      columns: def.cols.map((c) => ({ width: c.type === 'text' ? 22 : 14 })) }] as never).toFile(`${def.key}_${range.from}_${range.to}.xlsx`);
  }

  const chartBars = def.chart && rows ? (sort ? sortRows(rows, def.chart.x, 1) : rows).slice(0, 40).map((r) => ({
    label: shortLabel(String(r[def.chart!.x] ?? '')), hint: String(r[def.chart!.x] ?? ''), value: Number(r[def.chart!.y]) || 0,
  })) : [];
  const yCol = def.cols.find((c) => c.k === def.chart?.y);

  return (
    <section className="reports">
      <h1>{t('reports')}</h1>
      <div className="rep-layout">
        <nav className="rep-list card no-print">
          {SECTIONS.map((s) => (
            <div key={s.key}>
              <h4>{s[L]}</h4>
              {REPORTS.filter((r) => r.section === s.key).map((r) => (
                <button key={r.key} className={r.key === key ? 'on' : ''} onClick={() => setKey(r.key)}>{r[L]}</button>
              ))}
            </div>
          ))}
        </nav>
        <div className="rep-main">
          <div className="card">
            <div className="row gap wrap rep-head">
              <h2 className="grow">{def[L]}</h2>
              <button className="btn ghost no-print" onClick={excel} disabled={!rows?.length}>⬇ Excel</button>
              <button className="btn ghost no-print" onClick={() => window.print()} disabled={!rows?.length}>🖨 {t('printPdf')}</button>
            </div>
            {def.usesDates !== false ? (
              <div className="row gap wrap no-print">
                {PRESETS.map((p) => <button key={p} className={sameRange(range, presetRange(p)) ? 'chip on' : 'chip'} onClick={() => setRange(presetRange(p))}>{t(`rng_${p}` as never)}</button>)}
                <label className="small">{t('from')} <input type="date" value={range.from} max={range.to} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} /></label>
                <label className="small">{t('to')} <input type="date" value={range.to} min={range.from} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} /></label>
              </div>
            ) : <p className="small muted">{t('asOfNow')}</p>}
            <p className="print-only small">{def.en} · {def.usesDates !== false ? `${inDate(range.from)} – ${inDate(range.to)}` : t('asOfNow')} · Sri Lashmi Narayana Silks &amp; Readymades</p>
            {def.help && <p className="small muted">{def.help}</p>}
            {chartBars.length > 1 && yCol && <BarChart bars={chartBars} ariaLabel={def.en} format={(v) => fmt(v, yCol)} />}
          </div>
          <div className="row gap no-print">
            <input className="grow" placeholder={t('filterRows')} value={q} onChange={(e) => setQ(e.target.value)} />
            <span className="small muted">{rows ? `${shown.length} ${t('rows')}` : ''}</span>
          </div>
          {err && <p className="bad-text">{err}</p>}
          <div className="card flush rep-table">
            {busy && <p className="muted pad">{t('loading')}</p>}
            {rows && (
              <table className="list">
                <thead><tr>{def.cols.map((c) => (
                  <th key={c.k} className={c.type === 'text' || c.type === 'date' ? '' : 'num'} onClick={() => setSort({ k: c.k, dir: sort?.k === c.k && sort.dir === -1 ? 1 : -1 })}>
                    {colLabel(c.k, L)}{sort?.k === c.k ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}</th>))}</tr></thead>
                <tbody>
                  {shown.slice(0, 2000).map((r, i) => <tr key={i}>{def.cols.map((c) => <td key={c.k} className={c.type === 'text' || c.type === 'date' ? '' : 'num'}>{fmt(r[c.k], c)}</td>)}</tr>)}
                  {shown.length === 0 && <tr><td colSpan={def.cols.length} className="muted pad">{t('noRows')}</td></tr>}
                </tbody>
                {def.cols.some((c) => c.total) && shown.length > 1 && (
                  <tfoot><tr>{def.cols.map((c, i) => <td key={c.k} className={c.type === 'text' || c.type === 'date' ? '' : 'num'}><b>{i === 0 ? t('total') : c.total ? fmt(tot[c.k], c) : ''}</b></td>)}</tr></tfoot>
                )}
              </table>
            )}
            {shown.length > 2000 && <p className="small muted pad">{t('first2000')}</p>}
          </div>
        </div>
      </div>
    </section>
  );
}

function fmt(v: unknown, c: Col): string {
  if (v == null || v === '') return '—';
  switch (c.type) {
    case 'money': return rs(Number(v));
    case 'num': return Number(v).toLocaleString('en-IN');
    case 'pct': return `${Number(v).toLocaleString('en-IN')}%`;
    case 'date': return inDate(String(v).slice(0, 10));
    case 'stars': return '★'.repeat(Number(v)) + '☆'.repeat(5 - Number(v));
    default: return String(v);
  }
}
const sameRange = (a: { from: string; to: string }, b: { from: string; to: string }) => a.from === b.from && a.to === b.to;
function shortLabel(s: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s.slice(8);
  if (/^\d{4}-\d{2}$/.test(s)) return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+s.slice(5) - 1];
  return s.length > 10 ? `${s.slice(0, 9)}…` : s.trim();
}
export type { ReportDef };
