import { useEffect, useMemo, useState } from 'react';
import writeExcelFile from 'write-excel-file/browser';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { fetchAll } from '../lib/fetchAll';
import { rs } from '../lib/gst';
import { gstr1B2cs, gstr1Docs, gstr1Hsn, gstr3b, tallyXml, toTallyVouchers, type Entry, type PurchaseG, type SaleLineG } from '../lib/accounts';

const thisMonth = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 7);
const monthRange = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return [`${m}-01`, `${m}-${String(last).padStart(2, '0')}`] as const;
};
const r2 = (p: number) => Math.round(p) / 100; // paise -> rupees number for Excel

export default function GstScreen() {
  const { t } = useSession();
  const [month, setMonth] = useState(thisMonth());
  const [lines, setLines] = useState<SaleLineG[]>([]);
  const [bills, setBills] = useState<{ bill_no: string; status: string }[]>([]);
  const [cns, setCns] = useState<{ bill_no: string; status: string }[]>([]);
  const [purch, setPurch] = useState<PurchaseG[]>([]);
  const [gstin, setGstin] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tFrom, setTFrom] = useState<string>(monthRange(thisMonth())[0]);
  const [tTo, setTTo] = useState<string>(monthRange(thisMonth())[1]);
  const [daily, setDaily] = useState(true);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    const [from, to] = monthRange(month);
    setLoading(true);
    (async () => {
      const [l, b, c, p, co] = await Promise.all([
        fetchAll<{ hsn_code: string | null; qty: number; gst_rate: number; taxable: number; cgst: number; sgst: number; line_total: number; sale_bill: { bill_no: string; status: string; counter_id: string } }>((a, z) =>
          supabase.from('sale_line').select('hsn_code,qty,gst_rate,taxable,cgst,sgst,line_total,sale_bill!inner(bill_no,status,counter_id,bill_date)')
            .gte('sale_bill.bill_date', from).lte('sale_bill.bill_date', to).order('id').range(a, z) as never),
        fetchAll<{ bill_no: string; status: string }>((a, z) => supabase.from('sale_bill').select('bill_no,status').gte('bill_date', from).lte('bill_date', to).order('bill_no').range(a, z)),
        supabase.from('credit_note').select('cn_no,status,created_at').gte('created_at', `${from}T00:00:00+05:30`).lte('created_at', `${to}T23:59:59+05:30`),
        supabase.from('purchase').select('kind,status,taxable_total,cgst_total,sgst_total,igst_total').gte('entry_date', from).lte('entry_date', to),
        supabase.from('company').select('gstin').eq('id', 1).single(),
      ]);
      setLines(l.data.map((x) => ({ bill_no: x.sale_bill.bill_no, bill_status: x.sale_bill.status, counter: x.sale_bill.counter_id, hsn_code: x.hsn_code, qty: x.qty,
        gst_rate: Number(x.gst_rate), taxable: x.taxable, cgst: x.cgst, sgst: x.sgst, line_total: x.line_total })));
      setBills(b.data); setCns((c.data ?? []).map((x) => ({ bill_no: x.cn_no, status: x.status === 'void' ? 'void' : 'final' })));
      setPurch((p.data as PurchaseG[]) ?? []); setGstin(co.data?.gstin ?? null); setLoading(false);
    })();
  }, [month]);

  const b2cs = useMemo(() => gstr1B2cs(lines), [lines]);
  const hsn = useMemo(() => gstr1Hsn(lines), [lines]);
  const docs = useMemo(() => [...gstr1Docs(bills), ...gstr1Docs(cns)], [bills, cns]);
  const g3b = useMemo(() => gstr3b(lines, purch), [lines, purch]);

  async function excel() {
    const bold = (v: string) => ({ value: v, fontWeight: 'bold' as const });
    await writeExcelFile([
      { sheet: 'GSTR-1 B2CS (7)', data: [[bold('Type'), bold('Place of supply'), bold('Rate %'), bold('Taxable value'), bold('CGST'), bold('SGST'), bold('Cess')],
        ...b2cs.map((r) => ['OE', r.pos, r.rate, r2(r.taxable), r2(r.cgst), r2(r.sgst), 0])] },
      { sheet: 'GSTR-1 HSN (12)', data: [[bold('HSN'), bold('Description'), bold('UQC'), bold('Total quantity'), bold('Total value'), bold('Rate %'), bold('Taxable value'), bold('IGST'), bold('CGST'), bold('SGST'), bold('Cess')],
        ...hsn.map((h) => [h.hsn, '', h.uqc, h.qty, r2(h.value), h.rate, r2(h.taxable), 0, r2(h.cgst), r2(h.sgst), 0])] },
      { sheet: 'GSTR-1 Docs (13)', data: [[bold('Nature of document'), bold('Sr. No. From'), bold('Sr. No. To'), bold('Total number'), bold('Cancelled'), bold('Net issued')],
        ...docs.map((d) => [d.series.startsWith('CN') ? 'Credit Note' : 'Invoices for outward supply', d.from, d.to, d.total, d.cancelled, d.net])] },
      { sheet: 'GSTR-3B', data: [
        [bold('Section'), bold('Taxable value'), bold('IGST'), bold('CGST'), bold('SGST')],
        ['3.1(a) Outward taxable supplies', r2(g3b.outward.taxable), 0, r2(g3b.outward.cgst), r2(g3b.outward.sgst)],
        ['4(A)(5) All other ITC', '', r2(g3b.itc.igst), r2(g3b.itc.cgst), r2(g3b.itc.sgst)],
        ['Tax to pay in cash (estimate)', '', 0, r2(g3b.payable.cgst), r2(g3b.payable.sgst)],
      ] },
    ]).toFile(`SLN-GST-${month}.xlsx`);
  }

  async function tally() {
    setMsg(t('loading'));
    const [{ data: ledgers }, { data: entries }, { data: co }] = await Promise.all([
      supabase.from('ledger').select('id,name,opening_balance,group:ledger_group(name)'),
      fetchAll<Entry>((a, z) => supabase.from('ledger_entry').select('*').gte('entry_date', tFrom).lte('entry_date', tTo).order('entry_date').order('doc_no').order('source_id').order('ledger_id').range(a, z)),
      supabase.from('company').select('name').eq('id', 1).single(),
    ]);
    const ls = (ledgers ?? []) as unknown as { id: string; name: string; opening_balance: number; group: { name: string } }[];
    const nm = new Map(ls.map((l) => [l.id, l.name]));
    const xml = tallyXml(ls.map((l) => ({ name: l.name, group: l.group.name, opening: l.opening_balance })), toTallyVouchers(entries, (id) => nm.get(id) ?? 'Suspense', daily), co?.name ?? '');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([xml], { type: 'application/xml' }));
    a.download = `SLN-Tally-${tFrom}-to-${tTo}.xml`; a.click(); URL.revokeObjectURL(a.href);
    setMsg(`${t('saved')}: ${entries.length} ${t('entries')}`);
  }

  return (
    <section>
      <div className="row between wrap">
        <h1>{t('gstReturns')}</h1>
        <div className="row"><input type="month" value={month} onChange={(e) => setMonth(e.target.value)} style={{ width: 'auto' }} />
          <button className="btn primary" disabled={loading} onClick={excel}>⬇ Excel</button></div>
      </div>
      {!gstin && <p className="warn-text small">⚠ {t('noGstin')}</p>}
      <p className="small muted">{t('gstNote')}</p>
      {loading ? <p className="muted">{t('loading')}</p> : (<>
        <div className="tiles">
          <div className="tile"><div className="tile-label">{t('outputTax')}</div><div className="tile-value">{rs(g3b.outward.cgst + g3b.outward.sgst)}</div></div>
          <div className="tile"><div className="tile-label">{t('gstInput')}</div><div className="tile-value">{rs(g3b.itc.cgst + g3b.itc.sgst + g3b.itc.igst)}</div></div>
          <div className="tile"><div className="tile-label">{t('taxToPay')}</div><div className="tile-value">{rs(g3b.payable.total)}</div></div>
        </div>
        <div className="card flush"><h3 className="pad">GSTR-1 · {t('table7')}</h3>
          <table className="list"><thead><tr><th>{t('placeOfSupply')}</th><th className="num">{t('rate')}</th><th className="num">{t('taxable')}</th><th className="num">CGST</th><th className="num">SGST</th></tr></thead>
            <tbody>{b2cs.map((r) => <tr key={r.rate}><td>{r.pos}</td><td className="num">{r.rate}%</td><td className="num">{rs(r.taxable)}</td><td className="num">{rs(r.cgst)}</td><td className="num">{rs(r.sgst)}</td></tr>)}
              {b2cs.length === 0 && <tr><td colSpan={5} className="muted pad">{t('nothingYet')}</td></tr>}</tbody></table></div>
        <div className="card flush"><h3 className="pad">GSTR-1 · {t('table12')}</h3>
          <table className="list"><thead><tr><th>HSN</th><th className="num">{t('rate')}</th><th className="num">{t('qty')}</th><th className="num">{t('totalValue')}</th><th className="num">{t('taxable')}</th><th className="num">CGST</th><th className="num">SGST</th></tr></thead>
            <tbody>{hsn.map((h) => <tr key={h.hsn + h.rate}><td className="mono">{h.hsn || <span className="bad-text">{t('missingHsn')}</span>}</td><td className="num">{h.rate}%</td><td className="num">{h.qty}</td><td className="num">{rs(h.value)}</td><td className="num">{rs(h.taxable)}</td><td className="num">{rs(h.cgst)}</td><td className="num">{rs(h.sgst)}</td></tr>)}</tbody></table></div>
        <div className="card flush"><h3 className="pad">GSTR-1 · {t('table13')}</h3>
          <table className="list"><thead><tr><th>{t('series')}</th><th>{t('from')}</th><th>{t('to')}</th><th className="num">{t('total')}</th><th className="num">{t('cancelled')}</th><th className="num">{t('netIssued')}</th></tr></thead>
            <tbody>{docs.map((d) => <tr key={d.series}><td className="mono">{d.series}</td><td className="mono small">{d.from}</td><td className="mono small">{d.to}</td><td className="num">{d.total}</td><td className="num">{d.cancelled}</td><td className="num">{d.net}</td></tr>)}</tbody></table></div>
        <div className="card totals narrow-left"><h3>GSTR-3B</h3>
          <div className="tl"><span>3.1(a) {t('taxable')}</span><span>{rs(g3b.outward.taxable)}</span></div>
          <div className="tl"><span>3.1(a) CGST + SGST</span><span>{rs(g3b.outward.cgst + g3b.outward.sgst)}</span></div>
          <div className="tl"><span>4(A)(5) ITC IGST / CGST / SGST</span><span>{rs(g3b.itc.igst)} / {rs(g3b.itc.cgst)} / {rs(g3b.itc.sgst)}</span></div>
          <div className="tl net"><span>{t('taxToPay')}</span><span>{rs(g3b.payable.total)}</span></div>
          {(g3b.carryForward.igst + g3b.carryForward.cgst + g3b.carryForward.sgst) > 0 &&
            <div className="tl small"><span>{t('creditCarried')}</span><span>{rs(g3b.carryForward.igst + g3b.carryForward.cgst + g3b.carryForward.sgst)}</span></div>}
        </div>
      </>)}

      <h2>{t('tallyExport')}</h2>
      <div className="card row wrap">
        <label className="inline">{t('from')} <input type="date" value={tFrom} onChange={(e) => setTFrom(e.target.value)} style={{ width: 'auto' }} /></label>
        <label className="inline">{t('to')} <input type="date" value={tTo} onChange={(e) => setTTo(e.target.value)} style={{ width: 'auto' }} /></label>
        <label className="inline small"><input type="checkbox" checked={daily} onChange={(e) => setDaily(e.target.checked)} style={{ width: 'auto' }} /> {t('dailySales')}</label>
        <button className="btn primary" onClick={tally}>⬇ Tally XML</button>
        {msg && <span className="msg">{msg}</span>}
        <p className="small muted span2">{t('tallyHelp')}</p>
      </div>
    </section>
  );
}
