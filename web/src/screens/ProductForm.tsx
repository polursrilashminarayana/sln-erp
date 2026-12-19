import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { loadCards, type CardSetup } from '../lib/cards';
import { COLOUR_NAMES, colourHex, titleCase } from '../lib/colourNames';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import PhotoFill, { type PhotoGuess } from '../components/PhotoFill';
import { typicalPrice } from '../lib/aiMatch';
import { fetchAll } from '../lib/fetchAll';
import type { CatalogueRow } from '../lib/catalogue';
import { categoryOptions, fillSku, SKU_RE, type Category, type Colour, type Masters } from '../lib/catalogue';
import { greyZoneRange, gstForPiece, rs, toPaise } from '../lib/gst';
import { discountOf, priceFromFlat, priceFromPercent } from '../lib/pricing';

interface Cell { id?: string; sku: string; qty: string; stock?: number }
const NO_COLOUR = '_none';
const key = (size: string, colour: string) => `${size}|${colour}`;

export default function ProductForm({ masters: mastersProp, productId, onDone }:
  { masters: Masters; productId: string | null; onDone: (changed: boolean) => void }) {
  const { t } = useSession();
  // local copy so things added here (+ Add) show up at once
  const [masters, setMasters] = useState<Masters>(mastersProp);
  useEffect(() => setMasters(mastersProp), [mastersProp]);
  const [adding, setAdding] = useState<'' | 'category' | 'size' | 'colour'>('');
  const [newName, setNewName] = useState('');
  const [newParent, setNewParent] = useState('');
  const [newHex, setNewHex] = useState('#cccccc');
  const [hexTouched, setHexTouched] = useState(false);
  const cats = useMemo(() => categoryOptions(masters.categories), [masters]);

  const [brand, setBrand] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [sizeSetId, setSizeSetId] = useState('');
  const [sizes, setSizes] = useState<string[]>([]);
  const [colourIds, setColourIds] = useState<string[]>([]);
  const [mrp, setMrp] = useState('');
  const [price, setPrice] = useState('');
  const [cost, setCost] = useState('');
  const [minStock, setMinStock] = useState('');
  const [maxStock, setMaxStock] = useState('');
  const [discPct, setDiscPct] = useState('');
  const [discFlat, setDiscFlat] = useState('');
  const [ruleId, setRuleId] = useState('');
  const [hsn, setHsn] = useState('');
  const [cells, setCells] = useState<Record<string, Cell>>({});
  const [prefix, setPrefix] = useState<Record<string, string>>({});
  const [codes, setCodes] = useState<Record<string, string>>({});
  // saved SKU rule + brand colour cards fill the size prefixes and colour codes (you can still change them)
  const [cardSetup, setCardSetup] = useState<CardSetup | null>(null);
  useEffect(() => { void loadCards().then(setCardSetup); }, []);
  useEffect(() => {
    if (!cardSetup?.rule.on) return;
    setPrefix((p) => ({ ...cardSetup.rule.prefixes, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== '')) }));
  }, [cardSetup]);
  useEffect(() => {
    if (!cardSetup) return;
    const b = brand.trim().toLowerCase();
    setCodes((cur) => {
      const next = { ...cur };
      for (const ck of colourIds) {
        if (next[ck]) continue;
        const c = cardSetup.cards.find((x) => x.colour_id === ck && x.brand.toLowerCase() === b) ?? cardSetup.cards.find((x) => x.colour_id === ck && !x.brand);
        if (c) next[ck] = c.card_no;
      }
      return next;
    });
  }, [cardSetup, brand, colourIds]);
  const [colourFilter, setColourFilter] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(productId == null);
  const [priceHint, setPriceHint] = useState<number | null>(null);

  async function fillFromPhoto(g: PhotoGuess) {
    if (g.name) setName(g.name);
    if (g.brand) setBrand(g.brand);
    if (g.description) setDescription(g.description);
    const cat = cats.find((c) => c.label.toLowerCase() === (g.category ?? '').toLowerCase())
      ?? cats.find((c) => (g.category ?? '').toLowerCase().endsWith(c.cat.name.toLowerCase()));
    if (cat) chooseCategory(cat.id);
    // colours the photo shows that are not in your list yet are added with their swatch (Rama Green, Onion Pink …)
    const newOnes = (g.colours ?? []).map((n) => n.trim()).filter((n) => n && !masters.colours.some((c) => c.name.toLowerCase() === n.toLowerCase()));
    let all = masters.colours;
    if (newOnes.length) {
      const { data } = await supabase.from('colour').insert(newOnes.map((n) => ({ name: titleCase(n), hex: colourHex(n) ?? '#cccccc' }))).select('*');
      if (data?.length) { all = [...all, ...(data as Colour[])].sort((a, b) => a.name.localeCompare(b.name)); setMasters((m) => ({ ...m, colours: all })); }
    }
    const ids = (g.colours ?? []).map((n) => all.find((c) => c.name.toLowerCase() === n.trim().toLowerCase())?.id).filter(Boolean) as string[];
    if (ids.length) setColourIds((cur) => [...new Set([...cur, ...ids])]);
    if (cat) {
      const { data } = await fetchAll<CatalogueRow>((a, b) => supabase.from('catalogue').select('*').eq('category_id', cat.id).order('product_id').range(a, b));
      setPriceHint(typicalPrice(data, cat.id));
    }
  }

  // load existing product
  useEffect(() => {
    if (!productId) return;
    (async () => {
      const [{ data: p }, { data: vs }, { data: st }] = await Promise.all([
        supabase.from('product').select('*, brand(name)').eq('id', productId).single(),
        supabase.from('product_variant').select('*, variant_cost(cost_paise)').eq('product_id', productId),
        supabase.from('catalogue').select('variant_id,stock_qty').eq('product_id', productId),
      ]);
      if (!p) return;
      setBrand(p.brand?.name ?? ''); setName(p.name); setDescription(p.description ?? '');
      setCategoryId(p.category_id); setSizeSetId(p.size_set_id ?? '');
      setMrp(String(p.mrp_paise / 100)); setPrice(String(p.price_paise / 100));
      showDiscount(p.mrp_paise, p.price_paise);
      setRuleId(p.tax_rule_id ?? ''); setHsn(p.hsn_code ?? '');
      const stock = Object.fromEntries((st ?? []).map((s) => [s.variant_id, s.stock_qty]));
      const c: Record<string, Cell> = {}; const sz: string[] = []; const cl: string[] = [];
      for (const v of vs ?? []) {
        const ck = v.colour_id ?? NO_COLOUR;
        c[key(v.size, ck)] = { id: v.id, sku: v.sku, qty: '', stock: stock[v.id] ?? 0 };
        if (!sz.includes(v.size)) sz.push(v.size);
        if (!cl.includes(ck)) cl.push(ck);
        if (v.reorder_level) setMinStock(String(v.reorder_level));
        if (v.max_stock != null) setMaxStock(String(v.max_stock));
        const vc = Array.isArray(v.variant_cost) ? v.variant_cost[0] : v.variant_cost;
        if (vc?.cost_paise != null) setCost(String(vc.cost_paise / 100));
      }
      const set = mastersProp.sizeSets.find((s) => s.id === p.size_set_id);
      setSizes(set ? set.sizes.filter((s) => sz.includes(s)).concat(sz.filter((s) => !set.sizes.includes(s))) : sz);
      setColourIds(cl); setCells(c); setLoaded(true);
    })();
  }, [productId, mastersProp]);

  const category = masters.categories.find((c) => c.id === categoryId);
  const sizeSet = masters.sizeSets.find((s) => s.id === sizeSetId);
  const effectiveRule = masters.rules.find((r) => r.id === (ruleId || category?.tax_rule_id));
  const pricePaise = toPaise(price);
  const gst = effectiveRule && !Number.isNaN(pricePaise) && pricePaise > 0 ? gstForPiece(pricePaise, effectiveRule) : null;
  const grey = effectiveRule ? greyZoneRange(effectiveRule) : null;

  // ----- MRP / discount / selling price stay in step -----
  const asText = (paise: number) => (Number.isNaN(paise) ? '' : String(paise / 100));
  function showDiscount(m: number, p: number) {
    const d = discountOf(m, p);
    setDiscPct(d.flat ? String(d.pct) : ''); setDiscFlat(d.flat ? String(d.flat / 100) : '');
  }
  function onMrp(v: string) {
    setMrp(v);
    const m = toPaise(v); if (Number.isNaN(m)) return;
    const pct = parseFloat(discPct);
    if (discPct && !Number.isNaN(pct)) { const p = priceFromPercent(m, pct); setPrice(asText(p)); setDiscFlat(Number.isNaN(p) ? '' : String((m - p) / 100)); }
    else if (!price) setPrice(v);
    else showDiscount(m, toPaise(price));
  }
  function onPct(v: string) {
    setDiscPct(v);
    const m = toPaise(mrp), pct = v.trim() === '' ? 0 : parseFloat(v);
    if (Number.isNaN(m) || Number.isNaN(pct)) return;
    const p = priceFromPercent(m, pct);
    setPrice(asText(p)); setDiscFlat(!Number.isNaN(p) && m > p ? String((m - p) / 100) : '');
  }
  function onFlat(v: string) {
    setDiscFlat(v);
    const m = toPaise(mrp), f = v.trim() === '' ? 0 : toPaise(v);
    if (Number.isNaN(m) || Number.isNaN(f)) return;
    const p = priceFromFlat(m, f);
    setPrice(asText(p)); setDiscPct(!Number.isNaN(p) && f > 0 ? String(discountOf(m, p).pct) : '');
  }
  function onPrice(v: string) {
    setPrice(v);
    const m = toPaise(mrp), p = toPaise(v);
    if (!Number.isNaN(m) && !Number.isNaN(p)) showDiscount(m, p);
  }

  function chooseCategory(id: string) {
    setCategoryId(id);
    const c = masters.categories.find((x) => x.id === id);
    if (c?.size_set_id && !productId) {
      setSizeSetId(c.size_set_id);
      setSizes(masters.sizeSets.find((s) => s.id === c.size_set_id)?.sizes ?? []);
    }
  }
  function chooseSizeSet(id: string) {
    setSizeSetId(id);
    const set = masters.sizeSets.find((s) => s.id === id);
    if (set) setSizes((cur) => productId ? Array.from(new Set([...cur, ...set.sizes])) : set.sizes);
  }
  const toggleSize = (s: string) => setSizes((cur) => cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]);
  const toggleColour = (id: string) => setColourIds((cur) => cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  const setCell = (k: string, patch: Partial<Cell>) => setCells((c) => ({ ...c, [k]: { ...(c[k] ?? { sku: '', qty: '' }), ...patch } }));
  const colourRows = colourIds.length ? colourIds : [NO_COLOUR];
  const colourName = (id: string) => id === NO_COLOUR ? t('noColour') : masters.colours.find((c) => c.id === id)?.name ?? '';

  function fillEmpty() {
    const next = { ...cells };
    for (const ck of colourRows) for (const s of sizes) {
      const k = key(s, ck);
      if (!next[k]?.sku) next[k] = { ...(next[k] ?? { qty: '' }), sku: fillSku(prefix, codes, s, ck) };
    }
    setCells(next);
  }

  async function save() {
    setMsg('');
    const mrpP = toPaise(mrp), costP = cost ? toPaise(cost) : null;
    if (!name.trim()) return setMsg(`${t('productName')}?`);
    if (!categoryId) return setMsg(`${t('category')}?`);
    if (Number.isNaN(mrpP) || Number.isNaN(pricePaise)) return setMsg(`${t('mrp')} / ${t('sellingPrice')}?`);
    if (pricePaise > mrpP) return setMsg('Selling price cannot be more than MRP');
    if (costP != null && Number.isNaN(costP)) return setMsg(`${t('cost')}?`);
    if (hsn && !/^[0-9]{4,8}$/.test(hsn)) return setMsg('HSN: 4 to 8 digits');
    const minN = minStock.trim() ? parseInt(minStock, 10) : 0;
    const maxN = maxStock.trim() ? parseInt(maxStock, 10) : null;
    if (Number.isNaN(minN) || minN < 0) return setMsg(`${t('minStock')}?`);
    if (maxN != null && (Number.isNaN(maxN) || maxN < 0)) return setMsg(`${t('maxStock')}?`);
    if (maxN != null && maxN < minN) return setMsg(t('maxBelowMin'));
    const variants = [];
    for (const ck of colourRows) for (const s of sizes) {
      const c = cells[key(s, ck)];
      if (!c?.sku?.trim()) continue;
      if (!SKU_RE.test(c.sku.trim())) return setMsg(`SKU "${c.sku}": letters, numbers, / _ - only`);
      const qty = c.qty ? parseInt(c.qty, 10) : 0;
      if (Number.isNaN(qty) || qty < 0) return setMsg(`${t('openingQty')} "${c.qty}"?`);
      variants.push({ id: c.id, size: s, colour_id: ck === NO_COLOUR ? null : ck, sku: c.sku.trim(), opening_qty: c.id ? 0 : qty, reorder_level: minN, max_stock: maxN });
    }
    if (variants.length === 0) return setMsg('Type at least one SKU in the grid.');
    setBusy(true);
    const { error } = await supabase.rpc('save_product', { p: {
      id: productId, brand_name: brand, name, description, category_id: categoryId, size_set_id: sizeSetId || null,
      mrp_paise: mrpP, price_paise: pricePaise, cost_paise: costP, tax_rule_id: ruleId || null, hsn_code: hsn || null, variants,
    } });
    setBusy(false);
    if (error) setMsg(error.message); else onDone(true);
  }

  function openAdd(what: 'category' | 'size' | 'colour') {
    setAdding(adding === what ? '' : what); setNewName(''); setNewParent(''); setNewHex('#cccccc'); setHexTouched(false); setMsg('');
  }

  async function addNew() {
    const v = newName.trim();
    if (!v) return;
    setMsg(''); setBusy(true);
    try {
      if (adding === 'category') {
        const dup = masters.categories.find((c) => c.name.toLowerCase() === v.toLowerCase() && (c.parent_id ?? '') === newParent);
        if (dup) { chooseCategory(dup.id); setAdding(''); return; }
        const parent = masters.categories.find((c) => c.id === newParent);
        const { data, error } = await supabase.from('category')
          .insert({ name: v, parent_id: newParent || null, tax_rule_id: parent?.tax_rule_id ?? null, size_set_id: parent?.size_set_id ?? null })
          .select('*').single();
        if (error) return setMsg(error.message);
        setMasters((m) => ({ ...m, categories: [...m.categories, data as Category] }));
        setCategoryId((data as Category).id);
      } else if (adding === 'colour') {
        const dup = masters.colours.find((c) => c.name.toLowerCase() === v.toLowerCase());
        if (dup) {
          if (!colourIds.includes(dup.id)) setColourIds((cur) => [...cur, dup.id]);
          setAdding(''); return;
        }
        const { data, error } = await supabase.from('colour').insert({ name: titleCase(v), hex: newHex }).select('*').single();
        if (error) return setMsg(error.message);
        setMasters((m) => ({ ...m, colours: [...m.colours, data as Colour].sort((a, b) => a.name.localeCompare(b.name)) }));
        setColourIds((cur) => [...cur, (data as Colour).id]);
        setColourFilter('');
      } else if (adding === 'size') {
        const sz = /^(\d*x*[sml]|\d*xl)$/i.test(v) ? v.toUpperCase() : v;
        if (!sizes.includes(sz)) setSizes((cur) => [...cur, sz]);
        // remember it in the chosen size set, so the next product gets it too
        if (sizeSet && !sizeSet.sizes.includes(sz)) {
          const next = [...sizeSet.sizes, sz];
          const { error } = await supabase.from('size_set').update({ sizes: next }).eq('id', sizeSet.id);
          if (error) return setMsg(error.message);
          setMasters((m) => ({ ...m, sizeSets: m.sizeSets.map((s) => s.id === sizeSet.id ? { ...s, sizes: next } : s) }));
        }
      }
      setAdding(''); setNewName(''); setMsg(t('addedSaved'));
    } finally { setBusy(false); }
  }

  const addBox = (placeholder: string, extra?: ReactNode) => (
    <div className="add-box">
      {extra}
      <input autoFocus value={newName} placeholder={placeholder} list={adding === 'colour' ? 'colour-names' : undefined}
        onChange={(e) => { setNewName(e.target.value); if (adding === 'colour' && !hexTouched) { const h = colourHex(e.target.value); if (h) setNewHex(h); } }}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void addNew(); } }} />
      <button type="button" className="btn primary" disabled={busy || !newName.trim()} onClick={() => void addNew()}>{t('add')}</button>
      <button type="button" className="btn ghost" onClick={() => setAdding('')}>✕</button>
    </div>
  );

  if (!loaded) return <p className="muted">{t('loading')}</p>;
  const shownColours = masters.colours.filter((c) => c.is_active && c.name.toLowerCase().includes(colourFilter.toLowerCase()));

  return (
    <section>
      <div className="row between">
        <h1>{productId ? t('editProduct') : t('addProduct')}</h1>
        <button className="btn ghost" onClick={() => onDone(false)}>← {t('back')}</button>
      </div>
      {!productId && <div className="row gap wrap"><PhotoFill categories={cats.map((c) => c.label)} colours={masters.colours.filter((c) => c.is_active).map((c) => c.name)} onFill={fillFromPhoto} />
        {priceHint != null && <span className="small muted">{t('similarItemsSellAt')} {rs(priceHint)}</span>}</div>}

      <div className="card grid2">
        <label>{t('brand')}
          <input list="brands" value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Fly Feel" />
          <datalist id="brands">{masters.brands.map((b) => <option key={b.id} value={b.name} />)}</datalist>
        </label>
        <label>{t('productName')} *<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Full Length Leggings" /></label>
        <div>
          <label>{t('category')} *
            <div className="with-add">
              <select value={categoryId} onChange={(e) => chooseCategory(e.target.value)}>
                <option value="">—</option>
                {cats.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
              <button type="button" className="btn add-btn" onClick={() => openAdd('category')}>+ {t('add')}</button>
            </div>
          </label>
          {adding === 'category' && addBox(t('newCategory'),
            <select value={newParent} onChange={(e) => setNewParent(e.target.value)}>
              <option value="">{t('parent')}: {t('none')}</option>
              {masters.categories.filter((c) => !c.parent_id).map((c) => <option key={c.id} value={c.id}>{t('parent')}: {c.name}</option>)}
            </select>)}
        </div>
        <label>{t('sizeSet')}
          <select value={sizeSetId} onChange={(e) => chooseSizeSet(e.target.value)}>
            <option value="">—</option>
            {masters.sizeSets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>{t('mrp')} (₹) *<input inputMode="decimal" value={mrp} onChange={(e) => onMrp(e.target.value)} /></label>
        <div className="disc-pair">
          <label>{t('discountPct')}<input inputMode="decimal" value={discPct} placeholder="0" onChange={(e) => onPct(e.target.value)} /></label>
          <label>{t('discountRs')}<input inputMode="decimal" value={discFlat} placeholder="0" onChange={(e) => onFlat(e.target.value)} /></label>
        </div>
        <label>{t('sellingPrice')} (₹) *<input className="strong" inputMode="decimal" value={price} onChange={(e) => onPrice(e.target.value)} /></label>
        <label>{t('cost')} (₹) <span className="tag-owner">{t('ownerOnly')}</span><input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} /></label>
        <div className="disc-pair">
          <label>{t('minStock')} <span className="small muted">({t('perSizeColour')})</span><input inputMode="numeric" value={minStock} placeholder="0" onChange={(e) => setMinStock(e.target.value.replace(/\D/g, ''))} /></label>
          <label>{t('maxStock')} <span className="small muted">({t('perSizeColour')})</span><input inputMode="numeric" value={maxStock} placeholder={t('noLimit')} onChange={(e) => setMaxStock(e.target.value.replace(/\D/g, ''))} /></label>
        </div>
        <label>{t('gstRule')}
          <select value={ruleId} onChange={(e) => setRuleId(e.target.value)}>
            <option value="">{category ? `${masters.rules.find((r) => r.id === category.tax_rule_id)?.name ?? '—'} (${t('fromCategory')})` : '—'}</option>
            {masters.rules.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </label>
        <label>{t('hsn')}<input inputMode="numeric" value={hsn} onChange={(e) => setHsn(e.target.value.trim())}
          placeholder={category?.hsn_code ? `${category.hsn_code} (${t('fromCategory')})` : ''} /></label>
        <label className="span2">{t('description')}<textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        {gst && (
          <div className={`span2 gstbox ${gst.greyZone ? 'warn' : ''}`}>
            {t('gstPreview')}: <b>{gst.rate}%</b> · {rs(gst.gst_paise)} (CGST {rs(gst.cgst_paise)} + SGST {rs(gst.sgst_paise)}) · before GST {rs(gst.taxable_paise)}
            {cost && !Number.isNaN(toPaise(cost)) && <> · margin {rs(gst.taxable_paise - toPaise(cost))}</>}
            {gst.greyZone && grey && <div>{t('greyZoneWarn')}</div>}
          </div>
        )}
      </div>

      <div className="card">
        <div className="row between"><h3>{t('sizes')}</h3>
          <button type="button" className="btn add-btn" onClick={() => openAdd('size')}>+ {t('add')}</button></div>
        {adding === 'size' && addBox(`${t('newSize')} (e.g. XXXL, 42, Free)`)}
        <div className="chips">
          {(sizeSet?.sizes ?? []).concat(sizes.filter((s) => !sizeSet?.sizes.includes(s))).map((s) => (
            <button key={s} type="button" className={sizes.includes(s) ? 'chip on' : 'chip'} onClick={() => toggleSize(s)}>{s}</button>
          ))}
        </div>
        <div className="row between"><h3>{t('colours')}</h3>
          <button type="button" className="btn add-btn" onClick={() => openAdd('colour')}>+ {t('add')}</button></div>
        {adding === 'colour' && addBox(t('newColour'),
          <><input type="color" className="hex-pick" value={newHex} onChange={(e) => { setNewHex(e.target.value); setHexTouched(true); }} />
            <datalist id="colour-names">{COLOUR_NAMES.filter((n) => !masters.colours.some((c) => c.name.toLowerCase() === n.toLowerCase())).map((n) => <option key={n} value={n} />)}</datalist></>)}
        <input className="small-input" placeholder="🔍" value={colourFilter} onChange={(e) => setColourFilter(e.target.value)} />
        <div className="chips">
          {shownColours.map((c) => (
            <button key={c.id} type="button" className={colourIds.includes(c.id) ? 'chip on' : 'chip'} onClick={() => toggleColour(c.id)}>
              <span className="swatch" style={{ background: c.hex ?? '#ccc' }} />{c.name}
            </button>
          ))}
        </div>
      </div>

      <div className="card">
        <details>
          <summary><b>{t('skuHelper')}</b> <span className="muted small">(L → 0 + card 54 = 054)</span></summary>
          <div className="helper">
            <div>
              <div className="muted small">{t('sizePrefix')}</div>
              {sizes.map((s) => (
                <label key={s} className="inline">{s}<input className="tiny" value={prefix[s] ?? ''} onChange={(e) => setPrefix({ ...prefix, [s]: e.target.value.trim() })} /></label>
              ))}
            </div>
            <div>
              <div className="muted small">{t('colourCode')}</div>
              {colourRows.map((ck) => (
                <label key={ck} className="inline">{colourName(ck)}<input className="tiny" value={codes[ck] ?? ''} onChange={(e) => setCodes({ ...codes, [ck]: e.target.value.trim() })} /></label>
              ))}
            </div>
            <button type="button" className="btn" onClick={fillEmpty}>{t('fillEmpty')}</button>
          </div>
        </details>

        <h3>{t('variantsGrid')}</h3>
        <div className="scroll-x">
          <table className="grid">
            <thead><tr><th>{t('colour')}</th>{sizes.map((s) => <th key={s}>{s}</th>)}</tr></thead>
            <tbody>
              {colourRows.map((ck) => (
                <tr key={ck}>
                  <td className="nowrap">{colourName(ck)}</td>
                  {sizes.map((s) => {
                    const k = key(s, ck); const c = cells[k];
                    return (
                      <td key={k}>
                        <input className="sku" placeholder={t('sku')} value={c?.sku ?? ''} onChange={(e) => setCell(k, { sku: e.target.value })} />
                        {c?.id
                          ? <div className="muted small">{t('stock')}: {c.stock}</div>
                          : <input className="qty" inputMode="numeric" placeholder={t('openingQty')} value={c?.qty ?? ''} onChange={(e) => setCell(k, { qty: e.target.value })} />}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="row sticky-save">
        <button className="btn primary" disabled={busy} onClick={save}>{t('save')}</button>
        <button className="btn ghost" onClick={() => onDone(false)}>{t('cancel')}</button>
        <span className="msg">{msg}</span>
      </div>
    </section>
  );
}
