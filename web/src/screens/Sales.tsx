import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { rs } from '../lib/gst';
import { inDateTime } from '../lib/format';
import type { BillCalc, PayMode } from '../lib/billing';
import type { LocalBill } from '../lib/offline';
import { localBills } from '../lib/offline';
import { billText, Receipt, whatsappUrl, type PaperSize, type ShopInfo } from '../components/Receipt';

interface BillRow {
  id: string; bill_no: string; billed_at: string; bill_date: string; status: string; net_total: number; items_qty: number;
  bill_discount: number; round_off: number; mrp_total: number; gross_total: number; taxable_total: number; cgst_total: number; sgst_total: number;
  void_reason: string | null; client_uuid: string; buyer_gstin: string | null; buyer_name: string | null; buyer_address: string | null;
  staff: { name: string } | null; customer: { mobile: string; name: string | null } | null; counter: { name: string } | null;
  offer_title: string | null; offer_discount: number;
  sale_payment: { id: number; mode: string; amount: number; ref: string | null; staff_id: string | null }[];
}

const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

export default function Sales() {
  const { t, isOwner } = useSession();
  const [date, setDate] = useState(today());
  const [find, setFind] = useState('');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<BillRow[]>([]);
  const [deviceBills, setDeviceBills] = useState<LocalBill[]>([]);
  const [shop, setShop] = useState<ShopInfo | null>(null);
  const [paper, setPaper] = useState<PaperSize>('a4');
  const [open, setOpen] = useState<LocalBill | null>(null);
  const [voidId, setVoidId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');

  async function load() {
    let sel = supabase.from('sale_bill')
      .select('id,bill_no,billed_at,bill_date,status,net_total,items_qty,bill_discount,round_off,mrp_total,gross_total,taxable_total,cgst_total,sgst_total,void_reason,client_uuid,buyer_gstin,buyer_name,buyer_address,offer_title,offer_discount,staff(name),customer(mobile,name),counter(name),sale_payment(id,mode,amount,ref,staff_id)')
      .order('billed_at', { ascending: false });
    const s = q.replace(/[^\w/ -]/g, '').trim();
    if (!s) sel = sel.eq('bill_date', date);
    else if (/^[6-9]\d{9}$/.test(s)) {
      const { data: c } = await supabase.from('customer').select('id').eq('mobile', s).maybeSingle();
      sel = sel.eq('customer_id', c?.id ?? '00000000-0000-0000-0000-000000000000').limit(100);
    } else sel = sel.ilike('bill_no', `%${s}%`).limit(100);
    const { data } = await sel;
    setRows((data as unknown as BillRow[]) ?? []);
    setDeviceBills((await localBills()).filter((b) => b.status !== 'synced'));
  }
  useEffect(() => { void load(); }, [date, q]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    supabase.from('company').select('*').eq('id', 1).single().then(({ data }) => data && setShop({ ...(data as ShopInfo), logo: `${import.meta.env.BASE_URL}logo.png?v=2` }));
    supabase.from('setting').select('value').eq('key', 'printer').maybeSingle().then(({ data }) => setPaper(((data?.value as { mode?: string })?.mode ?? 'a4') as PaperSize));
  }, []);

  const finals = rows.filter((r) => r.status === 'final');
  const byMode = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of finals) for (const p of r.sale_payment) m.set(p.mode, (m.get(p.mode) ?? 0) + p.amount);
    return [...m.entries()];
  }, [finals]);
  const total = finals.reduce((a, r) => a + r.net_total, 0);
  const pieces = finals.reduce((a, r) => a + r.items_qty, 0);

  async function openBill(r: BillRow) {
    // rebuild the printable bill from the server copy
    const [{ data: lines }, { data: card }] = await Promise.all([
      supabase.from('sale_line').select('*').eq('bill_id', r.id).order('line_no'),
      supabase.rpc('loyalty_card', { p_key: r.client_uuid }),   // so a bill sent again also has the card link
    ]);
    const ls = (lines ?? []).map((l) => ({
      key: String(l.id), variant_id: l.variant_id, sku: l.sku, name: l.description, size: '', colour: null, hsn: l.hsn_code,
      mrp: l.mrp, list_price: l.list_price, unit_price: l.unit_price, qty: l.qty, rule: null, return_of_bill: l.return_of_bill ?? undefined,
      bill_disc: l.bill_disc, line_total: l.line_total, gst_rate: Number(l.gst_rate), taxable: l.taxable, cgst: l.cgst, sgst: l.sgst,
    }));
    const sum = new Map<string, { rate: number; hsn: string | null; taxable: number; cgst: number; sgst: number }>();
    for (const l of ls) {
      const k = `${l.gst_rate}|${l.hsn ?? ''}`; const s = sum.get(k) ?? { rate: l.gst_rate, hsn: l.hsn, taxable: 0, cgst: 0, sgst: 0 };
      s.taxable += l.taxable; s.cgst += l.cgst; s.sgst += l.sgst; sum.set(k, s);
    }
    const calc: BillCalc = {
      lines: ls, items_qty: r.items_qty, mrp_total: r.mrp_total, gross: r.gross_total, bill_discount: r.bill_discount,
      total: r.net_total - r.round_off, round_off: r.round_off, net: r.net_total, taxable: r.taxable_total, cgst: r.cgst_total, sgst: r.sgst_total,
      saved: r.mrp_total - ls.filter((l) => l.qty > 0).reduce((a, l) => a + l.line_total, 0), extra_discount_pct: 0,
      gst_summary: [...sum.values()],
    };
    const cn = r.sale_payment.find((p) => p.mode === 'credit_note_issued');
    setOpen({
      client_uuid: r.client_uuid, bill_no: r.bill_no, local_bill_no: r.bill_no, status: 'synced', credit_note_no: cn?.ref ?? null, points_balance: (card as { points: number } | null)?.points ?? null,
      payload: {
        client_uuid: r.client_uuid, counter_id: '', bill_no: r.bill_no, billed_at: r.billed_at, staff_id: '',
        offer: r.offer_title && r.offer_discount > 0 ? { id: '', title: r.offer_title, amount: r.offer_discount } : undefined,
        buyer: r.buyer_gstin ? { gstin: r.buyer_gstin, name: r.buyer_name ?? '', address: r.buyer_address ?? undefined } : undefined,
        customer: r.customer ? { mobile: r.customer.mobile, name: r.customer.name ?? '' } : null, lines: [], bill_discount_paise: r.bill_discount,
        payments: r.sale_payment.filter((p) => p.mode !== 'credit_note_issued').map((p) => ({ mode: p.mode as PayMode, amount: p.amount, ref: p.ref ?? undefined })),
      },
      calc, staff_name: r.staff?.name ?? '', counter_name: r.counter?.name ?? '', cashier_name: '', created_at: r.billed_at,
    });
  }

  async function fixPay(r: BillRow, p: BillRow['sale_payment'][number], mode: string) {
    if (!confirm(`${r.bill_no} · ${rs(p.amount)}: ${t(`pay_${p.mode}` as never)} → ${t(`pay_${mode}` as never)}?`)) return;
    const { error } = await supabase.rpc('change_payment_mode', { p_payment: p.id, p_mode: mode });
    setMsg(error ? error.message : t('saved')); void load();
  }
  async function doVoid() {
    if (!voidId) return;
    const { error } = await supabase.rpc('void_sale', { p_bill: voidId, p_reason: reason });
    setMsg(error ? error.message : t('saved')); setVoidId(null); setReason(''); void load();
  }

  if (open && shop) {
    return (
      <section>
        <div className="no-print row wrap">
          <button className="btn ghost" onClick={() => setOpen(null)}>← {t('back')}</button>
          <button className="btn primary" onClick={() => window.print()}>🖨 {t('print')}</button>
          <a className="btn" target="_blank" rel="noreferrer" href={whatsappUrl(open.payload.customer?.mobile, billText(open, shop))}>WhatsApp</a>
        </div>
        <div className="print-area receipt-preview"><Receipt bill={open} shop={shop} paper={paper} customerName={open.payload.customer?.name} /></div>
      </section>
    );
  }

  return (
    <section>
      <div className="row between wrap">
        <h1>{t('sales')}</h1>
        <div className="row wrap">
          <input className="small-input" value={find} placeholder={t('findBillOrMobile')} aria-label={t('findBillOrMobile')} onChange={(e) => { setFind(e.target.value); if (!e.target.value) setQ(''); }}
            onKeyDown={(e) => { if (e.key === 'Enter') setQ(find); }} />
          <button className="btn" onClick={() => setQ(find)}>{t('findBill')}</button>
          <input type="date" value={date} onChange={(e) => { setDate(e.target.value); setFind(''); setQ(''); }} style={{ width: 'auto' }} />
        </div>
      </div>
      {deviceBills.length > 0 && (
        <div className="card warn-card">
          <b>{deviceBills.length} {t('waitingToSend')}</b>
          {deviceBills.map((b) => <div key={b.client_uuid} className="small">{b.bill_no} · {rs(b.calc.net)} · {b.error ?? t('waiting')}</div>)}
        </div>
      )}
      <div className="tiles">
        <div className="tile"><div className="tile-label">{t('total')}</div><div className="tile-value">{rs(total)}</div></div>
        <div className="tile"><div className="tile-label">{t('bills')}</div><div className="tile-value">{finals.length}</div></div>
        <div className="tile"><div className="tile-label">{t('pieces')}</div><div className="tile-value">{pieces}</div></div>
        {byMode.map(([m, a]) => <div key={m} className="tile"><div className="tile-label">{t(`pay_${m}` as never)}</div><div className="tile-value">{rs(a)}</div></div>)}
      </div>
      {msg && <p className="msg">{msg}</p>}
      <div className="card flush">
        <table className="list">
          <thead><tr><th>{t('bill')}</th><th>{t('when')}</th><th>{t('customer')}</th><th>{t('servedBy')}</th><th className="num">{t('pieces')}</th><th className="num">{t('total')}</th><th>{t('payment')}</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={r.status === 'void' ? 'voided click' : 'click'} onClick={() => openBill(r)}>
                <td className="mono"><b>{r.bill_no}</b>{r.status === 'void' && <div className="bad-text small">{t('cancelled')}: {r.void_reason}</div>}</td>
                <td className="small nowrap">{q ? inDateTime(r.billed_at) : inDateTime(r.billed_at).slice(-8)}</td>
                <td className="small">{r.buyer_name && <div><b>{r.buyer_name}</b> <span className="mono">{r.buyer_gstin}</span></div>}{r.customer ? `${r.customer.name ?? ''} ${r.customer.mobile}` : '—'}</td>
                <td>{r.staff?.name}</td>
                <td className="num">{r.items_qty}</td>
                <td className="num"><b>{rs(r.net_total)}</b></td>
                <td className="small" onClick={(e) => isOwner && r.status === 'final' && e.stopPropagation()}>{r.sale_payment.map((p, i) => isOwner && r.status === 'final' && ['cash', 'upi', 'card'].includes(p.mode)
                  ? <select key={p.id} className="pay-fix" aria-label={`${t('payment')} ${r.bill_no}`} title={t('payFixHint')} value={p.mode} onChange={(e) => void fixPay(r, p, e.target.value)}>
                      {['cash', 'upi', 'card'].map((m) => <option key={m} value={m}>{t(`pay_${m}` as never)}</option>)}</select>
                  : <span key={p.id}>{i > 0 && ', '}{t(`pay_${p.mode}` as never)}</span>)}</td>
                <td onClick={(e) => e.stopPropagation()}>
                  {isOwner && r.status === 'final' && (voidId === r.id
                    ? <span className="row"><input className="small-input" placeholder={t('reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
                        <button className="btn warn mini" disabled={!reason.trim()} onClick={doVoid}>{t('cancelBill')}</button>
                        <button className="btn ghost mini" onClick={() => setVoidId(null)}>✕</button></span>
                    : <button className="btn ghost mini" onClick={() => setVoidId(r.id)}>{t('cancelBill')}</button>)}
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={8} className="muted pad">{t('noBills')}</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
