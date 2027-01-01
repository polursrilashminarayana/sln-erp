import { useState } from 'react';
import { useSession } from '../lib/session';
import { toPaise } from '../lib/gst';

export interface QuickCat { id: string; label: string; tax_rule_id: string; hsn_code: string | null }
export interface Quick { name: string; price: number; qty: number; cat: QuickCat }

/** Bill an item that is not in the product list: type its name and price. */
export default function QuickItem({ cats, start, onAdd, onClose }: { cats: QuickCat[]; start: string; onAdd: (q: Quick) => void; onClose: () => void }) {
  const { t } = useSession();
  const [name, setName] = useState(start);
  const [price, setPrice] = useState('');
  const [qty, setQty] = useState('1');
  const [catId, setCatId] = useState(() => { try { const k = localStorage.getItem('sln.quickCat') ?? ''; return cats.some((c) => c.id === k) ? k : ''; } catch { return ''; } });
  const [tried, setTried] = useState(false);
  const p = toPaise(price), n = Number(qty), cat = cats.find((c) => c.id === catId);
  const okName = !!name.trim(), okPrice = p > 0 && p <= 100000000, okQty = Number.isInteger(n) && n > 0 && n <= 999;
  function add() {
    setTried(true);
    if (!okName || !okPrice || !okQty || !cat) return;
    try { localStorage.setItem('sln.quickCat', cat.id); } catch { /* ignore */ }
    onAdd({ name: name.trim().replace(/\s+/g, ' '), price: p, qty: n, cat });
  }
  const need = (ok: boolean) => (tried && !ok ? 'need' : '');
  return (
    <div className="modal" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <form className="modal-box" role="dialog" aria-modal="true" aria-label={t('quickItem')} noValidate onSubmit={(e) => { e.preventDefault(); add(); }}>
        <h3>➕ {t('quickItem')}</h3>
        <p className="small muted">{t('quickItemHelp')}</p>
        <label>{t('productName')} *<input autoFocus maxLength={60} className={need(okName)} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <div className="row">
          <label className="grow">{t('sellPriceOne')} (₹) *<input inputMode="decimal" className={need(okPrice)} value={price} onChange={(e) => setPrice(e.target.value)} /></label>
          <label className="grow">{t('qty')} *<input inputMode="numeric" className={need(okQty)} value={qty} onChange={(e) => setQty(e.target.value)} /></label>
        </div>
        <label>{t('quickType')} *
          <select className={need(!!cat)} value={catId} onChange={(e) => setCatId(e.target.value)}>
            <option value="">—</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select></label>
        <div className="row">
          <button type="submit" className="btn primary">✓ {t('addToBill')}</button>
          <button type="button" className="btn" onClick={onClose}>{t('cancel')}</button>
        </div>
      </form>
    </div>
  );
}
