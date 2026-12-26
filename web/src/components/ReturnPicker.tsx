import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { rs } from '../lib/gst';
import { inDate } from '../lib/format';
import { fullBillNo, type ReturnBill, type ReturnLine } from '../lib/orders';

/** Find the original bill and take pieces back at the price the customer really paid. */
export default function ReturnPicker({ nextNo, online, taken, onPick }: {
  nextNo: string | null; online: boolean; taken: (billNo: string, variantId: string) => number; onPick: (b: ReturnBill, l: ReturnLine) => void;
}) {
  const { t } = useSession();
  const [no, setNo] = useState('');
  const [bill, setBill] = useState<ReturnBill | null>(null);
  const [msg, setMsg] = useState('');
  async function find() {
    if (!no.trim()) return;
    setMsg(t('loading')); setBill(null);
    const { data, error } = await supabase.rpc('bill_for_return', { p_bill_no: fullBillNo(no, nextNo) });
    if (error) setMsg(error.message); else { setBill(data as ReturnBill); setMsg(''); }
  }
  return (
    <div className="return-box">
      {online ? (
        <div className="row wrap">
          <input className="small-input" value={no} placeholder={t('billNoOrLast')} aria-label={t('originalBill')} onChange={(e) => setNo(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void find(); } }} />
          <button className="btn" onClick={find}>{t('findBill')}</button>
        </div>) : <p className="small warn-text">{t('returnOffline')}</p>}
      {msg && <p className="small bad-text">{msg}</p>}
      {bill && (<>
        <p className="small"><b className="mono">{bill.bill_no}</b> · {inDate(bill.bill_date)} · {bill.days} {t('daysAgo')} {bill.buyer_name ?? bill.customer?.name ?? ''}</p>
        {bill.lines.map((l) => {
          const left = l.left - taken(bill.bill_no, l.variant_id);
          return (
            <button key={l.variant_id} className="ret-line" disabled={left <= 0} onClick={() => onPick(bill, l)}>
              <span>{l.description} <span className="mono small muted">{l.sku}</span></span>
              <span className="nowrap">{t('paidPrice')} <b>{rs(l.paid)}</b> · {left > 0 ? `${left} ${t('canReturn')}` : t('allReturned')}</span>
            </button>);
        })}
      </>)}
      <p className="small muted">{t('returnNoBill')}</p>
    </div>
  );
}
