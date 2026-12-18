import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { localBills, mergeSeries, peekBillNo, saveLocalBill, syncOutbox, takeBillNo, type LocalBill, type SalePayload } from './offline';
import { calcBill } from './billing';

const payload = (id: string, no: string): SalePayload => ({
  client_uuid: id, counter_id: 'A', bill_no: no, billed_at: '2026-12-18T10:00:00Z', staff_id: 's',
  customer: null, lines: [{ variant_id: 'v', qty: 1, unit_price: 22000 }], bill_discount_paise: 0, payments: [{ mode: 'cash', amount: 22000 }],
});
const bill = (id: string, no: string, at: string): LocalBill => ({
  client_uuid: id, bill_no: no, local_bill_no: no, status: 'pending', payload: payload(id, no), calc: calcBill([], 0),
  staff_name: 'K', counter_name: 'Counter A', cashier_name: 'O', created_at: at,
});

describe('offline bill numbers', () => {
  it('continues from the server number and never goes back', async () => {
    await mergeSeries('A', { prefix: 'SLN/A/26-27/', next: 5, pad: 4 });
    expect(await takeBillNo('A')).toBe('SLN/A/26-27/0005');
    expect(await takeBillNo('A')).toBe('SLN/A/26-27/0006');
    await mergeSeries('A', { prefix: 'SLN/A/26-27/', next: 3, pad: 4 }); // server behind (bills not synced yet)
    expect(await peekBillNo('A')).toBe('SLN/A/26-27/0007');
    await mergeSeries('A', { prefix: 'SLN/A/27-28/', next: 1, pad: 4 }); // new financial year
    expect(await peekBillNo('A')).toBe('SLN/A/27-28/0001');
  });
});

describe('outbox', () => {
  it('sends oldest first, stops when offline, keeps refused bills', async () => {
    await saveLocalBill(bill('b1', 'SLN/A/27-28/0001', '2026-12-18T10:00:00Z'));
    await saveLocalBill(bill('b2', 'SLN/A/27-28/0002', '2026-12-18T10:05:00Z'));
    await saveLocalBill(bill('b3', 'SLN/A/27-28/0003', '2026-12-18T10:09:00Z'));
    const order: string[] = [];

    // network down: nothing changes
    let r = await syncOutbox(async (p) => { order.push(p.client_uuid); throw new Error('Failed to fetch'); });
    expect(r).toEqual({ sent: 0, failed: 0, offline: true });

    // back online: b1 ok (renumbered by server), b2 refused, b3 ok
    order.length = 0;
    r = await syncOutbox(async (p) => {
      order.push(p.client_uuid);
      if (p.client_uuid === 'b2') return { data: null, error: { message: 'Choose the staff member who served the customer' } };
      return { data: { bill_no: p.client_uuid === 'b1' ? 'SLN/A/27-28/0009' : p.bill_no }, error: null };
    });
    expect(order).toEqual(['b1', 'b2', 'b3']);
    expect(r).toEqual({ sent: 2, failed: 1, offline: false });
    const all = await localBills();
    expect(all.find((b) => b.client_uuid === 'b1')).toMatchObject({ status: 'synced', bill_no: 'SLN/A/27-28/0009', local_bill_no: 'SLN/A/27-28/0001' });
    expect(all.find((b) => b.client_uuid === 'b2')).toMatchObject({ status: 'error' });
    expect(await peekBillNo('A')).toBe('SLN/A/27-28/0010');
  });
});
