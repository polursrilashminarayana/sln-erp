import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { fetchAll } from '../lib/fetchAll';
import { rs, toPaise } from '../lib/gst';
import { inDate } from '../lib/format';
import { autoMatch, drcr, groupDocs, parseBankCsv, profitLoss, runningBalance, type BankEntry, type Entry, type LedgerTotal } from '../lib/accounts';

interface Ledger { id: string; name: string; opening_balance: number; system_key: string | null; supplier_id: string | null; group_id: string; is_active: boolean; group: { name: string; nature: string } | null }
interface Group { id: string; name: string; nature: string }
interface FY { label: string; start_date: string; end_date: string }
type Tab = 'day' | 'ledger' | 'tb' | 'pl' | 'journal' | 'ledgers' | 'bank';

const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const monthStart = () => today().slice(0, 8) + '01';
const getEntries = (from: string, to: string, ledger?: string) => fetchAll<Entry>((a, b) => {
  let q = supabase.from('ledger_entry').select('*').gte('entry_date', from).lte('entry_date', to);
  if (ledger) q = q.eq('ledger_id', ledger);
  return q.order('entry_date').order('doc_no').order('source_id').order('ledger_id').range(a, b);
});

export default function Books() {
  const { t } = useSession();
  const [tab, setTab] = useState<Tab>('day');
  const [ledgers, setLedgers] = useState<Ledger[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [fy, setFy] = useState<FY | null>(null);
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [msg, setMsg] = useState('');

  async function loadLedgers() {
    const [l, g, f] = await Promise.all([
      supabase.from('ledger').select('*, group:ledger_group(name,nature)').order('name'),
      supabase.from('ledger_group').select('*').order('sort'),
      supabase.from('financial_year').select('label,start_date,end_date').eq('is_current', true).single(),
    ]);
    setLedgers((l.data as unknown as Ledger[]) ?? []); setGroups((g.data as Group[]) ?? []); setFy(f.data as FY);
  }
  useEffect(() => { void loadLedgers(); }, []);
  const name = (id: string) => ledgers.find((l) => l.id === id)?.name ?? '—';

  const tabs: [Tab, string][] = [['day', t('dayBook')], ['ledger', t('ledgerBook')], ['tb', t('trialBalance')], ['pl', t('profitLoss')],
    ['journal', t('journalEntry')], ['ledgers', t('ledgers')], ['bank', t('bankReco')]];

  return (
    <section>
      <h1>{t('books')}</h1>
      <div className="tabs">{tabs.map(([k, l]) => <button key={k} className={tab === k ? 'tab on' : 'tab'} onClick={() => {
        setTab(k); setMsg('');
        if (k === 'pl' || k === 'tb') { setFrom(fy?.start_date ?? monthStart()); setTo(today()); }
      }}>{l}</button>)}</div>
      {['day', 'ledger', 'pl', 'tb', 'bank'].includes(tab) && (
        <div className="row wrap filters">
          {tab !== 'tb' && <label className="inline">{t('from')} <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 'auto' }} /></label>}
          <label className="inline">{tab === 'tb' ? t('asOn') : t('to')} <input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 'auto' }} /></label>
          {tab !== 'tb' && <>
            <button className="btn mini" onClick={() => { setFrom(today()); setTo(today()); }}>{t('todayDate')}</button>
            <button className="btn mini" onClick={() => { setFrom(monthStart()); setTo(today()); }}>{t('thisMonth')}</button>
            {fy && <button className="btn mini" onClick={() => { setFrom(fy.start_date); setTo(today()); }}>{t('thisYear')}</button>}</>}
        </div>
      )}
      {msg && <p className="msg">{msg}</p>}
      {tab === 'day' && <DayBook from={from} to={to} name={name} />}
      {tab === 'ledger' && <LedgerBook from={from} to={to} ledgers={ledgers} />}
      {tab === 'tb' && fy && <TrialBalance fyStart={fy.start_date} to={to} />}
      {tab === 'pl' && <PL from={from} to={to} />}
      {tab === 'journal' && <Journal ledgers={ledgers} onSaved={(m) => setMsg(m)} />}
      {tab === 'ledgers' && <LedgerSetup ledgers={ledgers} groups={groups} reload={loadLedgers} setMsg={setMsg} />}
      {tab === 'bank' && <BankReco from={from} to={to} />}
    </section>
  );
}

function DayBook({ from, to, name }: { from: string; to: string; name: (id: string) => string }) {
  const { t } = useSession();
  const [entries, setEntries] = useState<Entry[] | null>(null);
  useEffect(() => { setEntries(null); getEntries(from, to).then((r) => setEntries(r.data)); }, [from, to]);
  if (!entries) return <p className="muted">{t('loading')}</p>;
  const docs = groupDocs(entries);
  const dr = entries.filter((e) => e.amount > 0).reduce((a, e) => a + e.amount, 0);
  return (
    <div className="card flush">
      <p className="pad small muted">{docs.length} {t('entries')} · {t('debitTotal')} {rs(dr)} = {t('creditTotal')} {rs(dr)}</p>
      <table className="list">
        <thead><tr><th>{t('date')}</th><th>{t('doc')}</th><th>{t('ledgerBook')}</th><th className="num">Dr</th><th className="num">Cr</th></tr></thead>
        <tbody>
          {docs.map((d) => d.lines.sort((a, b) => b.amount - a.amount).map((l, i) => (
            <tr key={d.key + i} className={i === 0 ? 'doc-first' : ''}>
              <td className="nowrap small">{i === 0 ? inDate(d.date) : ''}</td>
              <td className="small">{i === 0 && <><b className="mono">{d.doc_no}</b><div className="muted">{d.narration}</div></>}</td>
              <td className={l.amount < 0 ? 'indent' : ''}>{name(l.ledger_id)}</td>
              <td className="num">{l.amount > 0 ? rs(l.amount) : ''}</td><td className="num">{l.amount < 0 ? rs(-l.amount) : ''}</td>
            </tr>
          )))}
          {docs.length === 0 && <tr><td colSpan={5} className="muted pad">{t('nothingYet')}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function LedgerBook({ from, to, ledgers }: { from: string; to: string; ledgers: Ledger[] }) {
  const { t } = useSession();
  const [id, setId] = useState(() => ledgers.find((l) => l.system_key === 'cash')?.id ?? '');
  const [opening, setOpening] = useState(0);
  const [rows, setRows] = useState<(Entry & { balance: number })[]>([]);
  useEffect(() => { if (!id && ledgers.length) setId(ledgers.find((l) => l.system_key === 'cash')?.id ?? ledgers[0].id); }, [ledgers, id]);
  useEffect(() => {
    if (!id) return;
    (async () => {
      const { data } = await supabase.rpc('ledger_totals', { p_from: from, p_to: to });
      const row = ((data as LedgerTotal[]) ?? []).find((r) => r.ledger_id === id);
      const op = row?.opening ?? 0;
      const { data: es } = await getEntries(from, to, id);
      setOpening(op); setRows(runningBalance(op, es));
    })();
  }, [id, from, to]);
  const sys = (k: string) => ledgers.find((l) => l.system_key === k)?.id ?? '';
  return (
    <div className="card">
      <div className="row wrap">
        <select value={id} onChange={(e) => setId(e.target.value)} style={{ width: 'auto', minWidth: 260 }}>
          {ledgers.map((l) => <option key={l.id} value={l.id}>{l.name} · {l.group?.name}</option>)}
        </select>
        <button className="btn mini" onClick={() => setId(sys('cash'))}>{t('cashBook')}</button>
        <button className="btn mini" onClick={() => setId(sys('bank'))}>{t('bankBook')}</button>
      </div>
      <table className="list">
        <thead><tr><th>{t('date')}</th><th>{t('doc')}</th><th>{t('what')}</th><th className="num">Dr</th><th className="num">Cr</th><th className="num">{t('balance')}</th></tr></thead>
        <tbody>
          <tr><td /><td /><td className="muted">{t('openingBalance')}</td><td /><td /><td className="num"><b>{drcr(opening)}</b></td></tr>
          {rows.map((r, i) => (
            <tr key={i}><td className="nowrap small">{inDate(r.entry_date)}</td><td className="mono small">{r.doc_no}</td><td className="small">{r.narration}</td>
              <td className="num">{r.amount > 0 ? rs(r.amount) : ''}</td><td className="num">{r.amount < 0 ? rs(-r.amount) : ''}</td><td className="num"><b>{drcr(r.balance)}</b></td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TrialBalance({ fyStart, to }: { fyStart: string; to: string }) {
  const { t } = useSession();
  const [rows, setRows] = useState<LedgerTotal[]>([]);
  useEffect(() => { supabase.rpc('ledger_totals', { p_from: fyStart, p_to: to }).then(({ data }) => setRows(((data as LedgerTotal[]) ?? []).filter((r) => r.closing !== 0))); }, [fyStart, to]);
  const dr = rows.filter((r) => r.closing > 0).reduce((a, r) => a + r.closing, 0);
  const cr = rows.filter((r) => r.closing < 0).reduce((a, r) => a - r.closing, 0);
  let lastGroup = '';
  return (
    <div className="card flush">
      <table className="list">
        <thead><tr><th>{t('ledgerBook')}</th><th className="num">Dr</th><th className="num">Cr</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const head = r.group_name !== lastGroup; lastGroup = r.group_name;
            return [head && <tr key={r.group_name} className="group-row"><td colSpan={3}>{r.group_name}</td></tr>,
              <tr key={r.ledger_id}><td className="indent">{r.name}</td><td className="num">{r.closing > 0 ? rs(r.closing) : ''}</td><td className="num">{r.closing < 0 ? rs(-r.closing) : ''}</td></tr>];
          })}
          <tr className="tb-total"><td><b>{t('total')}</b> {dr === cr ? <span className="ok-text">✔ {t('balanced')}</span> : <span className="bad-text">{t('difference')} {rs(Math.abs(dr - cr))}</span>}</td>
            <td className="num"><b>{rs(dr)}</b></td><td className="num"><b>{rs(cr)}</b></td></tr>
        </tbody>
      </table>
    </div>
  );
}

function PL({ from, to }: { from: string; to: string }) {
  const { t } = useSession();
  const [rows, setRows] = useState<LedgerTotal[]>([]);
  const [stock, setStock] = useState({ opening_value: 0, closing_value: 0 });
  useEffect(() => {
    supabase.rpc('ledger_totals', { p_from: from, p_to: to }).then(({ data }) => setRows((data as LedgerTotal[]) ?? []));
    supabase.rpc('stock_value_summary').then(({ data }) => data && setStock(data as { opening_value: number; closing_value: number }));
  }, [from, to]);
  const p = useMemo(() => profitLoss(rows, stock.opening_value, stock.closing_value), [rows, stock]);
  const money = (v: number) => (v < 0 ? `(${rs(-v)})` : rs(v || 0));
  const line = (label: string, v: number, strong = false) => <div className={`tl ${strong ? 'net' : ''}`}><span>{label}</span><span>{money(v)}</span></div>;
  return (
    <div className="grid2">
      <div className="card totals">
        <h3>{t('trading')}</h3>
        {line(t('salesNet'), p.sales)}
        {line(`+ ${t('closingStock')}`, p.closingStock)}
        {line(`− ${t('openingStock')}`, p.openingStock)}
        {line(`− ${t('purchasesNet')}`, p.purchases)}
        {line(`− ${t('directExpenses')}`, p.directExpenses)}
        {line(t('grossProfit'), p.grossProfit, true)}
      </div>
      <div className="card totals">
        <h3>{t('profitLoss')}</h3>
        {line(t('grossProfit'), p.grossProfit)}
        {line(`+ ${t('otherIncome')}`, p.otherIncome)}
        {p.expenseLines.filter((l) => !['Purchase', 'Freight'].some((w) => l.name.startsWith(w))).map((l) =>
          <div key={l.name} className="tl small"><span>{l.amount < 0 ? '+' : '−'} {l.name}</span><span>{rs(Math.abs(l.amount))}</span></div>)}
        {line(p.netProfit >= 0 ? t('netProfit') : t('netLoss'), Math.abs(p.netProfit), true)}
      </div>
      <p className="small muted span2">{t('plNote')}</p>
    </div>
  );
}

function Journal({ ledgers, onSaved }: { ledgers: Ledger[]; onSaved: (m: string) => void }) {
  const { t } = useSession();
  const blank = () => ({ ledger_id: '', dr: '', cr: '' });
  const [vtype, setVtype] = useState('JOURNAL');
  const [date, setDate] = useState(today());
  const [narr, setNarr] = useState('');
  const [lines, setLines] = useState([blank(), blank()]);
  const amt = (l: { dr: string; cr: string }) => (l.dr ? toPaise(l.dr) : 0) - (l.cr ? toPaise(l.cr) : 0);
  const diff = lines.reduce((a, l) => a + (Number.isNaN(amt(l)) ? 0 : amt(l)), 0);
  async function save() {
    const ls = lines.filter((l) => l.ledger_id && amt(l) !== 0).map((l) => ({ ledger_id: l.ledger_id, amount: amt(l) }));
    const { data, error } = await supabase.rpc('save_voucher', { p: { vtype, vdate: date, narration: narr, lines: ls } });
    if (error) return onSaved(error.message);
    onSaved(`${t('saved')} ${(data as { voucher_no: string }).voucher_no}`); setLines([blank(), blank()]); setNarr('');
  }
  return (
    <div className="card">
      <div className="row wrap">
        <select value={vtype} onChange={(e) => setVtype(e.target.value)} style={{ width: 'auto' }}>
          <option value="JOURNAL">Journal</option><option value="PAYMENT">Payment</option><option value="RECEIPT">Receipt</option><option value="CONTRA">Contra (cash ↔ bank)</option></select>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={{ width: 'auto' }} />
        <input className="grow" placeholder={t('narration')} value={narr} onChange={(e) => setNarr(e.target.value)} />
      </div>
      <table className="list">
        <thead><tr><th>{t('ledgerBook')}</th><th className="num">Dr (₹)</th><th className="num">Cr (₹)</th></tr></thead>
        <tbody>{lines.map((l, i) => (
          <tr key={i}>
            <td><select value={l.ledger_id} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, ledger_id: e.target.value } : x)))}>
              <option value="">—</option>{ledgers.filter((x) => x.is_active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></td>
            <td className="num"><input className="price" inputMode="decimal" value={l.dr} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, dr: e.target.value, cr: '' } : x)))} /></td>
            <td className="num"><input className="price" inputMode="decimal" value={l.cr} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, cr: e.target.value, dr: '' } : x)))} /></td>
          </tr>))}</tbody>
      </table>
      <div className="row wrap">
        <button className="btn mini" onClick={() => setLines([...lines, blank()])}>+ {t('addLine')}</button>
        <span className={diff === 0 ? 'ok-text small' : 'bad-text small'}>{diff === 0 ? `✔ ${t('balanced')}` : `${t('difference')} ${drcr(diff)}`}</span>
        <div className="grow" />
        <button className="btn primary" disabled={diff !== 0} onClick={save}>{t('save')}</button>
      </div>
    </div>
  );
}

function LedgerSetup({ ledgers, groups, reload, setMsg }: { ledgers: Ledger[]; groups: Group[]; reload: () => Promise<void>; setMsg: (m: string) => void }) {
  const { t } = useSession();
  const [nm, setNm] = useState(''); const [gid, setGid] = useState('');
  async function run(p: PromiseLike<{ error: { message: string } | null }>) { const { error } = await p; setMsg(error ? error.message : t('saved')); await reload(); }
  return (
    <div className="card">
      <p className="small muted">{t('openingHelp')}</p>
      <form className="row wrap addrow" onSubmit={(e) => { e.preventDefault(); if (nm.trim() && gid) { void run(supabase.from('ledger').insert({ name: nm.trim(), group_id: gid })); setNm(''); } }}>
        <input value={nm} placeholder={t('newLedger')} onChange={(e) => setNm(e.target.value)} />
        <select value={gid} onChange={(e) => setGid(e.target.value)} style={{ width: 'auto' }}><option value="">{t('group')}…</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select>
        <button className="btn">+ {t('add')}</button>
      </form>
      <table className="list">
        <thead><tr><th>{t('name')}</th><th>{t('group')}</th><th className="num">{t('openingBalance')} (₹, Dr + / Cr −)</th></tr></thead>
        <tbody>{ledgers.map((l) => (
          <tr key={l.id}>
            <td>{l.system_key || l.supplier_id ? <b>{l.name}</b> : <input defaultValue={l.name} onBlur={(e) => e.target.value.trim() && e.target.value !== l.name && run(supabase.from('ledger').update({ name: e.target.value.trim() }).eq('id', l.id))} />}
              {l.supplier_id && <span className="muted small"> ({t('supplier')})</span>}</td>
            <td className="small">{l.group?.name}</td>
            <td className="num">{l.supplier_id ? <span className="muted small">{drcr(l.opening_balance)} · {t('setInSuppliers')}</span> :
              <input className="price" inputMode="decimal" defaultValue={l.opening_balance / 100} onBlur={(e) => {
                const v = toPaise(e.target.value.replace('-', '')) * (e.target.value.trim().startsWith('-') ? -1 : 1);
                if (!Number.isNaN(v) && v !== l.opening_balance) void run(supabase.from('ledger').update({ opening_balance: v }).eq('id', l.id));
              }} />}</td>
          </tr>))}</tbody>
      </table>
    </div>
  );
}

interface SLine { id: number; line_date: string; description: string | null; amount: number; ref: string | null; matched_key: string | null }

function BankReco({ from, to }: { from: string; to: string }) {
  const { t } = useSession();
  const [lines, setLines] = useState<SLine[]>([]);
  const [entries, setEntries] = useState<BankEntry[]>([]);
  const [msg, setMsg] = useState('');
  async function load() {
    const { data: bank } = await supabase.from('ledger').select('id').eq('system_key', 'bank').single();
    const [l, e] = await Promise.all([
      supabase.from('bank_statement_line').select('*').gte('line_date', from).lte('line_date', to).order('line_date'),
      bank ? getEntries(from, to, bank.id) : Promise.resolve({ data: [] as Entry[] }),
    ]);
    setLines((l.data as SLine[]) ?? []);
    setEntries(e.data.map((x) => ({ key: `${x.source_type}:${x.source_id}:${x.amount}`, entry_date: x.entry_date, amount: x.amount, doc_no: x.doc_no, narration: x.narration })));
  }
  useEffect(() => { void load(); }, [from, to]); // eslint-disable-line react-hooks/exhaustive-deps

  async function onFile(f: File) {
    const r = parseBankCsv(await f.text());
    if (r.problems.length && !r.lines.length) return setMsg(r.problems.join('; '));
    const { error } = await supabase.from('bank_statement_line').upsert(r.lines.map((x) => ({ ...x, description: x.description || null, ref: x.ref || null })),
      { onConflict: 'line_date,amount,description,ref', ignoreDuplicates: true });
    setMsg(error ? error.message : `${r.lines.length} ${t('linesRead')}`); void load();
  }
  async function auto() {
    const usedKeys = new Set(lines.map((l) => l.matched_key).filter(Boolean));
    const m = autoMatch(lines.filter((l) => !l.matched_key), entries.filter((e) => !usedKeys.has(e.key)));
    for (const [id, key] of m) await supabase.from('bank_statement_line').update({ matched_key: key }).eq('id', id);
    setMsg(`${m.size} ${t('matched')}`); void load();
  }
  const used = new Set(lines.map((l) => l.matched_key).filter(Boolean));
  const openLines = lines.filter((l) => !l.matched_key);
  const openEntries = entries.filter((e) => !used.has(e.key));
  const [pickLine, setPickLine] = useState<number | null>(null);
  return (
    <div>
      <div className="card row wrap">
        <label className="btn primary file-btn">{t('importStatement')}<input type="file" accept=".csv" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} /></label>
        <button className="btn" onClick={auto}>{t('autoMatch')}</button>
        <span className="small muted">{t('bankRecoHelp')}</span>
        {msg && <span className="msg">{msg}</span>}
      </div>
      <div className="grid2">
        <div className="card flush"><h3 className="pad">{t('inBankNotInBooks')} ({openLines.length})</h3>
          <table className="list"><tbody>{openLines.map((l) => (
            <tr key={l.id} className={pickLine === l.id ? 'picked click' : 'click'} onClick={() => setPickLine(l.id)}>
              <td className="nowrap small">{inDate(l.line_date)}</td><td className="small">{l.description}</td><td className="num">{drcr(l.amount)}</td></tr>))}</tbody></table></div>
        <div className="card flush"><h3 className="pad">{t('inBooksNotInBank')} ({openEntries.length})</h3>
          <table className="list"><tbody>{openEntries.map((e) => (
            <tr key={e.key}><td className="nowrap small">{inDate(e.entry_date)}</td><td className="small">{e.doc_no} {e.narration}</td><td className="num">{drcr(e.amount)}</td>
              <td>{pickLine != null && <button className="btn mini" onClick={async () => { await supabase.from('bank_statement_line').update({ matched_key: e.key }).eq('id', pickLine); setPickLine(null); void load(); }}>{t('match')}</button>}</td></tr>))}</tbody></table></div>
      </div>
      <p className="small muted">{lines.length - openLines.length} {t('matched')} · {lines.length} {t('linesRead')}</p>
    </div>
  );
}
