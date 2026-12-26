import type { LocalBill } from '../lib/offline';
import { rs } from '../lib/gst';
import { inDateTime } from '../lib/format';
import { cardUrl } from '../lib/card';

export interface ShopInfo {
  name: string; tagline: string | null; address: string | null; district: string | null; pincode: string | null;
  phone: string | null; gstin: string | null; bill_terms: string | null; logo?: string;
}
export type PaperSize = 'a4' | '80mm' | '58mm';

const MODE: Record<string, string> = {
  cash: 'Cash', upi: 'UPI', card: 'Card', credit: 'Credit (to pay later)', staff_credit: 'Staff credit', credit_note: 'Credit note', points: 'Loyalty points', advance: 'Advance paid earlier',
};

export function Receipt({ bill, shop, paper, customerName }: { bill: LocalBill; shop: ShopInfo; paper: PaperSize; customerName?: string | null }) {
  const c = bill.calc;
  const p = bill.payload;
  const cn = bill.credit_note_no;
  return (
    <div className={`receipt receipt-${paper}`}>
      {paper !== 'a4' && <style>{`@media print { @page { size: ${paper === '80mm' ? '80mm' : '58mm'} auto; margin: 0; } }`}</style>}
      {paper === 'a4' && <style>{`@media print { @page { size: A4; margin: 0; } }`}</style>}
      <div className="r-head">
        {shop.logo && paper === 'a4' && <img src={shop.logo} alt="" className="r-logo" />}
        <div>
          <div className="r-shop">{shop.name}</div>
          {shop.tagline && <div className="r-tag">{shop.tagline}</div>}
          <div className="r-small">{[shop.address, shop.district, shop.pincode].filter(Boolean).join(', ')}</div>
          {shop.phone && <div className="r-small">Ph: {shop.phone}</div>}
          {shop.gstin && <div className="r-small">GSTIN: {shop.gstin}</div>}
        </div>
      </div>
      <div className="r-title">TAX INVOICE{c.net < 0 ? ' / EXCHANGE' : ''}</div>
      <div className="r-meta">
        <div><b>Bill: {bill.bill_no}</b>{bill.status !== 'synced' && <span> (saved on device)</span>}</div>
        <div>{inDateTime(p.billed_at)}</div>
        <div>{bill.counter_name} · Served by {bill.staff_name}</div>
        {p.buyer && <div className="r-buyer"><b>Bill to: {p.buyer.name}</b>{p.buyer.address && <div>{p.buyer.address}</div>}<div>GSTIN: {p.buyer.gstin} · Place of supply: Tamil Nadu (33)</div></div>}
        {p.customer?.mobile && <div>Customer: {customerName || p.customer.name || ''} {p.customer.mobile}</div>}
      </div>
      <table className="r-items">
        <thead><tr><th>Item</th><th className="n">Qty</th><th className="n">Rate</th><th className="n">Amt</th></tr></thead>
        <tbody>
          {c.lines.map((l) => (
            <tr key={l.key}>
              <td>
                {l.qty < 0 && <b>RETURN · </b>}{l.name}
                <div className="r-small">{[l.size, l.colour].filter(Boolean).join(' / ')} · {l.sku}{l.hsn ? ` · HSN ${l.hsn}` : ''}{l.mrp > l.unit_price ? ` · MRP ${rs(l.mrp)}` : ''}</div>
              </td>
              <td className="n">{l.qty}</td>
              <td className="n">{rs(l.unit_price)}</td>
              <td className="n">{rs(l.unit_price * l.qty)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="r-totals">
        <div><span>Items</span><span>{c.items_qty}</span></div>
        {p.offer && <div><span>🎁 {p.offer.title} (already taken off)</span><span>{rs(p.offer.amount)}</span></div>}
        {c.bill_discount > 0 && <div><span>Bill discount</span><span>− {rs(c.bill_discount)}</span></div>}
        {c.round_off !== 0 && <div><span>Round off</span><span>{c.round_off > 0 ? '+' : '−'} {rs(Math.abs(c.round_off))}</span></div>}
        <div className="r-net"><span>{c.net < 0 ? 'Credit note' : 'Total'}</span><span>{rs(Math.abs(c.net))}</span></div>
        {c.saved > 0 && <div className="r-saved"><span>You saved on MRP</span><span>{rs(c.saved)}</span></div>}
      </div>
      {p.payments.length > 0 && (
        <div className="r-pay">
          {p.payments.map((x, i) => <div key={i}><span>{MODE[x.mode] ?? x.mode}{x.ref ? ` (${x.ref})` : ''}</span><span>{rs(x.amount)}</span></div>)}
        </div>
      )}
      {c.net < 0 && (
        <div className="r-cn">Credit note <b>{cn ?? '(number given when synced)'}</b> for <b>{rs(-c.net)}</b>. Use it on your next purchase. No cash refund.</div>
      )}
      <table className="r-gst">
        <thead><tr><th>HSN</th><th className="n">GST</th><th className="n">Taxable</th><th className="n">CGST</th><th className="n">SGST</th></tr></thead>
        <tbody>
          {c.gst_summary.map((g, i) => (
            <tr key={i}><td>{g.hsn ?? '—'}</td><td className="n">{g.rate}%</td><td className="n">{rs(g.taxable)}</td><td className="n">{rs(g.cgst)}</td><td className="n">{rs(g.sgst)}</td></tr>
          ))}
        </tbody>
      </table>
      {!!bill.points_earned && <div className="r-points">Points earned: {bill.points_earned} · Balance: {bill.points_balance}</div>}
      <div className="r-terms">{shop.bill_terms ?? 'Exchange only. No cash refund.'}</div>
      <div className="r-thanks">Thank you! Visit again 🙏</div>
    </div>
  );
}

/** Text for WhatsApp. */
export function billText(bill: LocalBill, shop: ShopInfo): string {
  const c = bill.calc;
  const lines = c.lines.map((l) => `${l.qty < 0 ? 'RETURN ' : ''}${l.name}${l.size ? ` ${l.size}` : ''}${l.colour ? ` ${l.colour}` : ''} × ${l.qty} = ${rs(l.unit_price * l.qty)}`);
  return [
    `*${shop.name}*${shop.tagline ? ` – ${shop.tagline}` : ''}`,
    `Bill ${bill.bill_no} · ${inDateTime(bill.payload.billed_at)}`,
    '',
    ...lines,
    '',
    bill.payload.offer ? `🎁 ${bill.payload.offer.title}: you got ${rs(bill.payload.offer.amount)} off` : '',
    c.bill_discount > 0 ? `Bill discount: −${rs(c.bill_discount)}` : '',
    c.net < 0 ? `*Credit note ${bill.credit_note_no ?? ''}: ${rs(-c.net)}*` : `*Total: ${rs(c.net)}*`,
    c.saved > 0 ? `You saved ${rs(c.saved)} on MRP` : '',
    '',
    bill.points_earned ? `Points earned: ${bill.points_earned} · Balance: ${bill.points_balance ?? ''}` : '',
    '',
    shop.bill_terms ?? 'Exchange only. No cash refund.',
    'Thank you! Visit again 🙏',
    bill.status === 'synced' && (bill.points_balance ?? 0) > 0 ? `Your loyalty card · உங்கள் கார்டு: ${cardUrl(bill.client_uuid)}` : '',
    bill.status === 'synced' ? `Rate your visit: ${feedbackUrl(bill.client_uuid)}` : '',
  ].filter((x, i, a) => x !== '' || (a[i - 1] ?? '') !== '').join('\n');
}

export function feedbackUrl(key: string): string {
  return `${location.origin}${location.pathname}#/f/${key}`;
}

export function whatsappUrl(mobile: string | undefined, text: string): string {
  const m = (mobile ?? '').replace(/\D/g, '');
  return `https://wa.me/${m.length === 10 ? '91' + m : ''}?text=${encodeURIComponent(text)}`;
}
