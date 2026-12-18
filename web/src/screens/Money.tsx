import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { rs, toPaise } from '../lib/gst';
import { inDate } from '../lib/format';

interface Ledger { id: string; name: string; system_key: string | null; group: { name: string } | null }
interface Due { customer_id?: string; staff_id?: string; mobile?: string; name: string | null; due: number }
interface V { id: string; voucher_no: string; vtype: string; vdate: string; narration: string | null; status: string; voucher_line: { amount: number; ledger: { name: string } | null }[] }
type Tab = 'expense' | 'customers' | 'staff' | 'recent';

const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

export default function Money() {
  const { t } = useSession();
  const [tab, setTab] = useState<Tab>('expense');
  const [ledgers, setLedgers] = useState<Ledger[]>([]);
  const [custDues, setCustDues] = useState<Due[]>([]);
  const [staffDues, setStaffDues] = useState<Due[]>([]);
  const [recent, setRecent] = useState<V[]>([]);
  const [exp, setExp] = useState({ head: '', amount: '', from: 'cash', date: today(), note: '' });
  const [newHead, setNewHead] = useState('');
  const [rec, setRec] = useState<{ who: Due; kind: 'customer' | 'staff_in' | 'staff_out'; amount: string; via: string; adv?: 'advCash' | 'advOther' } | null>(null);
  const [msg, setMsg] = useState('');

  async function load() {
    const [l, c, s, v] = await Promise.all([
      supabase.from('ledger').select('id,name,system_key,group:ledger_group(name)').eq('is_active', true).order('name'),
      supabase.from('customer_due').select('*').neq('due', 0).order('due', { ascending: false }),
      supabase.from('staff_due').select('*').order('name'),
      supabase.from('voucher').select('id,voucher_no,vtype,vdate,narration,status,voucher_line(amount,ledger(name))').order('created_at', { ascending: false }).limit(60),
    ]);
    setLedgers((l.data as unknown as Ledger[]) ?? []); setCustDues((c.data as Due[]) ?? []); setStaffDues((s.data as Due[]) ?? []); setRecent((v.data as unknown as V[]) ?? []);
  }
  useEffect(() => { void load(); }, []);

  const heads = ledgers.filter((l) => ['Indirect Expenses', 'Direct Expenses'].includes(l.group?.name ?? '') && !['round_off', 'freight_in'].includes(l.system_key ?? ''));
  const sys = (k: string) => ledgers.find((l) => l.system_key === k)?.id;

  async function saveVoucher(p: Record<string, unknown>) {
    const { data, error } = await supabase.rpc('save_voucher', { p });
    setMsg(error ? error.message : `${t('saved')} ${(data as { voucher_no: string }).voucher_no}`);
    if (!error) void load();
    return !error;
  }

  async function addExpense() {
    const amt = toPaise(exp.amount);
    if (!exp.head) return setMsg(t('chooseHead'));
    if (Number.isNaN(amt) || amt <= 0) return setMsg(`${t('amount')}?`);
    const head = ledgers.find((l) => l.id === exp.head)?.name ?? '';
    if (await saveVoucher({ vtype: 'PAYMENT', vdate: exp.date, narration: exp.note || head,
      lines: [{ ledger_id: exp.head, amount: amt }, { ledger_id: sys(exp.from), amount: -amt }] })) setExp({ ...exp, amount: '', note: '' });
  }
  async function addHead() {
    if (!newHead.trim()) return;
    const { data: g } = await supabase.from('ledger_group').select('id').eq('name', 'Indirect Expenses').single();
    const { error } = await supabase.from('ledger').insert({ name: newHead.trim(), group_id: g?.id });
    setMsg(error ? error.message : t('saved')); setNewHead(''); void load();
  }
  async function saveReceive() {
    if (!rec) return;
    const amt = toPaise(rec.amount);
    if (Number.isNaN(amt) || amt <= 0) return setMsg(`${t('amount')}?`);
    const money = sys(rec.via)!;
    let p: Record<string, unknown>;
    if (rec.kind === 'customer') p = { vtype: 'RECEIPT', customer_id: rec.who.customer_id, narration: `${t('receivedFrom')} ${rec.who.name ?? ''} ${rec.who.mobile ?? ''}`,
      lines: [{ ledger_id: money, amount: amt }, { ledger_id: sys('customer_dues'), amount: -amt }] };
    else if (rec.kind === 'staff_in') p = { vtype: 'RECEIPT', staff_id: rec.who.staff_id, narration: `${t('staffRepaid')} ${rec.who.name}`,
      lines: [{ ledger_id: money, amount: amt }, { ledger_id: sys('staff_advances'), amount: -amt }] };
    else p = { vtype: 'PAYMENT', staff_id: rec.who.staff_id, narration: `${t(rec.adv ?? 'advCash')} · ${rec.who.name}`,
      lines: [{ ledger_id: sys('staff_advances'), amount: amt }, { ledger_id: money, amount: -amt }] };
    if (await saveVoucher(p)) setRec(null);
  }

  const tabs: [Tab, string][] = [['expense', t('expenses')], ['customers', `${t('customerDues')} (${custDues.length})`], ['staff', t('staffDues')], ['recent', t('recentEntries')]];

  return (
    <section>
      <h1>{t('moneyTitle')}</h1>
      <div className="tabs">{tabs.map(([k, l]) => <button key={k} className={tab === k ? 'tab on' : 'tab'} onClick={() => { setTab(k); setMsg(''); setRec(null); }}>{l}</button>)}</div>
      {msg && <p className="msg">{msg}</p>}

      {tab === 'expense' && (
        <div className="card grid2">
          <label>{t('expenseHead')}<select value={exp.head} onChange={(e) => setExp({ ...exp, head: e.target.value })}>
            <option value="">—</option>{heads.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></label>
          <label>{t('amount')} (₹)<input inputMode="decimal" value={exp.amount} onChange={(e) => setExp({ ...exp, amount: e.target.value })} /></label>
          <label>{t('paidFrom')}<select value={exp.from} onChange={(e) => setExp({ ...exp, from: e.target.value })}>
            <option value="cash">{t('pay_cash')}</option><option value="bank">{t('bankAccount')}</option></select></label>
          <label>{t('date')}<input type="date" value={exp.date} onChange={(e) => setExp({ ...exp, date: e.target.value })} /></label>
          <label className="span2">{t('note')}<input value={exp.note} onChange={(e) => setExp({ ...exp, note: e.target.value })} placeholder={t('expenseNoteHint')} /></label>
          <div className="row"><button className="btn primary" onClick={addExpense}>{t('saveExpense')}</button></div>
          <form className="row" onSubmit={(e) => { e.preventDefault(); void addHead(); }}>
            <input value={newHead} placeholder={t('newExpenseHead')} onChange={(e) => setNewHead(e.target.value)} /><button className="btn">+ {t('add')}</button>
          </form>
        </div>
      )}

      {tab === 'customers' && (
        <div className="card flush">
          <table className="list">
            <thead><tr><th>{t('customer')}</th><th>{t('mobile')}</th><th className="num">{t('dueAmount')}</th><th /></tr></thead>
            <tbody>
              {custDues.map((d) => (
                <tr key={d.customer_id}>
                  <td>{d.name ?? '—'}</td><td className="mono">{d.mobile}</td><td className="num"><b>{rs(d.due)}</b></td>
                  <td>{rec?.who === d ? <ReceiveForm rec={rec} setRec={setRec} onSave={saveReceive} /> :
                    <button className="btn mini" onClick={() => setRec({ who: d, kind: 'customer', amount: String(d.due / 100), via: 'cash' })}>{t('receiveMoney')}</button>}</td>
                </tr>
              ))}
              {custDues.length === 0 && <tr><td colSpan={4} className="muted pad">{t('noDues')}</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'staff' && (
        <div className="card flush">
          <p className="small muted pad">{t('staffDueHelp')}</p>
          <table className="list">
            <thead><tr><th>{t('name')}</th><th className="num">{t('owesShop')}</th><th /></tr></thead>
            <tbody>
              {staffDues.map((d) => (
                <tr key={d.staff_id}>
                  <td>{d.name}</td><td className="num"><b>{rs(d.due)}</b></td>
                  <td className="nowrap">{rec?.who === d ? <ReceiveForm rec={rec} setRec={setRec} onSave={saveReceive} /> : <>
                    <button className="btn mini" disabled={d.due <= 0} onClick={() => setRec({ who: d, kind: 'staff_in', amount: String(d.due / 100), via: 'cash' })}>{t('staffRepaid')}</button>
                    <button className="btn ghost mini" onClick={() => setRec({ who: d, kind: 'staff_out', amount: '', via: 'cash' })}>{t('giveAdvance')}</button></>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'recent' && (
        <div className="card flush">
          <table className="list">
            <thead><tr><th>{t('doc')}</th><th>{t('date')}</th><th>{t('what')}</th><th className="num">{t('amount')}</th><th /></tr></thead>
            <tbody>
              {recent.map((v) => (
                <tr key={v.id} className={v.status === 'void' ? 'voided' : ''}>
                  <td className="mono small">{v.voucher_no}</td><td className="nowrap">{inDate(v.vdate)}</td>
                  <td>{v.narration}<div className="muted small">{v.voucher_line.map((l) => `${l.ledger?.name} ${l.amount > 0 ? 'Dr' : 'Cr'}`).join(' · ')}</div></td>
                  <td className="num">{rs(v.voucher_line.filter((l) => l.amount > 0).reduce((a, l) => a + l.amount, 0))}</td>
                  <td>{v.status === 'final' && <button className="btn ghost mini" onClick={async () => { const { error } = await supabase.rpc('void_voucher', { p_id: v.id }); setMsg(error ? error.message : t('saved')); void load(); }}>{t('cancelBill')}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ReceiveForm({ rec, setRec, onSave }: {
  rec: { amount: string; via: string; kind?: string; adv?: string }; setRec: (r: never) => void; onSave: () => void;
}) {
  const { t } = useSession();
  return (
    <span className="row">
      {rec.kind === 'staff_out' && <select value={rec.adv ?? 'advCash'} onChange={(e) => setRec({ ...rec, adv: e.target.value } as never)} style={{ width: 'auto' }}>
        <option value="advCash">{t('advCash')}</option><option value="advOther">{t('advOther')}</option></select>}
      <input className="price" inputMode="decimal" value={rec.amount} onChange={(e) => setRec({ ...rec, amount: e.target.value } as never)} />
      <select value={rec.via} onChange={(e) => setRec({ ...rec, via: e.target.value } as never)} style={{ width: 'auto' }}>
        <option value="cash">{t('pay_cash')}</option><option value="bank">{t('bankAccount')}</option></select>
      <button className="btn primary mini" onClick={onSave}>{t('save')}</button>
      <button className="btn ghost mini" onClick={() => setRec(null as never)}>✕</button>
    </span>
  );
}
