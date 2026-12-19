import { useRef, useState } from 'react';
import { useSession } from '../lib/session';
import { useAiCfg } from '../lib/aiCfg';
import { askJson, fileToPart } from '../lib/ai';
import { bestMatches } from '../lib/aiMatch';
import type { CatalogueRow } from '../lib/catalogue';
import { rs } from '../lib/gst';

export interface BillLine { description: string; sku?: string; hsn?: string; size?: string; colour?: string; qty: number; rate: number; gst_rate: number; amount?: number }
export interface ReadBill {
  supplier_name?: string; supplier_gstin?: string; bill_no?: string; bill_date?: string; prices_include_gst?: boolean;
  other_charges?: number; total?: number; lines: BillLine[];
}
export interface Picked { row: CatalogueRow; qty: number; cost: number; gst: number }

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    supplier_name: { type: 'STRING' }, supplier_gstin: { type: 'STRING', description: '15-character GSTIN of the SELLER, if printed' },
    bill_no: { type: 'STRING' }, bill_date: { type: 'STRING', description: 'YYYY-MM-DD' },
    prices_include_gst: { type: 'BOOLEAN', description: 'true only if the per-piece rates already include GST' },
    other_charges: { type: 'NUMBER', description: 'freight / packing / transport in rupees before GST, 0 if none' },
    total: { type: 'NUMBER', description: 'grand total of the bill in rupees' },
    lines: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
      description: { type: 'STRING' }, sku: { type: 'STRING', description: 'item / style / design code if printed' }, hsn: { type: 'STRING' },
      size: { type: 'STRING' }, colour: { type: 'STRING' }, qty: { type: 'NUMBER', description: 'pieces' },
      rate: { type: 'NUMBER', description: 'price per piece in rupees as printed' }, gst_rate: { type: 'NUMBER', description: 'GST % for the line (0, 5, 12, 18 or 28)' },
      amount: { type: 'NUMBER' } }, required: ['description', 'qty', 'rate'] } },
  },
  required: ['lines'],
};
const SYSTEM = 'You read Indian GST purchase invoices for a clothing shop. Copy what is printed; never invent lines. One output line per printed item line '
  + '(if one printed line lists several sizes with separate quantities, make one line per size). Quantities in pieces (convert dozens: 1 dozen = 12). '
  + 'Rates and amounts in rupees as numbers without commas. If GST is shown only as a total, use the rate printed (CGST 2.5% + SGST 2.5% = 5).';

/** "Scan supplier bill": photo or PDF → supplier, bill no, date and lines matched to the shop's items. */
export default function ScanBill({ rows, onRead }: { rows: CatalogueRow[]; onRead: (bill: ReadBill, picked: Picked[], unmatched: { line: BillLine; options: CatalogueRow[] }[]) => void }) {
  const { t } = useSession();
  const { cfg } = useAiCfg();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function read(f: File) {
    if (!cfg?.gemini_key) return setMsg(t('aiNeedsKey'));
    setBusy(true); setMsg(t('readingBill'));
    try {
      const bill = await askJson<ReadBill>(cfg, [await fileToPart(f, 2000), { text: 'Read this supplier bill.' }], SCHEMA, SYSTEM);
      const picked: Picked[] = []; const unmatched: { line: BillLine; options: CatalogueRow[] }[] = [];
      for (const l of bill.lines ?? []) {
        const qty = Math.round(Number(l.qty) || 0);
        if (qty <= 0) continue;
        const m = bestMatches({ text: l.description, sku: l.sku, size: l.size, colour: l.colour }, rows);
        const gst = [0, 5, 12, 18, 28].includes(Number(l.gst_rate)) ? Number(l.gst_rate) : 5;
        if (m.sure) picked.push({ row: m.list[0].r, qty, cost: Math.round((Number(l.rate) || 0) * 100), gst });
        else unmatched.push({ line: { ...l, qty, gst_rate: gst }, options: m.list.map((x) => x.r) });
      }
      onRead(bill, picked, unmatched);
      setMsg(`${t('billRead')}: ${picked.length} ${t('matched')}${unmatched.length ? `, ${unmatched.length} ${t('toCheck')}` : ''}${bill.total ? ` · ${t('billTotal')} ${rs(Math.round(bill.total * 100))}` : ''}`);
    } catch (e) { setMsg((e as Error).message); }
    setBusy(false);
  }

  return (
    <span className="scan-bill">
      <button className="btn" disabled={busy} onClick={() => input.current?.click()}>📷 {busy ? t('readingBill') : t('scanBill')}</button>
      <input ref={input} type="file" accept="image/*,application/pdf" hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ''; }} />
      {msg && <span className="small muted"> {msg}</span>}
    </span>
  );
}
