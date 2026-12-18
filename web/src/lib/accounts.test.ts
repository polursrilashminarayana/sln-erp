import { describe, expect, it } from 'vitest';
import {
  autoMatch, drcr, groupDocs, gstr1B2cs, gstr1Eco, gstr1Docs, gstr1Hsn, gstr3b, parseBankCsv, profitLoss, runningBalance, tallyXml, toIsoDate,
  toTallyVouchers, type Entry, type LedgerTotal, type SaleLineG,
} from './accounts';

const e = (o: Partial<Entry>): Entry => ({ entry_date: '2026-12-18', source_type: 'sale', source_id: 'b1', doc_no: 'SLN/A/26-27/0001', ledger_id: 'cash', amount: 0, narration: 'Sale', ...o });

describe('books', () => {
  it('Dr / Cr', () => { expect(drcr(150000)).toBe('₹1,500 Dr'); expect(drcr(-22000)).toBe('₹220 Cr'); expect(drcr(0)).toBe('₹0'); });
  it('groups entries into documents and runs balances', () => {
    const es = [e({ amount: 22000 }), e({ ledger_id: 'sales', amount: -20952 }), e({ ledger_id: 'cgst', amount: -524 }), e({ ledger_id: 'sgst', amount: -524 }),
      e({ source_id: 'v1', source_type: 'voucher', doc_no: 'PV/26-27/0001', entry_date: '2026-12-17', amount: -1500000 })];
    const docs = groupDocs(es);
    expect(docs.map((d) => [d.doc_no, d.lines.length, d.lines.reduce((a, l) => a + l.amount, 0)])).toEqual([['PV/26-27/0001', 1, -1500000], ['SLN/A/26-27/0001', 4, 0]]);
    const rb = runningBalance(5000000, es.filter((x) => x.ledger_id === 'cash'));
    expect(rb.map((x) => x.balance)).toEqual([3500000, 3522000]);
  });
});

describe('profit & loss', () => {
  const tl = (name: string, group_name: string, nature: LedgerTotal['nature'], debit: number, credit: number): LedgerTotal =>
    ({ ledger_id: name, name, group_name, nature, opening: 0, debit, credit, closing: debit - credit });
  it('trading and P&L', () => {
    const p = profitLoss([
      tl('Sales @5%', 'Sales Accounts', 'income', 0, 1264714), tl('Purchase @5%', 'Purchase Accounts', 'expense', 2260000, 26000),
      tl('Freight Inward', 'Direct Expenses', 'expense', 30000, 0), tl('Rent', 'Indirect Expenses', 'expense', 1500000, 0),
      tl('Round Off', 'Indirect Expenses', 'expense', 0, 50), tl('Cash', 'Cash-in-Hand', 'asset', 5000000, 0),
    ], 2149030, 3341742);
    expect(p).toMatchObject({ sales: 1264714, purchases: 2234000, directExpenses: 30000, grossProfit: 1264714 + 3341742 - 2149030 - 2234000 - 30000, indirectExpenses: 1499950 });
    expect(p.netProfit).toBe(p.grossProfit - 1499950);
  });
});

describe('GST', () => {
  const l = (o: Partial<SaleLineG>): SaleLineG => ({ bill_no: 'SLN/A/26-27/0001', bill_status: 'final', counter: 'A', hsn_code: '6104', qty: 1, gst_rate: 5, taxable: 20952, cgst: 524, sgst: 524, line_total: 22000, ...o });
  const lines = [l({}), l({ qty: 2, taxable: 41581, cgst: 1039, sgst: 1040, line_total: 43660 }), l({ hsn_code: '5007', taxable: 1181276, cgst: 29532, sgst: 29532, line_total: 1240340 }),
    l({ qty: -1, taxable: -20952, cgst: -524, sgst: -524, line_total: -22000 }), l({ gst_rate: 18, hsn_code: '6204', taxable: 254237, cgst: 22881, sgst: 22882, line_total: 300000 }),
    l({ bill_status: 'void', taxable: 99999 })];
  it('B2CS by rate (returns reduce it, cancelled bills left out)', () => {
    expect(gstr1B2cs(lines)).toEqual([
      { rate: 5, pos: '33-Tamil Nadu', type: 'OE', eco_gstin: '', taxable: 20952 + 41581 + 1181276 - 20952, igst: 0, cgst: 524 + 1039 + 29532 - 524, sgst: 524 + 1040 + 29532 - 524 },
      { rate: 18, pos: '33-Tamil Nadu', type: 'OE', eco_gstin: '', taxable: 254237, igst: 0, cgst: 22881, sgst: 22882 },
    ]);
  });
  it('HSN summary', () => {
    expect(gstr1Hsn(lines).map((h) => [h.hsn, h.rate, h.qty, h.taxable])).toEqual([['5007', 5, 1, 1181276], ['6104', 5, 2, 41581], ['6204', 18, 1, 254237]]);
  });
  it('documents issued', () => {
    expect(gstr1Docs([{ bill_no: 'SLN/A/26-27/0003', status: 'final' }, { bill_no: 'SLN/A/26-27/0001', status: 'final' }, { bill_no: 'SLN/A/26-27/0002', status: 'void' }, { bill_no: 'SLN/B/26-27/0001', status: 'final' }]))
      .toEqual([{ series: 'SLN/A/26-27/', from: 'SLN/A/26-27/0001', to: 'SLN/A/26-27/0003', total: 3, cancelled: 1, net: 2 }, { series: 'SLN/B/26-27/', from: 'SLN/B/26-27/0001', to: 'SLN/B/26-27/0001', total: 1, cancelled: 0, net: 1 }]);
  });
  it('GSTR-3B: tax to pay after input credit', () => {
    const g = gstr3b([l({ cgst: 30000, sgst: 30000 })], [
      { kind: 'purchase', status: 'final', taxable_total: 0, cgst_total: 10000, sgst_total: 10000, igst_total: 5000 },
      { kind: 'return', status: 'final', taxable_total: 0, cgst_total: 1000, sgst_total: 1000, igst_total: 0 },
      { kind: 'purchase', status: 'void', taxable_total: 0, cgst_total: 99999, sgst_total: 99999, igst_total: 0 }]);
    expect(g.itc).toEqual({ igst: 5000, cgst: 9000, sgst: 9000 });
    expect(g.payable).toEqual({ igst: 0, cgst: 16000, sgst: 21000, total: 37000 });
  });
  it('inter-state marketplace sales: IGST by state, type E with the marketplace GSTIN, set-off', () => {
    const ms = [l({}), l({ pos_state: '29', channel: 'meesho', cgst: 0, sgst: 0, igst: 2381, taxable: 47619 }),
      l({ pos_state: '29', channel: 'meesho', cgst: 0, sgst: 0, igst: 1000, taxable: 20000 }), l({ channel: 'meesho', taxable: 10000, cgst: 250, sgst: 250 })];
    const eco = { meesho: '29AAICF1234A1ZX' };
    const b = gstr1B2cs(ms, eco);
    expect(b.map((r) => [r.pos, r.type, r.eco_gstin, r.taxable, r.igst])).toEqual([
      ['29-Karnataka', 'E', '29AAICF1234A1ZX', 67619, 3381], ['33-Tamil Nadu', 'OE', '', 20952, 0], ['33-Tamil Nadu', 'E', '29AAICF1234A1ZX', 10000, 0]]);
    expect(gstr1Eco(ms, eco)).toEqual([{ channel: 'meesho', eco_gstin: '29AAICF1234A1ZX', taxable: 77619, igst: 3381, cgst: 250, sgst: 250 }]);
    const g = gstr3b(ms, [{ kind: 'purchase', status: 'final', taxable_total: 0, cgst_total: 500, sgst_total: 500, igst_total: 1000 }]);
    // IGST credit 1000 → IGST; CGST credit 500 → CGST; SGST credit 500 → SGST
    expect(g.payable).toEqual({ igst: 2381, cgst: 274, sgst: 274, total: 2929 });
  });
});

describe('Tally', () => {
  it('daily sales voucher, balanced, debit is negative in Tally', () => {
    const es = [e({ amount: 22000 }), e({ ledger_id: 'sales', amount: -20952 }), e({ ledger_id: 'cgst', amount: -524 }), e({ ledger_id: 'sgst', amount: -524 }),
      e({ source_id: 'b2', doc_no: 'SLN/A/26-27/0002', amount: 11000 }), e({ source_id: 'b2', ledger_id: 'sales', amount: -10476 }), e({ source_id: 'b2', ledger_id: 'cgst', amount: -262 }), e({ source_id: 'b2', ledger_id: 'sgst', amount: -262 })];
    const names: Record<string, string> = { cash: 'Cash', sales: 'Sales @5%', cgst: 'Output CGST', sgst: 'Output SGST' };
    const vs = toTallyVouchers(es, (id) => names[id]);
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ type: 'Sales', number: 'SALES-2026-12-18' });
    expect(vs[0].lines.reduce((a, x) => a + x.amount, 0)).toBe(0);
    const xml = tallyXml([{ name: 'Cash', group: 'Cash-in-Hand', opening: 5000000 }], vs, 'Sri Lashmi Narayana');
    expect(xml).toContain('<LEDGERNAME>Cash</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-330.00</AMOUNT>');
    expect(xml).toContain('<LEDGERNAME>Sales @5%</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>314.28</AMOUNT>');
    expect(xml).toContain('<OPENINGBALANCE>-50000.00</OPENINGBALANCE>');
    expect(xml).toContain('<DATE>20261218</DATE>');
  });
});

describe('bank statement', () => {
  it('reads Indian bank CSVs', () => {
    expect(toIsoDate('18/12/2026')).toBe('2026-12-18');
    expect(toIsoDate('18-Dec-26')).toBe('2026-12-18');
    expect(toIsoDate('2026-12-18')).toBe('2026-12-18');
    expect(toIsoDate('Opening balance')).toBeNull();
    const r = parseBankCsv('Account statement\nDate,Narration,Chq/Ref No,Withdrawal Amt,Deposit Amt,Closing Balance\n18/12/2026,UPI/9876543210/SLN,UTR1,,"12,840.00",50000\n19/12/2026,NEFT TEST AGENCY,UTR2,"10,000.00",,40000\n,Total,,,,\n');
    expect(r.problems).toEqual([]);
    expect(r.lines).toEqual([
      { line_date: '2026-12-18', description: 'UPI/9876543210/SLN', amount: 1284000, ref: 'UTR1' },
      { line_date: '2026-12-19', description: 'NEFT TEST AGENCY', amount: -1000000, ref: 'UTR2' },
    ]);
  });
  it('matches by amount within 3 days, each entry once', () => {
    const m = autoMatch(
      [{ id: 1, line_date: '2026-12-18', amount: 1284000 }, { id: 2, line_date: '2026-12-20', amount: -1000000 }, { id: 3, line_date: '2026-12-25', amount: 500 }],
      [{ key: 'sale:b1:1284000', entry_date: '2026-12-18', amount: 1284000, doc_no: '', narration: '' },
       { key: 'sp:p1:-1000000', entry_date: '2026-12-19', amount: -1000000, doc_no: '', narration: '' },
       { key: 'sale:b9:500', entry_date: '2026-12-01', amount: 500, doc_no: '', narration: '' }]);
    expect([...m.entries()]).toEqual([[1, 'sale:b1:1284000'], [2, 'sp:p1:-1000000']]);
  });
});
