import { useEffect, useState } from 'react';
import { colourHex, titleCase } from '../lib/colourNames';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { loadMasters, type Masters } from '../lib/catalogue';
import { rs } from '../lib/gst';

type Tab = 'categories' | 'brands' | 'sizes' | 'colours' | 'gst';

export default function MastersScreen() {
  const { t } = useSession();
  const [m, setM] = useState<Masters | null>(null);
  const [tab, setTab] = useState<Tab>('categories');
  const [msg, setMsg] = useState('');

  const load = async () => setM(await loadMasters());
  useEffect(() => { void load(); }, []);

  async function run(p: PromiseLike<{ error: { message: string } | null }>) {
    const { error } = await p;
    setMsg(error ? error.message : t('saved'));
    await load();
  }

  if (!m) return <p className="muted">{t('loading')}</p>;
  const tabs: [Tab, string][] = [['categories', t('category')], ['brands', t('brand')], ['sizes', t('sizes')], ['colours', t('colours')], ['gst', 'GST']];

  return (
    <section>
      <h1>{t('masters')}</h1>
      <div className="tabs">
        {tabs.map(([k, label]) => <button key={k} className={tab === k ? 'tab on' : 'tab'} onClick={() => { setTab(k); setMsg(''); }}>{label}</button>)}
      </div>

      {tab === 'categories' && <Categories m={m} run={run} />}

      {tab === 'brands' && (
        <div className="card">
          <AddRow placeholder={t('newBrand')} onAdd={(v) => run(supabase.from('brand').insert({ name: v }))} />
          <table><tbody>
            {m.brands.map((b) => (
              <tr key={b.id}>
                <td><input defaultValue={b.name} onBlur={(e) => e.target.value.trim() && e.target.value !== b.name && run(supabase.from('brand').update({ name: e.target.value.trim() }).eq('id', b.id))} /></td>
                <td><Toggle on={b.is_active} onClick={() => run(supabase.from('brand').update({ is_active: !b.is_active }).eq('id', b.id))} /></td>
              </tr>
            ))}
          </tbody></table>
        </div>
      )}

      {tab === 'sizes' && (
        <div className="card">
          <AddRow placeholder={`${t('newSizeSet')} — e.g. Blouse: 32, 34, 36, 38`} onAdd={(v) => {
            const [name, list] = v.includes(':') ? v.split(':') : [v, ''];
            const sizes = list.split(',').map((s) => s.trim()).filter(Boolean);
            return run(supabase.from('size_set').insert({ name: name.trim(), sizes: sizes.length ? sizes : ['Free'] }));
          }} />
          <table>
            <thead><tr><th>{t('name')}</th><th>{t('sizesComma')}</th></tr></thead>
            <tbody>
              {m.sizeSets.map((s) => (
                <tr key={s.id}>
                  <td><input defaultValue={s.name} onBlur={(e) => e.target.value.trim() && e.target.value !== s.name && run(supabase.from('size_set').update({ name: e.target.value.trim() }).eq('id', s.id))} /></td>
                  <td><input defaultValue={s.sizes.join(', ')} onBlur={(e) => {
                    const sizes = e.target.value.split(',').map((x) => x.trim()).filter(Boolean);
                    if (sizes.length && sizes.join(',') !== s.sizes.join(',')) void run(supabase.from('size_set').update({ sizes }).eq('id', s.id));
                  }} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'colours' && (
        <div className="card">
          <AddRow placeholder={t('newColour')} onAdd={(v) => run(supabase.from('colour').insert({ name: titleCase(v), hex: colourHex(v) }))} />
          <div className="colour-grid">
            {m.colours.map((c) => (
              <div key={c.id} className="colour-item">
                <input type="color" value={c.hex ?? '#999999'} aria-label={c.name}
                  onChange={(e) => run(supabase.from('colour').update({ hex: e.target.value }).eq('id', c.id))} />
                <input defaultValue={c.name} onBlur={(e) => e.target.value.trim() && e.target.value !== c.name && run(supabase.from('colour').update({ name: e.target.value.trim() }).eq('id', c.id))} />
                <Toggle on={c.is_active} onClick={() => run(supabase.from('colour').update({ is_active: !c.is_active }).eq('id', c.id))} />
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'gst' && (
        <div className="card">
          <p className="muted small">{t('auditorNote')}</p>
          <table>
            <thead><tr><th>{t('name')}</th><th>{t('rateLow')}</th><th>{t('rateHigh')}</th><th>{t('limitRs')}</th></tr></thead>
            <tbody>
              {m.rules.map((r) => (
                <tr key={r.id}>
                  <td><input defaultValue={r.name} onBlur={(e) => e.target.value !== r.name && run(supabase.from('tax_rule').update({ name: e.target.value }).eq('id', r.id))} />
                    <div className="muted small">{r.note}</div></td>
                  <td><input className="tiny" defaultValue={r.rate_low} onBlur={(e) => Number(e.target.value) !== r.rate_low && run(supabase.from('tax_rule').update({ rate_low: Number(e.target.value) }).eq('id', r.id))} /></td>
                  <td>{r.rate_high ?? '—'}</td>
                  <td>{r.threshold_paise ? rs(r.threshold_paise) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <AddRow placeholder="New rule name" onAdd={(v) => run(supabase.from('tax_rule').insert({ name: v, rate_low: 5 }))} />
        </div>
      )}
      <span className="msg">{msg}</span>
    </section>
  );
}

function Categories({ m, run }: { m: Masters; run: (p: PromiseLike<{ error: { message: string } | null }>) => Promise<void> }) {
  const { t } = useSession();
  const tops = m.categories.filter((c) => !c.parent_id);
  const [parent, setParent] = useState(tops[0]?.id ?? '');
  return (
    <div className="card">
      <p className="muted small">{t('auditorNote')}</p>
      <div className="row wrap">
        <select value={parent} onChange={(e) => setParent(e.target.value)}>
          <option value="">{t('parent')}: {t('none')}</option>
          {tops.map((c) => <option key={c.id} value={c.id}>{t('parent')}: {c.name}</option>)}
        </select>
        <AddRow placeholder={t('newCategory')} onAdd={(v) => {
          const p = m.categories.find((c) => c.id === parent);
          return run(supabase.from('category').insert({ name: v, parent_id: parent || null, tax_rule_id: p?.tax_rule_id ?? null }));
        }} />
      </div>
      <table>
        <thead><tr><th>{t('category')}</th><th>{t('hsn')}</th><th>{t('gstRule')}</th><th>{t('sizeSet')}</th></tr></thead>
        <tbody>
          {tops.map((top) => [top, ...m.categories.filter((c) => c.parent_id === top.id)]).flat().map((c) => (
            <tr key={c.id} className={c.parent_id ? '' : 'group-row'}>
              <td className={c.parent_id ? 'indent' : ''}>
                <input defaultValue={c.name} onBlur={(e) => e.target.value.trim() && e.target.value !== c.name && run(supabase.from('category').update({ name: e.target.value.trim() }).eq('id', c.id))} />
              </td>
              <td><input className="tiny" defaultValue={c.hsn_code ?? ''} onBlur={(e) => {
                const v = e.target.value.trim();
                if (v !== (c.hsn_code ?? '')) void run(supabase.from('category').update({ hsn_code: v || null }).eq('id', c.id));
              }} /></td>
              <td><select value={c.tax_rule_id ?? ''} onChange={(e) => run(supabase.from('category').update({ tax_rule_id: e.target.value || null }).eq('id', c.id))}>
                <option value="">—</option>{m.rules.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select></td>
              <td><select value={c.size_set_id ?? ''} onChange={(e) => run(supabase.from('category').update({ size_set_id: e.target.value || null }).eq('id', c.id))}>
                <option value="">—</option>{m.sizeSets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AddRow({ placeholder, onAdd }: { placeholder: string; onAdd: (v: string) => Promise<void> }) {
  const { t } = useSession();
  const [v, setV] = useState('');
  return (
    <form className="row addrow" onSubmit={async (e) => { e.preventDefault(); if (v.trim()) { await onAdd(v.trim()); setV(''); } }}>
      <input value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} />
      <button className="btn">+ {t('add')}</button>
    </form>
  );
}

function Toggle({ on, onClick }: { on: boolean; onClick: () => void }) {
  const { t } = useSession();
  return <button type="button" className={on ? 'chip on' : 'chip'} onClick={onClick}>{on ? t('active') : t('inactive')}</button>;
}

