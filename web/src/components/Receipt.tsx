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
                <div className="r-small">{[[l.size, l.colour].filter(Boolean).join(' / '), l.sku.startsWith('QK-') ? '' : l.sku].filter(Boolean).join(' · ')}{l.hsn ? ` · HSN ${l.hsn}` : ''}{l.mrp > l.unit_price ? ` · MRP ${rs(l.mrp)}` : ''}</div>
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

/** Where customers write a review on the shop's Google page (link given by Google Business Profile). */
export const GOOGLE_REVIEW_URL = 'https://search.google.com/local/writereview?placeid=ChIJfypj5bDZrDsR7NKImGaqL7Q';

const WIDTH = 26;   // characters in one line of the totals table; fits a small phone
const money = (paise: number) => (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cols = (label: string, value: string) => label + ' '.repeat(Math.max(1, WIDTH - label.length - value.length)) + value;

/** Text for WhatsApp: heading, bill details, items, totals in straight columns, loyalty card, Google review, terms. */
export function billText(bill: LocalBill, shop: ShopInfo): string {
  const c = bill.calc;
  const p = bill.payload;
  const synced = bill.status === 'synced';
  const items = c.lines.map((l, i) => `${i + 1}. ${l.qty < 0 ? 'RETURN: ' : ''}${l.name}${l.size ? ` ${l.size}` : ''}${l.colour ? ` / ${l.colour}` : ''}\n    ${Math.abs(l.qty)} × ${rs(l.unit_price)} = *${l.qty < 0 ? '−' : ''}${rs(l.unit_price * Math.abs(l.qty))}*`);
  const less = (p.offer?.amount ?? 0) + c.bill_discount;
  const table = [
    cols('Pieces', String(c.items_qty)),
    less > 0 ? cols('Before discount', money(c.net - c.round_off + less)) : '',
    p.offer ? cols('Offer', `-${money(p.offer.amount)}`) : '',
    c.bill_discount > 0 ? cols('Discount', `-${money(c.bill_discount)}`) : '',
    c.net > 0 ? cols('GST included', money(c.cgst + c.sgst)) : '',
    c.round_off !== 0 ? cols('Round off', `${c.round_off > 0 ? '+' : '-'}${money(Math.abs(c.round_off))}`) : '',
    '-'.repeat(WIDTH),
    cols(c.net < 0 ? 'CREDIT NOTE Rs' : 'TOTAL Rs', money(Math.abs(c.net))),
  ].filter(Boolean).join('\n');
  const paid = p.payments.map((x) => `${x.mode === 'points' ? 'Points' : MODE[x.mode] ?? x.mode}${p.payments.length > 1 ? ` ${rs(x.amount)}` : ''}`).join(', ');
  const parts = [
    [`*${shop.name.toUpperCase()}*`, shop.tagline ?? '', [shop.address, shop.pincode].filter(Boolean).join(' - '), shop.gstin ? `GSTIN: ${shop.gstin}` : ''],
    ['*TAX INVOICE*', `Bill No: ${bill.bill_no}`, `Date: ${inDateTime(p.billed_at)}`, p.customer?.name ? `Customer: ${p.customer.name}` : '',
      p.buyer ? `Buyer GSTIN: ${p.buyer.gstin}` : '', bill.staff_name ? `Served by: ${bill.staff_name}` : ''],
    ['*ITEMS*', ...items],
    ['```' + table + '```', paid && c.net > 0 ? `Payment: ${paid}` : '', c.net < 0 && bill.credit_note_no ? `Credit note no: ${bill.credit_note_no}` : '',
      p.offer ? `Offer: ${p.offer.title}` : '', c.saved > 0 ? `*You saved ${rs(c.saved)} on MRP*` : ''],
    synced && (bill.points_balance ?? 0) > 0 ? ['*LOYALTY CARD · உங்கள் கார்டு*', `Points: ${bill.points_balance}${bill.points_earned ? ` (+${bill.points_earned} today)` : ''}`, cardUrl(bill.client_uuid)] : [],
    c.net > 0 ? ['*GOOGLE REVIEW*', 'உங்கள் கருத்தை Google-ல் பகிருங்கள்', 'Please share your experience with us', GOOGLE_REVIEW_URL] : [],
    [`_${shop.bill_terms ?? 'Exchange only. No cash refund.'}_`, shop.phone ? `Phone: ${shop.phone}` : '', 'நன்றி! மீண்டும் வருக 🙏'],
  ];
  return parts.map((x) => x.filter(Boolean).join('\n')).filter(Boolean).join('\n\n');
}

export function whatsappUrl(mobile: string | undefined, text: string): string {
  const m = (mobile ?? '').replace(/\D/g, '');
  return `https://wa.me/${m.length === 10 ? '91' + m : ''}?text=${encodeURIComponent(text)}`;
}
