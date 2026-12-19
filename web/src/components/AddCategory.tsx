import { useState } from 'react';
import { useSession } from '../lib/session';
import { supabase } from '../lib/supabase';
import type { Masters } from '../lib/catalogue';

/** Add a category without leaving Bulk add: name, under which group, GST rule, HSN and its sizes. */
export default function AddCategory({ m, onSaved, onClose }: { m: Masters; onSaved: (label: string) => void; onClose: () => void }) {
  const { t, isOwner } = useSession();
  const tops = m.categories.filter((c) => !c.parent_id && c.is_active);
  const [name, setName] = useState('');
  const [parent, setParent] = useState('');
  const p = m.categories.find((c) => c.id === parent);
  const [rule, setRule] = useState('');
  const [hsn, setHsn] = useState('');
  const [sizeSet, setSizeSet] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const ruleId = rule || p?.tax_rule_id || '';
  const sizeId = sizeSet || p?.size_set_id || '';
  const hsnOk = !hsn.trim() || /^[0-9]{4,8}$/.test(hsn.trim());

  async function save() {
    const v = name.trim();
    if (!v || !hsnOk) return;
    setBusy(true); setMsg('');
    const { error } = await supabase.from('category').insert({ name: v, parent_id: parent || null, tax_rule_id: ruleId || null,
      hsn_code: hsn.trim() || p?.hsn_code || null, size_set_id: sizeId || null });
    setBusy(false);
    if (error) { setMsg(/duplicate|unique/i.test(error.message) ? t('catExists') : error.message); return; }
    onSaved(p ? `${p.name} › ${v}` : v);
  }

  if (!isOwner) return <div className="card"><p className="small warn-text">{t('catOwnerOnly')}</p><button className="btn ghost mini" onClick={onClose}>✕</button></div>;
  return (
    <div className="card add-cat">
      <div className="row between"><h3>➕ {t('newCategory')}</h3><button className="btn ghost mini" onClick={onClose} aria-label="close">✕</button></div>
      <div className="row gap wrap">
        <label className="small">{t('category')}<input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Leggings / Innerwear / Cut piece" maxLength={60}
          onKeyDown={(e) => { if (e.key === 'Enter') void save(); }} /></label>
        <label className="small">{t('parent')}
          <select value={parent} onChange={(e) => setParent(e.target.value)}>
            <option value="">{t('none')}</option>{tops.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="small">{t('gstRule')}
          <select value={ruleId} onChange={(e) => setRule(e.target.value)}>
            <option value="">—</option>{m.rules.filter((r) => r.is_active).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
        <label className="small">{t('hsn')}<input className={hsnOk ? '' : 'bad'} inputMode="numeric" style={{ width: 110 }} value={hsn} onChange={(e) => setHsn(e.target.value)} placeholder={p?.hsn_code ?? '6204'} /></label>
        <label className="small">{t('sizeSet')}
          <select value={sizeId} onChange={(e) => setSizeSet(e.target.value)}>
            <option value="">—</option>{m.sizeSets.map((z) => <option key={z.id} value={z.id}>{z.name} ({z.sizes.join(', ')})</option>)}</select></label>
      </div>
      <div className="row gap wrap">
        <button className="btn primary" disabled={busy || !name.trim() || !hsnOk} onClick={() => void save()}>✓ {t('save')}</button>
        {!ruleId && <span className="small warn-text">⚠ {t('catNoGst')}</span>}
        {msg && <span className="small warn-text">{msg}</span>}
      </div>
    </div>
  );
}
