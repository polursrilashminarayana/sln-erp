import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { looksLikeGstin } from '../lib/format';
import type { Key } from '../lib/i18n';

interface Company {
  name: string; tagline: string | null; gstin: string | null; address: string | null; district: string | null;
  pincode: string | null; phone: string | null; whatsapp: string | null; email: string | null; bill_terms: string | null;
}

const FIELDS: { k: keyof Company; label: Key; multi?: boolean }[] = [
  { k: 'name', label: 'name' }, { k: 'gstin', label: 'gstin' }, { k: 'address', label: 'address', multi: true },
  { k: 'district', label: 'district' }, { k: 'pincode', label: 'pincode' }, { k: 'phone', label: 'phone' },
  { k: 'whatsapp', label: 'whatsapp' }, { k: 'email', label: 'email' }, { k: 'bill_terms', label: 'billTerms', multi: true },
];

export default function ShopDetails() {
  const { t } = useSession();
  const [c, setC] = useState<Company | null>(null);
  const [msg, setMsg] = useState('');

  const [upiId, setUpiId] = useState('');
  const [upiName, setUpiName] = useState('');
  const [maxDisc, setMaxDisc] = useState('10');
  const [credit, setCredit] = useState('');
  const [paper, setPaper] = useState('a4');
  const [msg2, setMsg2] = useState('');
  useEffect(() => {
    supabase.from('company').select('*').eq('id', 1).single().then(({ data }) => setC(data));
    supabase.from('setting').select('key,value').in('key', ['upi_id', 'upi_name', 'cashier_max_discount_pct', 'printer', 'customer_credit_limit']).then(({ data }) => {
      const m = Object.fromEntries((data ?? []).map((x) => [x.key, x.value]));
      setUpiId(String(m.upi_id ?? '')); setUpiName(String(m.upi_name ?? ''));
      setCredit(m.customer_credit_limit ? String(Number(m.customer_credit_limit) / 100) : '');
      setMaxDisc(String(m.cashier_max_discount_pct ?? 10)); setPaper(String((m.printer as { mode?: string })?.mode ?? 'a4'));
    });
  }, []);

  async function saveBilling() {
    if (upiId && !/^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/.test(upiId.trim())) { setMsg2('UPI ID looks wrong, e.g. 9876543210@okaxis'); return; }
    const pct = Number(maxDisc);
    if (Number.isNaN(pct) || pct < 0 || pct > 100) { setMsg2('Discount limit: 0 to 100'); return; }
    const rows = [
      { key: 'upi_id', value: upiId.trim(), owner_only: false },
      { key: 'upi_name', value: upiName.trim(), owner_only: false },
      { key: 'cashier_max_discount_pct', value: pct, owner_only: false },
      { key: 'customer_credit_limit', value: Math.max(0, Math.round((parseFloat(credit) || 0) * 100)), owner_only: false },
      { key: 'printer', value: { mode: paper, thermal_width_mm: paper === 'a4' ? null : parseInt(paper, 10) }, owner_only: false },
    ];
    const { error } = await supabase.from('setting').upsert(rows);
    setMsg2(error ? error.message : t('saved'));
  }
  if (!c) return <p className="muted">{t('loading')}</p>;

  async function save() {
    if (!c) return;
    if (c.gstin && !looksLikeGstin(c.gstin)) { setMsg('GSTIN: 15 characters, e.g. 33ABCDE1234F1Z5'); return; }
    const { error } = await supabase.from('company').update({ ...c, gstin: c.gstin?.trim().toUpperCase() || null }).eq('id', 1);
    setMsg(error ? error.message : t('saved'));
  }

  return (
    <section>
      <h1>{t('shop')}</h1>
      <div className="card form">
        {FIELDS.map((f) => (
          <label key={f.k}>{t(f.label)}
            {f.multi
              ? <textarea rows={2} value={c[f.k] ?? ''} onChange={(e) => setC({ ...c, [f.k]: e.target.value })} />
              : <input value={c[f.k] ?? ''} onChange={(e) => setC({ ...c, [f.k]: e.target.value })} />}
          </label>
        ))}
        <div className="row"><button className="btn primary" onClick={save}>{t('save')}</button><span className="msg">{msg}</span></div>
      </div>
      <h2>{t('billingSettings')}</h2>
      <div className="card form">
        <label>{t('upiId')}<input value={upiId} placeholder="9876543210@okaxis" onChange={(e) => setUpiId(e.target.value)} /></label>
        <label>{t('upiName')}<input value={upiName} onChange={(e) => setUpiName(e.target.value)} /></label>
        <label>{t('cashierMaxDiscount')}<input className="tiny" inputMode="decimal" value={maxDisc} onChange={(e) => setMaxDisc(e.target.value)} /></label>
        <label>{t('creditLimit')}<input className="tiny" inputMode="decimal" value={credit} placeholder="0" onChange={(e) => setCredit(e.target.value)} /></label>
        <label>{t('paper')}
          <select value={paper} onChange={(e) => setPaper(e.target.value)}>
            <option value="a4">A4 (normal printer)</option>
            <option value="80mm">80 mm thermal (3 inch)</option>
            <option value="58mm">58 mm thermal (2 inch)</option>
          </select>
        </label>
        <div className="row"><button className="btn primary" onClick={saveBilling}>{t('save')}</button><span className="msg">{msg2}</span></div>
      </div>
    </section>
  );
}
