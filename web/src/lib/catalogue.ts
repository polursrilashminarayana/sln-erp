import { supabase } from './supabase';
import type { TaxRule } from './gst';

export interface Brand { id: string; name: string; is_active: boolean }
export interface SizeSet { id: string; name: string; sizes: string[] }
export interface Colour { id: string; name: string; hex: string | null; is_active: boolean }
export interface Rule extends TaxRule { id: string; name: string; note: string | null; is_active: boolean }
export interface Category {
  id: string; parent_id: string | null; name: string; hsn_code: string | null;
  tax_rule_id: string | null; size_set_id: string | null; sort_order: number; is_active: boolean;
}
export interface CatalogueRow {
  variant_id: string; sku: string; barcode: string; size: string; colour: string | null; colour_hex: string | null;
  colour_id: string | null; product_id: string; product_name: string; brand: string | null; category_id: string;
  category: string; mrp_paise: number; price_paise: number; hsn_code: string | null; tax_rule_id: string | null;
  reorder_level: number; is_active: boolean; stock_qty: number;
}

export interface Masters {
  brands: Brand[]; sizeSets: SizeSet[]; colours: Colour[]; rules: Rule[]; categories: Category[];
}

export async function loadMasters(): Promise<Masters> {
  const [b, s, c, r, k] = await Promise.all([
    supabase.from('brand').select('*').order('name'),
    supabase.from('size_set').select('*').order('name'),
    supabase.from('colour').select('*').order('name'),
    supabase.from('tax_rule').select('*').order('name'),
    supabase.from('category').select('*').order('sort_order').order('name'),
  ]);
  return {
    brands: (b.data as Brand[]) ?? [], sizeSets: (s.data as SizeSet[]) ?? [], colours: (c.data as Colour[]) ?? [],
    rules: ((r.data ?? []) as Rule[]).map((x) => ({ ...x, rate_low: Number(x.rate_low), rate_high: x.rate_high == null ? null : Number(x.rate_high) })),
    categories: (k.data as Category[]) ?? [],
  };
}

/** Leaf categories labelled "Parent › Child", in display order. */
export function categoryOptions(cats: Category[]): { id: string; label: string; cat: Category }[] {
  const tops = cats.filter((c) => !c.parent_id).sort((a, b) => a.sort_order - b.sort_order);
  const out: { id: string; label: string; cat: Category }[] = [];
  for (const t of tops) {
    const kids = cats.filter((c) => c.parent_id === t.id).sort((a, b) => a.sort_order - b.sort_order);
    if (kids.length === 0) out.push({ id: t.id, label: t.name, cat: t });
    for (const k of kids) out.push({ id: k.id, label: `${t.name} › ${k.name}`, cat: k });
  }
  return out;
}

/** Fill SKUs: size prefix + colour code, e.g. L "0" + 54 -> "054". Only fills empty cells unless overwrite. */
export function fillSku(sizePrefix: Record<string, string>, colourCode: Record<string, string>, size: string, colourKey: string): string {
  const p = sizePrefix[size] ?? '';
  const c = colourCode[colourKey] ?? '';
  return p || c ? `${p}${c}` : '';
}

export const SKU_RE = /^[0-9A-Za-z/_-]{1,32}$/;
