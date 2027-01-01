import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import VoiceButton from '../components/VoiceButton';
import { searchItems } from '../lib/itemSearch';
import { bestMatches } from '../lib/aiMatch';
import type { Spoken } from '../lib/voice';
import QRCode from 'qrcode';
import { supabase } from '../lib/supabase';
import { fetchAll } from '../lib/fetchAll';
import { useSession } from '../lib/session';
import type { CatalogueRow, Rule } from '../lib/catalogue';
import { rs, toPaise } from '../lib/gst';
import { balanceDue, calcBill, changeDue, upiLink, type CartLine, type PayMode, type Payment } from '../lib/billing';
import ReturnPicker from '../components/ReturnPicker';
import SaveOrder from '../components/SaveOrder';
import { gstinOk, takeForBilling, withAdvance, type ReturnBill, type ReturnLine } from '../lib/orders';
import QuickItem, { type Quick, type QuickCat } from '../components/QuickItem';
import { NO_PRODUCT_KEY, NO_STOCK_KEY, noProductAllowed, noStockAllowed, shortItems, shortText } from '../lib/stockGuard';
import { applyOffer, bestOffer, type CounterOffer } from '../lib/offers';
import {
  cacheGet, cacheSet, discardRefused, localBills, mergeSeries, peekBillNo, retryBill, saveLocalBill, syncOutbox, takeBillNo,
  type LocalBill, type SalePayload,
} from '../lib/offline';
import { billText, Receipt, whatsappUrl, type PaperSize, type ShopInfo } from '../components/Receipt';

interface Staff { id: string; name: string; is_active: boolean; sort_order: number }
interface Counter { id: string; code: string; name: string; is_active: boolean }
interface PosData {
  catalogue: CatalogueRow[]; rules: Rule[]; staff: Staff[]; counters: Counter[];
  settings: Record<string, unknown>; shop: ShopInfo; loaded_at: string;
  offers?: CounterOffer[];
  quickCats?: QuickCat[];          // types for items that are not in the product list
  kept?: Record<string, number>;   // pieces kept aside for bookings
}
interface Buyer { gstin: string; name: string; address: string }
interface OrderRef { id: string; no: string; kind: 'booking' | 'estimate'; left: number }
interface Held { id: string; at: string; cart: CartLine[]; mobile: string; name: string; staffId: string; billDisc: number; buyer?: Buyer | null; order?: OrderRef | null }

const uuid = () => crypto.randomUUID();
const PAY_MODES: PayMode[] = ['cash', 'upi', 'card', 'credit', 'staff_credit', 'credit_note', 'points'];
type CardState = import('../lib/card').CardState;
interface CustInfo { id: string; name: string | null; points: number; tier: string; visits: number; last_visit: string | null; birthday: string | null; anniversary: string | null; card?: CardState | null }
interface Loyalty { enabled?: boolean; point_value_paise?: number; min_redeem?: number }

async function loadOnline(): Promise<PosData> {
  const [cat, rules, staff, counters, settings, company, kept, offers, cats] = await Promise.all([
    fetchAll((a, b) => supabase.from('catalogue').select('*').eq('is_active', true).order('variant_id').range(a, b)),
    supabase.from('tax_rule').select('*'),
    supabase.from('staff').select('*').eq('is_active', true).order('sort_order').order('name'),
    supabase.from('counter').select('*').eq('is_active', true).order('code'),
    supabase.from('setting').select('key,value'),
    supabase.from('company').select('*').eq('id', 1).single(),
    supabase.rpc('booked_pieces'),
    supabase.from('counter_offer').select('*').eq('is_active', true),
    supabase.from('category').select('id,name,parent_id,tax_rule_id,hsn_code,is_active').order('sort_order').order('name'),
  ]);
  const err = cat.error || rules.error || staff.error || counters.error || company.error;
  if (err) throw new Error(err.message);
  return {
    catalogue: cat.data as CatalogueRow[],
    rules: ((rules.data ?? []) as Rule[]).map((r) => ({ ...r, rate_low: Number(r.rate_low), rate_high: r.rate_high == null ? null : Number(r.rate_high) })),
    staff: staff.data as Staff[], counters: counters.data as Counter[],
    settings: Object.fromEntries((settings.data ?? []).map((s) => [s.key, s.value])),
    shop: { ...(company.data as ShopInfo), logo: `${import.meta.env.BASE_URL}logo.png?v=2` },
    loaded_at: new Date().toISOString(),
    offers: (offers.data ?? []) as CounterOffer[],
    quickCats: (cats.data ?? []).filter((c) => c.is_active && c.tax_rule_id).map((c) => ({ id: c.id, tax_rule_id: c.tax_rule_id, hsn_code: c.hsn_code,
      label: [(cats.data ?? []).find((x) => x.id === c.parent_id)?.name, c.name].filter(Boolean).join(' › ') })),
    kept: Object.fromEntries(((kept.data ?? []) as { variant_id: string; qty: number }[]).map((x) => [x.variant_id, Number(x.qty)])),
  };
}

export default function Pos() {
  const { t, me, isOwner, session } = useSession();
  const [data, setData] = useState<PosData | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [online, setOnline] = useState(navigator.onLine);
  const [counterId, setCounterId] = useState(() => { try { return localStorage.getItem('sln.counter') ?? ''; } catch { return ''; } });
  const [nextNo, setNextNo] = useState<string | null>(null);

  const [cart, setCart] = useState<CartLine[]>([]);
  const [scan, setScan] = useState('');
  const [returnMode, setReturnMode] = useState(false);
  const [buyer, setBuyer] = useState<Buyer | null>(null);
  const [order, setOrder] = useState<OrderRef | null>(null);
  const [noOffer, setNoOffer] = useState(false);
  const [credit, setCredit] = useState<{ due: number; limit: number } | null>(null);
  const [saveAs, setSaveAs] = useState<'booking' | 'estimate' | null>(null);
  const [staffId, setStaffId] = useState('');
  const [mobile, setMobile] = useState('');
  const [custName, setCustName] = useState('');
  const [cust, setCust] = useState<CustInfo | null>(null);
  const [billDiscText, setBillDiscText] = useState('');
  const [billDiscPct, setBillDiscPct] = useState(false);
  const [pays, setPays] = useState<Payment[]>([]);
  const [tendered, setTendered] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<LocalBill | null>(null);
  // open WhatsApp with the bill typed in as soon as the bill is saved (this device; on unless switched off)
  const [autoWa, setAutoWa] = useState(() => { try { return localStorage.getItem('sln.autoWa') !== '0'; } catch { return true; } });
  const [pending, setPending] = useState<LocalBill[]>([]);
  const [held, setHeld] = useState<Held[]>(() => { try { return JSON.parse(localStorage.getItem('sln.held') ?? '[]'); } catch { return []; } });
  const [qr, setQr] = useState('');
  const [camera, setCamera] = useState(false);
  const scanRef = useRef<HTMLInputElement>(null);

  // ---------- load: online first, else the copy on this device ----------
  const refresh = useCallback(async () => {
    // open at once with the copy on this device, then bring it up to date
    void cacheGet<PosData>('posData').then((c) => { if (c) setData((cur) => cur ?? c); });
    try {
      const d = await loadOnline();
      await cacheSet('posData', d);
      setData(d); setLoadErr('');
    } catch (e) {
      const c = await cacheGet<PosData>('posData');
      if (c) setData(c); else setLoadErr((e as Error).message);
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const refreshPending = useCallback(async () => setPending((await localBills()).filter((b) => b.status !== 'synced')), []);

  const sync = useCallback(async () => {
    const r = await syncOutbox((p) => supabase.rpc('create_sale_v2', { p }) as unknown as Promise<{ data: unknown; error: { message: string } | null }>,
      (b) => setDone((cur) => (cur && cur.client_uuid === b.client_uuid ? b : cur)));
    await refreshPending();
    if (counterId) setNextNo(await peekBillNo(counterId));
    return r;
  }, [refreshPending, counterId]);

  useEffect(() => {
    const on = () => { setOnline(true); void sync(); void refresh(); };
    const off = () => setOnline(false);
    addEventListener('online', on); addEventListener('offline', off);
    const timer = setInterval(() => { if (navigator.onLine) void sync(); }, 30000);
    void sync();
    return () => { removeEventListener('online', on); removeEventListener('offline', off); clearInterval(timer); };
  }, [sync, refresh]);

  // counter: device choice, else the user's counter, else the first
  useEffect(() => {
    if (!data) return;
    if (!counterId || !data.counters.some((c) => c.id === counterId)) {
      const c = data.counters.find((x) => x.id === me?.counter_id) ?? data.counters[0];
      if (c) setCounterId(c.id);
    }
  }, [data, counterId, me]);
  useEffect(() => {
    if (!counterId) return;
    try { localStorage.setItem('sln.counter', counterId); } catch { /* ignore */ }
    (async () => {
      const { data: ns } = await supabase.from('number_series').select('prefix,next_no,pad,financial_year!inner(is_current)')
        .eq('counter_id', counterId).eq('doc_type', 'SALE').eq('financial_year.is_current', true).maybeSingle();
      if (ns) await mergeSeries(counterId, { prefix: ns.prefix, next: ns.next_no, pad: ns.pad });
      setNextNo(await peekBillNo(counterId));
    })();
  }, [counterId]);

  const rules = useMemo(() => new Map((data?.rules ?? []).map((r) => [r.id, r])), [data]);
  const bySku = useMemo(() => {
    const m = new Map<string, CatalogueRow>();
    for (const r of data?.catalogue ?? []) { m.set(r.sku.toUpperCase(), r); m.set(r.barcode.toUpperCase(), r); }
    return m;
  }, [data]);
  const suggestions = useMemo(() => {
    const s = scan.trim().toLowerCase();
    if (s.length < 2 || !data) return [];
    return searchItems(data.catalogue, s, 8);
  }, [scan, data]);

  // the best running offer; a booking keeps the price it was made at
  const catOf = useMemo(() => { const m = new Map((data?.catalogue ?? []).map((r) => [r.variant_id, r.category_id])); for (const l of cart) if (l.manual) m.set(l.variant_id, l.manual.category_id); return (v: string) => m.get(v); }, [data, cart]);
  const found = useMemo(() => (order ? null : bestOffer(data?.offers ?? [], cart, catOf, new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10))), [data, cart, catOf, order]);
  const offer = noOffer ? null : found;
  const priced = useMemo(() => (offer ? applyOffer(cart, offer.offer, offer.amount, catOf) : cart), [cart, offer, catOf]);
  const billDisc = useMemo(() => {
    const gross = priced.filter((l) => l.qty > 0).reduce((a, l) => a + l.unit_price * l.qty, 0);
    if (!billDiscText.trim()) return 0;
    if (billDiscPct) { const p = parseFloat(billDiscText); return Number.isNaN(p) ? 0 : Math.round((gross * p) / 100 / 100) * 100; }
    const v = toPaise(billDiscText); return Number.isNaN(v) ? 0 : v;
  }, [billDiscText, billDiscPct, priced]);
  const calc = useMemo(() => calcBill(priced, billDisc), [priced, billDisc]);
  const maxPct = Number(data?.settings.cashier_max_discount_pct ?? 10);
  const overLimit = !isOwner && calc.extra_discount_pct > maxPct + 0.001;
  const due = calc.net > 0 ? balanceDue(calc.net, pays) : 0;
  const cashPart = pays.filter((p) => p.mode === 'cash').reduce((a, p) => a + p.amount, 0);
  const tenderedP = toPaise(tendered);
  const change = !Number.isNaN(tenderedP) ? changeDue(cashPart, tenderedP) : 0;
  const upiAmount = pays.filter((p) => p.mode === 'upi').reduce((a, p) => a + p.amount, 0);
  const upiId = String(data?.settings.upi_id ?? '').trim();

  useEffect(() => {
    if (!upiAmount || !upiId) { setQr(''); return; }
    QRCode.toDataURL(upiLink(upiId, String(data?.settings.upi_name ?? data?.shop.name ?? ''), upiAmount, nextNo ?? 'SLN bill'), { margin: 1, width: 220 })
      .then(setQr).catch(() => setQr(''));
  }, [upiAmount, upiId, data, nextNo]);

  // ---------- bill without stock (owner's switch) ----------
  const allowNoStock = noStockAllowed(data?.settings);
  const allowNoProduct = noProductAllowed(data?.settings);
  const [quick, setQuick] = useState<string | null>(null);   // open form, with the name typed so far
  const [switching, setSwitching] = useState(false);
  // stock on this device, less the bills still waiting to be sent
  const stockNow = useMemo(() => {
    const m = new Map((data?.catalogue ?? []).map((r) => [r.variant_id, r.stock_qty]));
    for (const b of pending) for (const l of b.payload.lines) m.set(l.variant_id, (m.get(l.variant_id) ?? 0) - l.qty);
    return m;
  }, [data, pending]);
  const short = useMemo(() => new Map(shortItems(cart, stockNow).map((s) => [s.variant_id, s])), [cart, stockNow]);
  async function flip(key: string, on: boolean, done: string) {
    setSwitching(true);
    const { error } = await supabase.from('setting').upsert({ key, value: on, owner_only: false });
    setSwitching(false);
    if (error) { setMsg(`${t('notSaved')}: ${error.message}`); return; }
    setMsg(done);
    setData((d) => {
      if (!d) return d;
      const n = { ...d, settings: { ...d.settings, [key]: on } };
      void cacheSet('posData', n);
      return n;
    });
  }
  /** With the switch off: what is short, going by the newest stock and switch when there is internet. */
  async function stockProblem(): Promise<string | null> {
    if (allowNoStock) return null;
    let stock = stockNow;
    if (navigator.onLine) {
      const [s, c] = await Promise.all([
        supabase.from('setting').select('value').eq('key', NO_STOCK_KEY).maybeSingle(),
        supabase.from('catalogue').select('variant_id,stock_qty').in('variant_id', [...new Set(cart.map((l) => l.variant_id))]),
      ]);
      if (!s.error && s.data?.value !== false) return null;
      if (!c.error) stock = new Map((c.data ?? []).map((r) => [r.variant_id as string, Number(r.stock_qty)]));
    }
    const list = shortItems(cart, stock);
    return list.length ? `${t('notEnoughStock')}: ${shortText(list, t('pcsLeft'))}` : null;
  }

  // ---------- cart ----------
  function addItem(r: CatalogueRow) {
    const qty = returnMode ? -1 : 1;
    setCart((c) => {
      const i = c.findIndex((l) => l.variant_id === r.variant_id && Math.sign(l.qty) === Math.sign(qty) && l.unit_price === r.price_paise && !l.return_of_bill);
      if (i >= 0) return c.map((l, j) => (j === i ? { ...l, qty: l.qty + qty } : l));
      return [...c, {
        key: uuid(), variant_id: r.variant_id, sku: r.sku, name: [r.brand, r.product_name].filter(Boolean).join(' '),
        size: r.size, colour: r.colour, hsn: r.hsn_code, mrp: r.mrp_paise, list_price: r.price_paise, unit_price: r.price_paise,
        qty, rule: r.tax_rule_id ? rules.get(r.tax_rule_id) ?? null : null,
      }];
    });
    setScan(''); setPays([]);
    const kept = data?.kept?.[r.variant_id] ?? 0;
    const inCart = cart.filter((l) => l.variant_id === r.variant_id && l.qty > 0).reduce((a, l) => a + l.qty, 0);
    setMsg(qty > 0 && kept > 0 && !order && r.stock_qty - kept - inCart <= 0 ? `📌 ${r.sku}: ${kept} ${t('keptForBooking')}` : '');
    if (returnMode) setReturnMode(false);
    scanRef.current?.focus();
  }
  function addQuick(q: Quick) {
    setCart((c) => [...c, { key: uuid(), variant_id: uuid(), sku: '', name: q.name, size: '', colour: null, hsn: q.cat.hsn_code, mrp: q.price, list_price: q.price, unit_price: q.price,
      qty: q.qty, rule: rules.get(q.cat.tax_rule_id) ?? null, manual: { category_id: q.cat.id } }]);
    setQuick(null); setScan(''); setPays([]); setMsg(''); setReturnMode(false);
    setTimeout(() => scanRef.current?.focus(), 50);
  }
  // a piece coming back on its own bill: the price really paid, never more than was sold
  const takenBack = (no: string, v: string) => -cart.filter((l) => l.return_of_bill === no && l.variant_id === v).reduce((a, l) => a + l.qty, 0);
  async function addReturn(b: ReturnBill, l: ReturnLine) {
    let r = data?.catalogue.find((x) => x.variant_id === l.variant_id);
    // an item that was typed in at billing is not in the list: ask the server
    if (!r && l.sku.startsWith('QK-')) r = ((await supabase.from('catalogue').select('*').eq('variant_id', l.variant_id).maybeSingle()).data as CatalogueRow | null) ?? undefined;
    if (!r) { setMsg(`${t('notFound')}: ${l.sku}`); return; }
    const paid = Math.min(l.paid, r.mrp_paise);
    setCart((c) => c.some((x) => x.return_of_bill === b.bill_no && x.variant_id === l.variant_id)
      ? c.map((x) => (x.return_of_bill === b.bill_no && x.variant_id === l.variant_id && -x.qty < l.left ? { ...x, qty: x.qty - 1 } : x))
      : [...c, { key: uuid(), variant_id: r.variant_id, sku: r.sku, name: [r.brand, r.product_name].filter(Boolean).join(' '), size: r.size, colour: r.colour, hsn: r.hsn_code,
          mrp: r.mrp_paise, list_price: r.price_paise, unit_price: paid, qty: -1, rule: r.tax_rule_id ? rules.get(r.tax_rule_id) ?? null : null,
          return_of_bill: b.bill_no, max_back: l.left, max_price: paid, ret_gstin: b.buyer_gstin }]);
    if (b.buyer_gstin) setBuyer({ gstin: b.buyer_gstin, name: b.buyer_name ?? '', address: b.buyer_address ?? '' });
    if (!mobile && b.customer?.mobile) setMobile(b.customer.mobile);
    setPays([]); setMsg('');
  }
  // "Make bill" on the Bookings page brings its items here
  useEffect(() => {
    if (!data) return;
    const o = takeForBilling();
    if (!o) return;
    const missing: string[] = [];
    const lines = o.lines.flatMap((l): CartLine[] => {
      const r = data.catalogue.find((x) => x.variant_id === l.variant_id);
      if (!r) { missing.push(l.sku); return []; }
      return [{ key: uuid(), variant_id: r.variant_id, sku: r.sku, name: [r.brand, r.product_name].filter(Boolean).join(' '), size: r.size, colour: r.colour, hsn: r.hsn_code,
        mrp: r.mrp_paise, list_price: r.price_paise, unit_price: Math.min(l.unit_price, r.mrp_paise), qty: l.qty, rule: r.tax_rule_id ? rules.get(r.tax_rule_id) ?? null : null }];
    });
    setCart(lines); setPays([]); setMobile(o.customer?.mobile ?? ''); setCustName(o.customer?.name ?? '');
    setStaffId(data.staff.some((s) => s.id === o.staff_id) ? o.staff_id! : ''); setBillDiscText(o.discount ? String(o.discount / 100) : ''); setBillDiscPct(false);
    setOrder({ id: o.id, no: o.order_no, kind: o.kind, left: o.advance_left });
    setMsg(missing.length ? `${t('notFound')}: ${missing.join(', ')}` : '');
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const [voiceHits, setVoiceHits] = useState<CatalogueRow[]>([]);
  function onSpoken(s: Spoken) {
    if (!data) return;
    const m = bestMatches({ text: s.text, size: s.size, colour: s.colour }, data.catalogue, 6);
    if (m.sure) {
      for (let i = 0; i < s.qty; i++) addItem(m.list[0].r);
      setVoiceHits([]); setMsg(`🎤 ${m.list[0].r.product_name} ${m.list[0].r.size} × ${s.qty}`);
    } else if (m.list.length) { setVoiceHits(m.list.map((x) => x.r)); setMsg(''); }
    else { setVoiceHits([]); setMsg(`${t('notFound')}: ${s.text} ${s.size ?? ''}`); }
  }
  function onScanEnter() {
    const code = scan.trim().toUpperCase();
    if (!code) return;
    const hit = bySku.get(code);
    if (hit) addItem(hit);
    else if (suggestions.length === 1) addItem(suggestions[0]);
    else setMsg(suggestions.length ? '' : `${t('notFound')}: ${scan}`);
  }
  const setQty = (key: string, q: number) => { setCart((c) => c.map((l) => (l.key === key ? { ...l, qty: l.max_back ? Math.max(q, -l.max_back) : q } : l)).filter((l) => l.qty !== 0)); setPays([]); };
  const setPrice = (key: string, v: string) => {
    const p = toPaise(v); if (Number.isNaN(p)) return;
    setCart((c) => c.map((l) => (l.key === key ? l.manual ? (p > 0 ? { ...l, unit_price: p, list_price: p, mrp: p } : l) : { ...l, unit_price: Math.min(p, l.max_price ?? l.mrp) } : l))); setPays([]);
  };

  // ---------- payments ----------
  function payAll(mode: PayMode) { if (calc.net > 0) setPays(withAdvance(calc.net, order?.left ?? 0, order?.no ?? null, mode)); setTendered(''); }
  function setPay(i: number, patch: Partial<Payment>) { setPays((ps) => ps.map((p, j) => (j === i ? { ...p, ...patch } : p))); }
  const loyalty = (data?.settings.loyalty ?? {}) as Loyalty;
  const pointValue = Math.max(1, Number(loyalty.point_value_paise ?? 100));
  const canUsePoints = !!loyalty.enabled && online && !!cust && cust.points >= Number(loyalty.min_redeem ?? 0) && cust.points > 0
    && calc.net > 0 && !pays.some((p) => p.mode === 'points');
  function usePoints() {
    if (!cust) return;
    const adv = withAdvance(calc.net, order?.left ?? 0, order?.no ?? null, 'cash').filter((p) => p.mode === 'advance');
    const toPay = calc.net - adv.reduce((a, p) => a + p.amount, 0);
    const amt = Math.min(cust.points, Math.floor(toPay / pointValue)) * pointValue;
    if (amt <= 0) return;
    const rest = toPay - amt;
    setPays([...adv, { mode: 'points', amount: amt }, ...(rest > 0 ? [{ mode: 'cash' as const, amount: rest }] : [])]);
  }
  function addPay(mode: PayMode) { setPays((ps) => [...ps, { mode, amount: Math.max(0, due) }]); }

  function reset() {
    setCart([]); setPays([]); setTendered(''); setBillDiscText(''); setMobile(''); setCustName(''); setCust(null); setStaffId('');
    setReturnMode(false); setBuyer(null); setOrder(null); setNoOffer(false); setMsg(''); setDone(null); setScan('');
    setTimeout(() => scanRef.current?.focus(), 50);
  }

  // customer name from mobile (online only)
  useEffect(() => {
    const m = mobile.replace(/\D/g, '');
    setCust(null); setCredit(null);
    if (m.length !== 10 || !navigator.onLine) return;
    supabase.rpc('customer_credit', { p_mobile: m }).then(({ data: c }) => setCredit((c as { due: number; limit: number } | null) ?? null));
    supabase.rpc('customer_lookup', { p_mobile: m }).then(({ data: c }) => {
      const ci = c as CustInfo | null; setCust(ci);
      if (ci?.name && !custName) setCustName(ci.name);
    });
  }, [mobile]); // eslint-disable-line react-hooks/exhaustive-deps

  function check(): string | null {
    if (!data || !counterId) return t('chooseCounter');
    if (cart.length === 0) return t('emptyBill');
    if (!staffId) return t('chooseStaff');
    const m = mobile.replace(/\D/g, '');
    if (m && !/^[6-9][0-9]{9}$/.test(m)) return t('badMobile');
    if (buyer) {
      if (!gstinOk(buyer.gstin)) return t('gstinWrong');
      if (!buyer.name.trim()) return t('businessNameAsk');
      if (cart.some((l) => l.qty < 0) && cart.some((l) => l.qty > 0)) return t('bizReturnSeparate');
    }
    if (cart.some((l) => l.return_of_bill && (l.ret_gstin ?? '') !== (buyer?.gstin.trim().toUpperCase() ?? ''))) return t('bizReturnMix');
    if ((order || cart.some((l) => l.return_of_bill)) && !online) return t('needsInternet');
    if (order && order.left > 0 && calc.net > 0 && pays.length > 0 && !pays.some((p) => p.mode === 'advance')) return t('useAdvance');
    if (overLimit) return `${t('overLimit')} (${maxPct}%)`;
    if (calc.net > 0) {
      if (pays.length === 0) return t('choosePayment');
      if (due !== 0) return `${t('paymentsMismatch')} ${rs(Math.abs(due))}`;
      if (pays.some((p) => p.amount <= 0)) return t('paymentsMismatch');
      if (pays.some((p) => p.mode === 'credit') && !m) return t('creditNeedsMobile');
      const onCredit = pays.filter((p) => p.mode === 'credit').reduce((a, p) => a + p.amount, 0);
      if (!isOwner && onCredit > 0 && credit && credit.limit > 0 && credit.due + onCredit > credit.limit) return `${t('creditOver')} ${rs(credit.limit)} (${t('owes')} ${rs(credit.due)})`;
      if (pays.some((p) => p.mode === 'staff_credit' && !p.staff_id)) return t('chooseStaffCredit');
      if (pays.some((p) => p.mode === 'credit_note' && !p.ref?.trim())) return t('enterCnNo');
      if (pays.some((p) => p.mode === 'points') && (!online || !cust)) return t('pointsNeedOnline');
    }
    return null;
  }

  async function complete() {
    const problem = check();
    if (problem) { setMsg(problem); return; }
    setBusy(true);
    const noStock = await stockProblem().catch(() => null);
    if (noStock) { setMsg(noStock); setBusy(false); return; }
    const billNo = await takeBillNo(counterId);
    if (!billNo) { setMsg(t('needOnlineOnce')); setBusy(false); return; }
    const m = mobile.replace(/\D/g, '');
    const payload: SalePayload = {
      client_uuid: uuid(), counter_id: counterId, bill_no: billNo, billed_at: new Date().toISOString(), staff_id: staffId,
      customer: m ? { mobile: m, name: custName.trim() } : null,
      lines: priced.map((l) => ({ variant_id: l.variant_id, qty: l.qty, unit_price: l.unit_price, return_of_bill: l.return_of_bill,
        ...(l.manual ? { manual: { name: l.name, price: l.mrp, category_id: l.manual.category_id } } : {}), ...(offer ? { offer_disc: (l as { offer_disc?: number }).offer_disc ?? 0 } : {}) })),
      offer: offer ? { id: offer.offer.id, title: offer.offer.title, amount: offer.amount } : undefined,
      bill_discount_paise: calc.bill_discount,
      payments: calc.net > 0 ? pays.map((p) => ({ mode: p.mode, amount: p.amount, ref: p.ref?.trim() || undefined, staff_id: p.staff_id })) : [],
      buyer: buyer ? { gstin: buyer.gstin.trim().toUpperCase(), name: buyer.name.trim(), address: buyer.address.trim() || undefined } : undefined,
      order_id: order?.id,
      stock_check: navigator.onLine || undefined,
    };
    const bill: LocalBill = {
      client_uuid: payload.client_uuid, bill_no: billNo, local_bill_no: billNo, status: 'pending', payload, calc,
      staff_name: data!.staff.find((s) => s.id === staffId)?.name ?? '',
      counter_name: data!.counters.find((c) => c.id === counterId)?.name ?? '',
      cashier_name: me?.full_name || session?.user.email || '', created_at: payload.billed_at,
    };
    await saveLocalBill(bill);
    setDone(bill);
    if (navigator.onLine) {
      const r = await sync();
      const saved = (await localBills()).find((b) => b.client_uuid === bill.client_uuid);
      if (saved) setDone(saved);
      if (saved?.status === 'synced' && autoWa && m && data) {
        const w = window.open(whatsappUrl(m, billText(saved, data.shop)), 'sln-whatsapp');
        setMsg(w ? t('waPressSend') : t('waBlocked'));
      }
      if (saved?.status === 'error') setMsg(`${t('notSaved')}: ${saved.error}`);
      else if (r.offline) setMsg(t('savedOffline'));
    } else setMsg(t('savedOffline'));
    setNextNo(await peekBillNo(counterId));
    setBusy(false);
  }

  // ---------- hold / recall ----------
  function hold() {
    if (!cart.length) return;
    const h: Held[] = [...held, { id: uuid(), at: new Date().toISOString(), cart, mobile, name: custName, staffId, billDisc: billDisc, buyer, order }];
    setHeld(h); try { localStorage.setItem('sln.held', JSON.stringify(h)); } catch { /* ignore */ }
    reset();
  }
  function recall(h: Held) {
    setCart(h.cart); setMobile(h.mobile); setCustName(h.name); setStaffId(h.staffId); setBuyer(h.buyer ?? null); setOrder(h.order ?? null); setPays([]);
    setBillDiscText(h.billDisc ? String(h.billDisc / 100) : ''); setBillDiscPct(false);
    const rest = held.filter((x) => x.id !== h.id);
    setHeld(rest); try { localStorage.setItem('sln.held', JSON.stringify(rest)); } catch { /* ignore */ }
  }

  // keyboard: F2 scan box, F9 complete
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'F2') { e.preventDefault(); scanRef.current?.focus(); }
      if (e.key === 'F9') { e.preventDefault(); if (!done) void complete(); }
    };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  });

  if (loadErr && !data) return <div className="card"><p className="bad-text">{t('error')}: {loadErr}</p><p>{t('needOnlineOnce')}</p></div>;
  if (!data) return <p className="muted">{t('loading')}</p>;
  const paper = (String((data.settings.printer as { mode?: string } | undefined)?.mode ?? 'a4') as PaperSize);

  // ---------- finished bill ----------
  if (done) {
    const wa = whatsappUrl(done.payload.customer?.mobile, billText(done, data.shop));
    return (
      <section>
        <div className="no-print">
          <div className="row between wrap">
            <h1>✔ {t('billDone')} {done.bill_no}</h1>
            <span className={`sync ${done.status}`}>{done.status === 'synced' ? t('synced') : done.status === 'error' ? t('notSaved') : t('savedOffline')}</span>
          </div>
          {done.status === 'synced' && done.bill_no !== done.local_bill_no && <p className="warn-text small">{t('renumbered')} {done.local_bill_no} → {done.bill_no}</p>}
          {msg && <p className="msg">{msg}</p>}
          <div className="row wrap big-actions">
            <button className="btn primary" onClick={() => window.print()}>🖨 {t('print')}</button>
            <a className={done.payload.customer?.mobile ? 'btn gold' : 'btn'} href={wa} target="sln-whatsapp">WhatsApp</a>
            <button className="btn primary" onClick={reset} autoFocus>+ {t('newBill')}</button>
            {done.status === 'error' && cart.length > 0 && <button className="btn warn" onClick={async () => {
              if (await discardRefused(done)) { setDone(null); setMsg(done.error ?? ''); await refreshPending(); setNextNo(await peekBillNo(counterId)); } }}>✎ {t('fixBill')}</button>}
          </div>
        </div>
        <div className="print-area receipt-preview"><Receipt bill={done} shop={data.shop} paper={paper} customerName={custName} /></div>
      </section>
    );
  }

  return (
    <section className="pos">
      <div className="pos-top row wrap">
        <select value={counterId} onChange={(e) => setCounterId(e.target.value)} aria-label={t('counter')}>
          {data.counters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <span className="muted small">{t('nextBill')}: <b className="mono">{nextNo ?? '—'}</b></span>
        <span className={online ? 'dot on' : 'dot off'}>{online ? t('online') : t('offlineShort')}</span>
        {pending.length > 0 && <span className="pending-pill" title={pending.map((p) => `${p.bill_no}: ${p.error ?? t('waiting')}`).join('\n')}>
          {pending.length} {t('waitingToSend')}
          {pending.some((p) => p.status === 'error') && <button className="link" onClick={async () => { for (const p of pending) await retryBill(p); void sync(); }}> · {t('retry')}</button>}
        </span>}
        <div className="grow" />
        {isOwner ? (
          <button type="button" role="switch" aria-checked={allowNoStock} className={allowNoStock ? 'switch on' : 'switch'} disabled={!online || switching}
            title={t('noStockHelp')} onClick={() => void flip(NO_STOCK_KEY, !allowNoStock, t(allowNoStock ? 'noStockOffMsg' : 'noStockOnMsg'))}>
            <i aria-hidden="true" />{t('billNoStock')}: <b>{allowNoStock ? t('swOn') : t('swOff')}</b>
          </button>
        ) : null}
        {isOwner && (
          <button type="button" role="switch" aria-checked={allowNoProduct} className={allowNoProduct ? 'switch on' : 'switch'} disabled={!online || switching}
            title={t('noProductHelp')} onClick={() => void flip(NO_PRODUCT_KEY, !allowNoProduct, t(allowNoProduct ? 'noProductOffMsg' : 'noProductOnMsg'))}>
            <i aria-hidden="true" />{t('billNoProduct')}: <b>{allowNoProduct ? t('swOn') : t('swOff')}</b>
          </button>
        )}
        {!isOwner && <span className="muted small">{t('billNoStock')}: <b>{allowNoStock ? t('swOn') : t('swOff')}</b></span>}
        {held.length > 0 && <select value="" onChange={(e) => { const h = held.find((x) => x.id === e.target.value); if (h) recall(h); }}>
          <option value="">{t('held')} ({held.length})</option>
          {held.map((h) => <option key={h.id} value={h.id}>{new Date(h.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} · {h.cart.length} · {h.mobile || ''}</option>)}
        </select>}
      </div>

      {order && <div className="card order-strip">📌 {t(order.kind)} <b className="mono">{order.no}</b>{order.left > 0 && <> · {t('advance')} <b>{rs(order.left)}</b></>}
        <button className="link" onClick={reset}>{t('cancel')}</button></div>}
      <div className="pos-grid">
        <div className="pos-left">
          <div className="scanbox card">
            <div className="row">
              <input ref={scanRef} className="scan" autoFocus value={scan} placeholder={returnMode ? t('scanReturn') : t('scanHere')}
                onChange={(e) => setScan(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onScanEnter(); } if (e.key === 'Escape') setScan(''); }} />
              <VoiceButton onSpoken={onSpoken} />
              {'BarcodeDetector' in window && <button className="btn" onClick={() => setCamera(true)} title={t('camera')}>📷</button>}
              <button className={returnMode ? 'btn warn' : 'btn'} onClick={() => setReturnMode(!returnMode)}>↩ {t('returnItem')}</button>
            </div>
            {allowNoProduct && !returnMode && !order && !!data.quickCats?.length && <button type="button" className="link small quick-open" onClick={() => setQuick(/[^\d\s]/.test(scan) ? scan.trim() : '')}>➕ {t('quickItem')}</button>}
            {returnMode && <ReturnPicker nextNo={nextNo} online={online} taken={takenBack} onPick={(b, l) => void addReturn(b, l)} />}
            {voiceHits.length > 0 && suggestions.length === 0 && (
              <div className="suggest">
                {voiceHits.map((r) => (
                  <button key={r.variant_id} onClick={() => { addItem(r); setVoiceHits([]); }}>
                    🎤 <b className="mono">{r.sku}</b> {r.brand} {r.product_name} · {r.size} {r.colour} · <b>{rs(r.price_paise)}</b>
                    {!!data.kept?.[r.variant_id] && <span className="kept">📌{data.kept[r.variant_id]}</span>}<span className={`stock ${r.stock_qty <= 0 ? 'out' : ''}`}>{r.stock_qty}</span>
                  </button>
                ))}
              </div>
            )}
            {suggestions.length > 0 && (
              <div className="suggest">
                {suggestions.map((r) => (
                  <button key={r.variant_id} onClick={() => addItem(r)}>
                    <b className="mono">{r.sku}</b> {r.brand} {r.product_name} · {r.size} {r.colour} · <b>{rs(r.price_paise)}</b>
                    {!!data.kept?.[r.variant_id] && <span className="kept">📌{data.kept[r.variant_id]}</span>}<span className={`stock ${r.stock_qty <= 0 ? 'out' : ''}`}>{r.stock_qty}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="card flush">
            <table className="cart">
              <thead><tr><th>{t('productName')}</th><th className="num">{t('rate')}</th><th className="c">{t('qty')}</th><th className="num">{t('amount')}</th><th /></tr></thead>
              <tbody>
                {cart.length === 0 && <tr><td colSpan={5} className="muted pad">{t('emptyBill')}</td></tr>}
                {cart.map((l) => (
                  <tr key={l.key} className={l.qty < 0 ? 'ret' : ''}>
                    <td>{l.qty < 0 && <b className="ret-tag">{t('returnItem')}{l.return_of_bill ? ` · ${l.return_of_bill}` : ''}</b>} {l.name}
                      <div className="muted small">{[l.size, l.colour].filter(Boolean).join(' / ')} · <span className="mono">{l.manual ? t('notInList') : l.sku}</span>{l.mrp > l.unit_price && <> · <s>{rs(l.mrp)}</s></>}</div>
                      {l.qty > 0 && short.has(l.variant_id) && <div className={allowNoStock ? 'small warn-text' : 'small bad-text'}>⚠ {t('onlyHave')} {Math.max(0, short.get(l.variant_id)!.have)}</div>}</td>
                    <td className="num"><input className="price" inputMode="decimal" defaultValue={l.unit_price / 100} key={l.unit_price}
                      onBlur={(e) => setPrice(l.key, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} /></td>
                    <td className="c nowrap">
                      <button className="btn mini" onClick={() => setQty(l.key, l.qty < 0 ? l.qty + 1 : l.qty - 1)}>−</button>
                      <b className="qty-n">{Math.abs(l.qty)}</b>
                      <button className="btn mini" onClick={() => setQty(l.key, l.qty < 0 ? l.qty - 1 : l.qty + 1)}>+</button>
                    </td>
                    <td className="num"><b>{rs(l.unit_price * l.qty)}</b></td>
                    <td><button className="btn ghost mini" aria-label="remove" onClick={() => setQty(l.key, 0)}>✕</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="pos-right">
          <div className="card">
            <label>{t('servedBy')} *
              <select value={staffId} onChange={(e) => setStaffId(e.target.value)} className={staffId ? '' : 'need'}>
                <option value="">— {t('chooseStaff')} —</option>
                {data.staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <div className="row">
              <label className="grow">{t('mobile')}<input inputMode="tel" value={mobile} maxLength={14} onChange={(e) => setMobile(e.target.value)} placeholder="98765 43210" /></label>
              <label className="grow">{t('name')}<input value={custName} onChange={(e) => setCustName(e.target.value)} /></label>
            </div>
            {!!credit?.due && credit.due > 0 && <p className="small warn-text">⚠ {t('owes')} <b>{rs(credit.due)}</b>{credit.limit > 0 && ` · ${t('limit')} ${rs(credit.limit)}`}</p>}
            {buyer ? (
              <div className="buyer-box">
                <div className="row between"><b className="small">🏢 {t('bizBill')}</b><button className="link small" onClick={() => setBuyer(null)}>✕ {t('remove')}</button></div>
                <input className="mono" value={buyer.gstin} maxLength={15} placeholder="GSTIN 33ABCDE1234F1Z5" aria-label="GSTIN" onChange={(e) => setBuyer({ ...buyer, gstin: e.target.value.toUpperCase() })} />
                {buyer.gstin.length === 15 && !gstinOk(buyer.gstin) && <p className="bad-text small">{t('gstinWrong')}</p>}
                <input value={buyer.name} placeholder={`${t('businessName')} *`} aria-label={t('businessName')} onChange={(e) => setBuyer({ ...buyer, name: e.target.value })} />
                <input value={buyer.address} placeholder={t('address')} aria-label={t('address')} onChange={(e) => setBuyer({ ...buyer, address: e.target.value })} />
              </div>
            ) : <button className="link small" onClick={() => setBuyer({ gstin: '', name: custName, address: '' })}>🏢 + {t('bizBill')}</button>}
            {cust && (
              <div className="cust-badge">
                {cust.tier && <span className={`tier t-${cust.tier.toLowerCase()}`}>{cust.tier}</span>}
                <span><b>{cust.points}</b> {t('points')}</span>
                <span>{cust.visits} {t('visits')}</span>
                {cust.card && <span>🎟 {cust.card.stamps}/{cust.card.visits} {t('stamps')}</span>}
                {cust.last_visit && <span className="muted">{t('lastVisit')} {cust.last_visit.split('-').reverse().join('-')}</span>}
                {[cust.birthday, cust.anniversary].some((d) => d && d.slice(5, 7) === new Date().toISOString().slice(5, 7)) && <span className="bday">🎉 {t('specialMonth')}</span>}
              </div>
            )}
          </div>

          <div className="card totals">
            <div className="tl"><span>{t('items')}</span><span>{calc.items_qty}</span></div>
            <div className="tl"><span>{t('mrp')}</span><span className="muted">{rs(calc.mrp_total)}</span></div>
            {found && <div className={`tl offer-row ${noOffer ? 'off' : ''}`}><span>🎁 {found.offer.title}</span><span>− {rs(found.amount)} <button className="link small" onClick={() => { setNoOffer(!noOffer); setPays([]); }}>{t(noOffer ? 'offUse' : 'offSkip')}</button></span></div>}
            <div className="tl"><span>{t('billDiscount')}</span>
              <span className="row">
                <input className="tiny" inputMode="decimal" value={billDiscText} onChange={(e) => { setBillDiscText(e.target.value); setPays([]); }} placeholder="0" />
                <button className="btn mini" onClick={() => { setBillDiscPct(!billDiscPct); setPays([]); }}>{billDiscPct ? '%' : '₹'}</button>
              </span></div>
            {calc.bill_discount > 0 && <div className="tl muted small"><span /><span>− {rs(calc.bill_discount)}</span></div>}
            {calc.round_off !== 0 && <div className="tl muted small"><span>{t('roundOff')}</span><span>{rs(calc.round_off)}</span></div>}
            <div className="tl net"><span>{calc.net < 0 ? t('creditNoteToGive') : t('total')}</span><span>{rs(Math.abs(calc.net))}</span></div>
            {calc.saved > 0 && <div className="tl saved"><span>{t('customerSaves')}</span><span>{rs(calc.saved)}</span></div>}
            <div className="tl muted small"><span>GST</span><span>{rs(calc.cgst + calc.sgst)}</span></div>
            {overLimit && <p className="bad-text small">{t('overLimit')} ({maxPct}%)</p>}
          </div>

          {calc.net > 0 && (
            <div className="card pay">
              <div className="row wrap">
                <button className="btn" onClick={() => payAll('cash')}>{t('allCash')}</button>
                <button className="btn" onClick={() => payAll('upi')}>{t('allUpi')}</button>
                <button className="btn" onClick={() => payAll('card')}>{t('allCard')}</button>
                {canUsePoints && <button className="btn gold" onClick={usePoints}>{t('usePoints')} ({Math.min(cust!.points, Math.floor(calc.net / pointValue))})</button>}
              </div>
              {pays.map((p, i) => (
                <div key={i} className="pay-row">
                  <select value={p.mode} onChange={(e) => setPay(i, { mode: e.target.value as PayMode })}>
                    {[...PAY_MODES.filter((m) => m !== 'points' || p.mode === 'points'), ...(p.mode === 'advance' ? ['advance' as const] : [])].map((m) => <option key={m} value={m}>{t(`pay_${m}` as never)}</option>)}
                  </select>
                  <input className="price" inputMode="decimal" value={p.amount / 100} onChange={(e) => { const v = toPaise(e.target.value); setPay(i, { amount: Number.isNaN(v) ? 0 : v }); }} />
                  {p.mode === 'staff_credit' && <select value={p.staff_id ?? ''} onChange={(e) => setPay(i, { staff_id: e.target.value })}>
                    <option value="">— {t('whichStaff')} —</option>{data.staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
                  {p.mode === 'credit_note' && <input placeholder="CN/A/26-27/0001" value={p.ref ?? ''} onChange={(e) => setPay(i, { ref: e.target.value })} />}
                  {(p.mode === 'card' || p.mode === 'upi') && <input placeholder={t('refOptional')} value={p.ref ?? ''} onChange={(e) => setPay(i, { ref: e.target.value })} />}
                  <button className="btn ghost mini" onClick={() => setPays((ps) => ps.filter((_, j) => j !== i))}>✕</button>
                </div>
              ))}
              {pays.length > 0 && due > 0 && <button className="link small" onClick={() => addPay('upi')}>+ {t('splitPayment')} ({rs(due)})</button>}
              {cashPart > 0 && (
                <div className="tl"><span>{t('cashGiven')}</span>
                  <span className="row"><input className="price" inputMode="decimal" value={tendered} onChange={(e) => setTendered(e.target.value)} />
                    {change > 0 && <b className="change">{t('change')} {rs(change)}</b>}</span></div>
              )}
              {upiAmount > 0 && (upiId
                ? qr && <div className="qr"><img src={qr} alt="UPI QR" /><div className="small">{upiId} · {rs(upiAmount)}</div></div>
                : <p className="small warn-text">{t('setUpi')}</p>)}
              {due !== 0 && pays.length > 0 && <p className="bad-text small">{due > 0 ? t('stillDue') : t('tooMuch')} {rs(Math.abs(due))}</p>}
            </div>
          )}

          {msg && <p className="msg">{msg}</p>}
          <div className="row wrap">
            <button className="btn primary big" disabled={busy || cart.length === 0} onClick={complete}>✔ {t('completeBill')} (F9)</button>
            <button className="btn" disabled={!cart.length} onClick={hold}>{t('hold')}</button>
            <label className="row small"><input type="checkbox" style={{ width: 'auto' }} checked={autoWa} onChange={(e) => {
              setAutoWa(e.target.checked); try { localStorage.setItem('sln.autoWa', e.target.checked ? '1' : '0'); } catch { /* ignore */ } }} /> {t('autoWa')}</label>
            <button className="btn ghost" disabled={!cart.length} onClick={reset}>{t('clear')}</button>
          </div>
          {!order && <div className="row wrap">
            {(['booking', 'estimate'] as const).map((k) => <button key={k} className="btn" disabled={!cart.length || !online} onClick={() => {
              const m = mobile.replace(/\D/g, '');
              const p = cart.some((l) => l.manual) ? t('noQuickInBooking') : cart.some((l) => l.qty < 0) ? t('noReturnsInBooking') : !staffId ? t('chooseStaff') : k === 'booking' && !m ? t('bookingNeedsMobile')
                : m && !/^[6-9][0-9]{9}$/.test(m) ? t('badMobile') : overLimit ? `${t('overLimit')} (${maxPct}%)` : '';
              setMsg(p); if (!p) setSaveAs(k);
            }}>{k === 'booking' ? '📌' : '📝'} {t(k === 'booking' ? 'saveBooking' : 'saveEstimate')}</button>)}
          </div>}
        </div>
      </div>

      {saveAs && <SaveOrder kind={saveAs} cart={priced} offerId={offer?.offer.id} discount={calc.bill_discount} net={calc.net} mobile={mobile.replace(/\D/g, '')} name={custName.trim()} staffId={staffId} counterId={counterId}
        onClose={() => setSaveAs(null)} onSaved={(id) => { sessionStorage.setItem('sln.openOrder', id); reset(); location.hash = '#/bookings'; }} />}
      {quick !== null && <QuickItem cats={data.quickCats ?? []} start={quick} onAdd={addQuick} onClose={() => setQuick(null)} />}
      {camera && <CameraScan onClose={() => setCamera(false)} onCode={(code) => {
        const hit = bySku.get(code.trim().toUpperCase());
        if (hit) { addItem(hit); setCamera(false); } else setMsg(`${t('notFound')}: ${code}`);
      }} />}
    </section>
  );
}

// Camera barcode scanning with the browser's built-in BarcodeDetector (Chrome on Android/Chromebook)
function CameraScan({ onClose, onCode }: { onClose: () => void; onCode: (c: string) => void }) {
  const { t } = useSession();
  const video = useRef<HTMLVideoElement>(null);
  const cb = useRef(onCode); cb.current = onCode;
  const [err, setErr] = useState('');
  useEffect(() => {
    let stream: MediaStream | null = null; let stop = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!video.current) return;
        video.current.srcObject = stream; await video.current.play();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const det = new (window as any).BarcodeDetector({ formats: ['code_128', 'ean_13', 'ean_8', 'code_39', 'qr_code', 'upc_a'] });
        const loop = async () => {
          if (stop || !video.current) return;
          try { const codes = await det.detect(video.current); if (codes.length) { cb.current(codes[0].rawValue); return; } } catch { /* keep trying */ }
          setTimeout(loop, 250);
        };
        void loop();
      } catch (e) { setErr((e as Error).message); }
    })();
    return () => { stop = true; stream?.getTracks().forEach((tr) => tr.stop()); };
  }, []);
  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <video ref={video} playsInline muted className="cam" />
        {err && <p className="bad-text small">{err}</p>}
        <button className="btn" onClick={onClose}>{t('cancel')}</button>
      </div>
    </div>
  );
}
