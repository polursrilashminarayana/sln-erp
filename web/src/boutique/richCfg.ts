// What the owner can change on the website home page (ERP › Website › Home page look). Saved in setting "site_extra" under "rich".
// Anything not saved yet uses the defaults below. ta = Tamil; when Tamil is left empty the website shows the English words.
export interface Txt { en: string; ta?: string }
/** photo: a path in the "shop" storage, or "rich:name" = a built-in picture. link: "auto" (collections), "ask" (WhatsApp form) or a website address like #/new. */
export interface RichSlide { id: string; on: boolean; photo: string; a: Txt; b: Txt; text: Txt; button: Txt; link: string; ask: boolean }
export interface RichItem { id: string; on: boolean; photo: string; name: Txt; link: string }
export interface RichCfg {
  banner: { on: boolean; slides: RichSlide[] };
  collections: { on: boolean; title: Txt; items: RichItem[] };
  ask: { on: boolean; a: Txt; b: Txt; text: Txt };
  story: { on: boolean; photo: string; a: Txt; b: Txt; text: Txt; parking: Txt; note: Txt };
}
export const BUILT_IN = ['hero', 'family', 'line', 'silk', 'shelf', 'women', 'men', 'kids', 'c0', 'c1', 'c2', 'c3', 'c4'];
const x = (en: string, ta: string): Txt => ({ en, ta });

export const RICH: RichCfg = {
  banner: { on: true, slides: [
    { id: 'welcome', on: true, photo: 'rich:hero', a: x('Silks for your most', 'உங்கள் பொன்னான நாளுக்கு'), b: x('precious day.', 'பட்டுப் புடவைகள்'), text: x('Silks, sarees and readymades for the whole family, in Polur.', 'பட்டு, புடவை, குடும்பத்தில் அனைவருக்கும் ரெடிமேட் உடைகள். போளூரில்.'), button: x('Shop online', 'ஆன்லைனில் வாங்க'), link: '#/all', ask: true },
    { id: 'family', on: true, photo: 'rich:family', a: x('Readymades for', 'பெண்கள், ஆண்கள், குழந்தைகள்'), b: x('women, men and kids.', 'அனைவருக்கும் ரெடிமேட்'), text: x('New clothes for the whole family from one shop.', 'குடும்பம் முழுவதற்கும் புதிய உடைகள், ஒரே கடையில்.'), button: x('New arrivals', 'புதிய வரவுகள்'), link: '#/new', ask: true },
    { id: 'wedding', on: true, photo: 'rich:line', a: x('From muhurtham', 'முகூர்த்தப் புடவை முதல்'), b: x('to reception.', 'வரவேற்பு வரை'), text: x('Tell us the colour and budget. We send saree photos to you on WhatsApp.', 'நிறமும் பட்ஜெட்டும் சொல்லுங்கள். புடவைப் படங்களை WhatsApp‑ல் அனுப்புகிறோம்.'), button: x('Ask on WhatsApp', 'WhatsApp‑ல் கேட்க'), link: 'ask', ask: false },
  ] },
  collections: { on: true, title: x('Explore our collections', 'எங்கள் கலெக்‌ஷன்'), items: [
    { id: 'women', on: true, photo: 'rich:women', name: x('Women’s wear', 'பெண்கள் உடை'), link: 'auto' },
    { id: 'men', on: true, photo: 'rich:men', name: x('Men’s wear', 'ஆண்கள் உடை'), link: 'auto' },
    { id: 'kids', on: true, photo: 'rich:kids', name: x('Kids’ wear', 'குழந்தைகள் உடை'), link: 'auto' },
    { id: 'silks', on: true, photo: 'rich:c0', name: x('Wedding silks', 'கல்யாணப் பட்டு'), link: 'auto' },
    { id: 'sarees', on: true, photo: 'rich:c1', name: x('Festival sarees', 'பண்டிகைப் புடவை'), link: 'auto' },
    { id: 'tops', on: true, photo: 'rich:c2', name: x('Churidars and tops', 'சுடிதார், டாப்ஸ்'), link: 'auto' },
    { id: 'pants', on: true, photo: 'rich:c3', name: x('Leggings and pants', 'லெக்கிங்ஸ், பேன்ட்'), link: 'auto' },
    { id: 'blouse', on: true, photo: 'rich:c4', name: x('Blouse materials', 'பிளவுஸ் துணி'), link: 'auto' },
  ] },
  ask: { on: true, a: x('Can’t find it?', 'கிடைக்கவில்லையா?'), b: x('Ask us.', 'எங்களிடம் கேளுங்கள்'), text: x('We have much more in the shop than online. Choose what you want, and we reply on WhatsApp with photos and prices.', 'ஆன்லைனில் இருப்பதை விடக் கடையில் அதிகம் உள்ளது. வேண்டியதைத் தேர்வு செய்யுங்கள்; படங்களும் விலையும் WhatsApp‑ல் அனுப்புகிறோம்.') },
  story: { on: true, photo: 'rich:shelf', a: x('Your family’s', 'போளூரின்'), b: x('silk shop in Polur.', 'குடும்பத் துணிக்கடை'), text: x('Silks, sarees and readymades for women, men and kids, all under one roof. Come in, feel the fabric and take your time choosing.', 'பட்டு, புடவை, பெண்கள், ஆண்கள், குழந்தைகளுக்கான ரெடிமேட் உடைகள் ஒரே இடத்தில். நேரில் வந்து, துணியைத் தொட்டுப் பார்த்து, நிதானமாகத் தேர்வு செய்யுங்கள்.'),
    parking: x('Free, in front of the shop', 'இலவசம், கடைக்கு முன்பே'), note: x('Showroom and collection pictures are illustrations.', 'ஷோரூம், கலெக்‌ஷன் படங்கள் மாதிரிக் காட்சிகள்.') },
};

/** Saved settings on top of the defaults, section by section. */
export const richOf = (saved?: Partial<RichCfg> | null): RichCfg => ({
  banner: { ...RICH.banner, ...saved?.banner }, collections: { ...RICH.collections, ...saved?.collections },
  ask: { ...RICH.ask, ...saved?.ask }, story: { ...RICH.story, ...saved?.story },
});
export const txt = (v: Txt | undefined, lang: string): string => (lang === 'ta' && v?.ta?.trim() ? v.ta : v?.en ?? '');

export interface Place { name: string; category: string; group: string }
const MEN = /\b(men|mens|men['’]s|gents|male)\b/i, KIDS = /\b(kids?|child|children|boys?|girls?|baby|babies|infants?)\b/i, WOMEN = /\b(women|womens|women['’]s|ladies|female)\b/i;
const FIND: Record<string, RegExp> = {
  silks: /\bsilk sarees?\b|\bpattu\b|\bkanchi/i, sarees: /\bsarees?\b|\bsaris?\b/i, tops: /kurti|churidar|chudi|\btops?\b/i, pants: /legging|palazzo|patiala|\bpants?\b/i, blouse: /blouse|lining/i,
};
/** Where a collection card goes: its products online, or null = open the WhatsApp form (never an empty page). */
export function placeFor(item: RichItem, cards: Place[]): string | null {
  const grp = (c?: Place) => (c ? `#/c/${encodeURIComponent(c.group)}` : null), cat = (c?: Place) => (c ? `#/k/${encodeURIComponent(c.category)}` : null);
  if (item.link === 'ask') return null;
  if (item.link !== 'auto') {
    const m = item.link.match(/^#\/([ck])\/(.+)$/);
    if (!m) return item.link || null;
    let v = m[2]; try { v = decodeURIComponent(v); } catch { /* typed by hand */ }
    return cards.some((c) => (m[1] === 'c' ? c.group : c.category) === v) ? item.link : null;
  }
  const id = FIND[item.id] || ['women', 'men', 'kids'].includes(item.id) ? item.id
    : KIDS.test(item.name.en) ? 'kids' : WOMEN.test(item.name.en) ? 'women' : MEN.test(item.name.en) ? 'men' : '';
  const side = (c: Place) => (KIDS.test(`${c.group} ${c.category}`) ? 'kids' : WOMEN.test(`${c.group} ${c.category}`) ? 'women' : MEN.test(`${c.group} ${c.category}`) ? 'men' : '');
  if (id === 'women' || id === 'men' || id === 'kids') {
    const c = cards.find((k) => side(k) === id);
    return c ? (side({ ...c, category: '' }) === id ? grp(c) : cat(c)) : null;
  }
  const ladies = cards.filter((c) => !['men', 'kids'].includes(side(c)));   // tops, pants… on this page are the women's ones
  if (FIND[id]) return cat(ladies.find((c) => FIND[id].test(`${c.name} ${c.category}`)));
  const n = item.name.en.trim().toLowerCase();
  const same = cards.find((c) => c.category.toLowerCase() === n); if (same) return cat(same);
  return n && cards.some((c) => `${c.name} ${c.category}`.toLowerCase().includes(n)) ? `#/s/${encodeURIComponent(item.name.en.trim())}` : null;
}
