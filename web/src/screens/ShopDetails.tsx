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

  useEffect(() => { supabase.from('company').select('*').eq('id', 1).single().then(({ data }) => setC(data)); }, []);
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
    </section>
  );
}
