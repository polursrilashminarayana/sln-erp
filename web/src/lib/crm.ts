// Customer helpers: tiers, groups (filters), message templates and reminder dates.

export interface Tier { name: string; min_spend: number; mult: number }
export interface CardCfg { enabled: boolean; visits: number; reward_points: number; min_bill: number; start: string }
export interface LoyaltyCfg { card?: CardCfg; enabled: boolean; points_per_100: number; point_value_paise: number; min_redeem: number; tiers: Tier[] }
export const DEFAULT_LOYALTY: LoyaltyCfg = {
  enabled: true, points_per_100: 1, point_value_paise: 100, min_redeem: 100,
  tiers: [{ name: 'Silver', min_spend: 0, mult: 1 }, { name: 'Gold', min_spend: 2500000, mult: 1.25 }, { name: 'Platinum', min_spend: 5000000, mult: 1.5 }],
};

export interface Cust {
  id: string; mobile: string; name: string | null; birthday: string | null; anniversary: string | null; area: string | null;
  notes: string | null; tags: string[]; whatsapp_ok: boolean; created_at: string;
  visits: number; spent: number; spend12: number; first_visit: string | null; last_visit: string | null; points: number; rating: number | null;
}

export interface Filter {
  q?: string; tier?: string; lapsedDays?: number; activeDays?: number; specialMonth?: boolean;
  minSpend?: number; minVisits?: number; minPoints?: number; area?: string; tag?: string; neverBought?: boolean;
}

export function tierOf(spend12: number, tiers: Tier[]): Tier | null {
  let best: Tier | null = null;
  for (const t of tiers) if (spend12 >= t.min_spend && (!best || t.min_spend >= best.min_spend)) best = t;
  return best;
}

const utc = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
export const daysBetween = (from: string, to: string) => Math.round((utc(to) - utc(from)) / 86400000);

/** Days from today until the next yearly date (0 = today). 29 Feb falls on 28 Feb in other years. */
export function daysUntilYearly(date: string | null, today: string): number | null {
  if (!date) return null;
  const y = +today.slice(0, 4);
  const at = (yy: number) => {
    const leap = (yy % 4 === 0 && yy % 100 !== 0) || yy % 400 === 0;
    const md = date.slice(5) === '02-29' && !leap ? '02-28' : date.slice(5);
    return `${yy}-${md}`;
  };
  let d = daysBetween(today, at(y));
  if (d < 0) d = daysBetween(today, at(y + 1));
  return d;
}

export function matches(c: Cust, f: Filter, today: string, tiers: Tier[]): boolean {
  if (f.q) {
    const q = f.q.toLowerCase().trim();
    const hay = `${c.name ?? ''} ${c.mobile} ${c.area ?? ''} ${c.tags.join(' ')}`.toLowerCase();
    if (q && !hay.includes(q)) return false;
  }
  if (f.tier && tierOf(c.spend12, tiers)?.name !== f.tier) return false;
  if (f.lapsedDays && (!c.last_visit || daysBetween(c.last_visit, today) < f.lapsedDays)) return false;
  if (f.activeDays && (!c.last_visit || daysBetween(c.last_visit, today) > f.activeDays)) return false;
  if (f.specialMonth) {
    const m = today.slice(5, 7);
    if (![c.birthday, c.anniversary].some((d) => d && d.slice(5, 7) === m)) return false;
  }
  if (f.minSpend && c.spent < f.minSpend) return false;
  if (f.minVisits && c.visits < f.minVisits) return false;
  if (f.minPoints && c.points < f.minPoints) return false;
  if (f.area && (c.area ?? '').toLowerCase() !== f.area.toLowerCase()) return false;
  if (f.tag && !c.tags.map((x) => x.toLowerCase()).includes(f.tag.toLowerCase())) return false;
  if (f.neverBought && c.visits > 0) return false;
  return true;
}

export function describeFilter(f: Filter): string[] {
  const out: string[] = [];
  if (f.q) out.push(`“${f.q}”`);
  if (f.tier) out.push(f.tier);
  if (f.lapsedDays) out.push(`not visited ${f.lapsedDays}+ days`);
  if (f.activeDays) out.push(`visited in ${f.activeDays} days`);
  if (f.specialMonth) out.push('birthday/anniversary this month');
  if (f.minSpend) out.push(`spent ₹${(f.minSpend / 100).toLocaleString('en-IN')}+`);
  if (f.minVisits) out.push(`${f.minVisits}+ visits`);
  if (f.minPoints) out.push(`${f.minPoints}+ points`);
  if (f.area) out.push(f.area);
  if (f.tag) out.push(`#${f.tag}`);
  return out;
}

/** Fill {name} {points} {tier} {shop} {value} in a message. */
export function fillTemplate(msg: string, c: Pick<Cust, 'name' | 'points' | 'spend12'>, shop: string, cfg: LoyaltyCfg): string {
  const first = (c.name ?? '').trim().split(/\s+/)[0] || 'Customer';
  const value = Math.floor((c.points * cfg.point_value_paise) / 100);
  return msg
    .replace(/\{name\}/g, first)
    .replace(/\{points\}/g, String(c.points))
    .replace(/\{value\}/g, `₹${value.toLocaleString('en-IN')}`)
    .replace(/\{tier\}/g, tierOf(c.spend12, cfg.tiers)?.name ?? '')
    .replace(/\{shop\}/g, shop);
}

export const TEMPLATES = {
  birthday: 'Happy birthday {name}! 🎂 Wishing you a wonderful year from {shop}. Visit us this week for a special birthday surprise. You have {points} points ({value}) to use.',
  anniversary: 'Happy anniversary {name}! 💐 Best wishes from {shop}. Come celebrate with something new for the two of you.',
  lapsed: 'Hello {name}, we miss you at {shop}! New collections have arrived. You still have {points} points ({value}) waiting for you.',
  due: 'Hello {name}, a gentle reminder from {shop}: ₹{due} is pending on your account. Please pay at your next visit or by UPI. Thank you!',
  feedback: 'Hello {name}, thank you for your feedback about {shop}. We are sorry your visit was not perfect. Could you tell us more so we can set it right?',
  festival: 'Hello {name}! 🪔 Festival collection is here at {shop}. Sarees, chudidhars, kids wear and more. You have {points} points ({value}) to use. See you soon!',
};
