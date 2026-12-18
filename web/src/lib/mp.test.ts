import { describe, expect, it } from 'vitest';
import { detectColumns, listQty, moneyToPaise, mpPrice, parseDelimited, readOrders, stateFromName, stateFromPincode, toIsoDate } from './mp';

describe('states', () => {
  it('reads state names', () => {
    expect(stateFromName('Karnataka')).toBe('29');
    expect(stateFromName('TAMIL NADU')).toBe('33');
    expect(stateFromName('Orissa')).toBe('21');
    expect(stateFromName('Jammu & Kashmir')).toBe('01');
    expect(stateFromName('KA')).toBe('29');
    expect(stateFromName('')).toBeNull();
    expect(stateFromName('Narnia')).toBeNull();
  });
  it('guesses from pincode', () => {
    expect(stateFromPincode('606803')).toBe('33');
    expect(stateFromPincode('560001')).toBe('29');
    expect(stateFromPincode('110001')).toBe('07');
    expect(stateFromPincode('403001')).toBe('30');
    expect(stateFromPincode('834001')).toBe('20');
    expect(stateFromPincode('12')).toBeNull();
  });
});

describe('order files', () => {
  it('reads a Meesho style sheet', () => {
    const rows = [
      ['Reason for Credit Entry', 'Sub Order No', 'Order Date', 'Customer State', 'Product Name', 'SKU', 'Size', 'Quantity', 'Supplier Listed Price (Incl. GST + Commission)', 'Supplier Discounted Price (Incl GST and Commision)'],
      ['DELIVERED', '123456789_1', '2026-12-15', 'Karnataka', 'Kurti', 'TK-M', 'M', '1', '599', '499'],
      ['CANCELLED', '123456790_1', '16/12/2026', 'Tamil Nadu', 'Kurti', 'TK-L', 'L', '2', '599', '549'],
    ];
    const { headerRow, map } = detectColumns(rows);
    expect(headerRow).toBe(0);
    const out = readOrders(rows, headerRow, map, false);
    expect(out[0]).toMatchObject({ order_ref: '123456789_1', sku: 'TK-M', qty: 1, price: 49900, pos_state: '29', order_date: '2026-12-15', mp_status: 'DELIVERED' });
    expect(out[1]).toMatchObject({ qty: 2, price: 54900, pos_state: '33', order_date: '2026-12-16' });
  });
  it('reads an Amazon tab file with total price', () => {
    const text = 'order-id\torder-item-id\tpurchase-date\tsku\tquantity-purchased\titem-price\tship-state\tship-postal-code\n'
      + '402-1\t111\t2026-12-14T10:00:00+05:30\tTK-M\t2\t1998.00\tMAHARASHTRA\t400001\n';
    const rows = parseDelimited(text);
    const { headerRow, map } = detectColumns(rows);
    const out = readOrders(rows, headerRow, map, true);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ order_ref: '111', sku: 'TK-M', qty: 2, price: 99900, pos_state: '27', pincode: '400001', order_date: '2026-12-14' });
  });
  it('falls back to pincode for the state', () => {
    const rows = [['Order Id', 'SKU', 'Quantity', 'Selling Price', 'Pincode'], ['OD1', 'A1', '1', '₹1,050.00', '682001']];
    const d = detectColumns(rows);
    expect(readOrders(rows, d.headerRow, d.map, false)[0]).toMatchObject({ price: 105000, pos_state: '32' });
  });
  it('parses quoted csv', () => {
    expect(parseDelimited('a,b\n"x, y","he said ""hi"""\n')).toEqual([['a', 'b'], ['x, y', 'he said "hi"']]);
  });
  it('reads dates and money', () => {
    expect(toIsoDate('Dec 5, 2026')).toBe('2026-12-05');
    expect(toIsoDate('05-Dec-2026')).toBe('2026-12-05');
    expect(moneyToPaise('Rs. 1,234.5')).toBe(123450);
  });
});

describe('listing', () => {
  it('adds markup, ends in 9, stays under MRP', () => {
    expect(mpPrice(49900, 59900, 0)).toBe(49900);
    expect(mpPrice(50000, 99900, 10)).toBe(55900);
    expect(mpPrice(50000, 52000, 10)).toBe(52000);
    expect(listQty(5, 1)).toBe(4);
    expect(listQty(0, 1)).toBe(0);
  });
});
