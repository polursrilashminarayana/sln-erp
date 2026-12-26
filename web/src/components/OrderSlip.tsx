import { inDate } from '../lib/format';
import { rs } from '../lib/gst';
import type { SaleOrder } from '../lib/orders';
import type { PaperSize, ShopInfo } from './Receipt';

/** Booking slip or estimate. Not a tax invoice. */
export function OrderSlip({ o, shop, paper }: { o: SaleOrder; shop: ShopInfo; paper: PaperSize }) {
  const booking = o.kind === 'booking';
  return (
    <div className={`receipt receipt-${paper}`}>
      <style>{`@media print { @page { size: ${paper === 'a4' ? 'A4' : `${paper} auto`}; margin: 0; } }`}</style>
      <div className="r-head">
        {shop.logo && paper === 'a4' && <img src={shop.logo} alt="" className="r-logo" />}
        <div>
          <div className="r-shop">{shop.name}</div>
          {shop.tagline && <div className="r-tag">{shop.tagline}</div>}
          <div className="r-small">{[shop.address, shop.district, shop.pincode].filter(Boolean).join(', ')}</div>
          {shop.phone && <div className="r-small">Ph: {shop.phone}</div>}
        </div>
      </div>
      <div className="r-title">{booking ? 'BOOKING SLIP' : 'ESTIMATE'}</div>
      <div className="r-meta">
        <div><b>{o.order_no}</b> · {inDate(o.created_at)}</div>
        {o.customer && <div>Customer: {o.customer.name ?? ''} {o.customer.mobile}</div>}
        {o.need_by && <div><b>{booking ? 'Ready on' : 'Price valid until'}: {inDate(o.need_by)}</b></div>}
        {o.staff && <div>Served by {o.staff}</div>}
      </div>
      <table className="r-items">
        <thead><tr><th>Item</th><th className="n">Qty</th><th className="n">Rate</th><th className="n">Amt</th></tr></thead>
        <tbody>{o.lines.map((l) => (
          <tr key={l.id}><td>{l.description}<div className="r-small">{l.sku}{l.mrp > l.unit_price ? ` · MRP ${rs(l.mrp)}` : ''}</div></td>
            <td className="n">{l.qty}</td><td className="n">{rs(l.unit_price)}</td><td className="n">{rs(l.unit_price * l.qty)}</td></tr>))}</tbody>
      </table>
      <div className="r-totals">
        {o.discount > 0 && <div><span>Discount</span><span>− {rs(o.discount)}</span></div>}
        <div className="r-net"><span>Total</span><span>{rs(o.total)}</span></div>
        {booking && o.status === 'open' && <><div><span>Advance received</span><span>{rs(o.advance_left)}</span></div>
          <div className="r-saved"><span>Balance to pay</span><span>{rs(o.total - o.advance_left)}</span></div></>}
      </div>
      {o.note && <div className="r-small">Note: {o.note}</div>}
      <div className="r-terms">Prices include GST. This is not a tax invoice.{booking ? ' Please bring this slip when you collect.' : ''}</div>
      <div className="r-thanks">Thank you! 🙏</div>
    </div>
  );
}
