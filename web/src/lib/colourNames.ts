// Colour names used in Indian textile shops → a swatch colour, so a new colour gets the right dot by itself.
const C: Record<string, string> = {
  // basics
  black: '#111111', white: '#ffffff', 'off white': '#f5f1e6', ivory: '#fffff0', cream: '#f6efd9', beige: '#e8d8b8', sandal: '#e3c79f', sandalwood: '#e3c79f',
  red: '#c8102e', maroon: '#7a1f2b', wine: '#722f37', burgundy: '#800020', 'blood red': '#8a0303', 'cherry red': '#b0102a', 'chilli red': '#c21807', 'tomato red': '#e5402f',
  arakku: '#8b1a1a', kumkum: '#c41e3a', 'kumkum red': '#c41e3a', rust: '#b7410e', brick: '#a5402d', 'brick red': '#a5402d', copper: '#b87333',
  pink: '#e75480', rose: '#f4a6b6', 'baby pink': '#f4c2c2', 'light pink': '#f8bbd0', 'onion pink': '#e8a2a8', 'rani pink': '#e0115f', rani: '#e0115f', magenta: '#c71585',
  'hot pink': '#ff3e96', 'dark pink': '#c2185b', 'lotus pink': '#e58fa6', 'peach pink': '#f5a99b', 'dusty pink': '#d8a7a7', 'rose gold': '#b76e79', 'candy pink': '#f7a1c4', fuchsia: '#d1157f',
  peach: '#f9c5a8', coral: '#f47c62', salmon: '#fa8072', orange: '#f28c28', saffron: '#f4a300', kavi: '#b5651d', 'kavi orange': '#b5651d', tangerine: '#f28500', 'mango yellow': '#f4b400',
  yellow: '#f2c80f', 'lemon yellow': '#f7ea48', lemon: '#f7ea48', 'turmeric yellow': '#e0a800', manjal: '#e0a800', mustard: '#d4a017', gold: '#c9a227', golden: '#c9a227', 'antique gold': '#a8892c', zari: '#c9a227',
  'butter yellow': '#f8e9a1', 'canary yellow': '#ffef00', 'honey': '#e5a823',
  green: '#2e9e4f', 'rama green': '#1d8f8a', rama: '#1d8f8a', 'ramar green': '#1d8f8a', 'bottle green': '#0b4d2c', 'parrot green': '#7ac142', parrot: '#7ac142', 'mint green': '#98e2c6', mint: '#98e2c6',
  'olive green': '#6b7a2a', olive: '#6b7a2a', 'mehendi green': '#76813a', mehendi: '#76813a', mehndi: '#76813a', mehandi: '#76813a', 'pista green': '#a9d08e', pista: '#a9d08e', 'leaf green': '#3a9d23',
  'emerald green': '#0f8a5f', emerald: '#0f8a5f', 'sea green': '#2e8b57', 'lime green': '#9acd32', lime: '#9acd32', 'pine green': '#01796f', 'forest green': '#228b22', 'army green': '#4b5320',
  'dark green': '#1a5e2e', 'light green': '#90ee90', 'elaichi green': '#9cae6b', elaichi: '#9cae6b', 'apple green': '#8db600', 'neon green': '#39ff14', 'kili pachai': '#7ac142', pachai: '#2e9e4f',
  'sage green': '#9caf88', sage: '#9caf88', 'teal green': '#00807a', teal: '#008080', 'peacock green': '#00836e', 'moss green': '#8a9a5b', 'grass green': '#5cb85c',
  blue: '#1e5bb8', 'navy blue': '#1b2a4a', navy: '#1b2a4a', 'sky blue': '#87ceeb', 'baby blue': '#a7c7e7', 'light blue': '#9ecbf0', 'peacock blue': '#006e7f', peacock: '#006e7f',
  'royal blue': '#2753c4', 'ink blue': '#203a72', 'dark blue': '#123a7a', 'turquoise blue': '#30b8c4', turquoise: '#30b8c4', 'firozi': '#30b8c4', 'ferozi': '#30b8c4', 'aqua blue': '#3fc5d6', aqua: '#3fc5d6',
  'cobalt blue': '#0047ab', cobalt: '#0047ab', 'denim blue': '#3b5b92', denim: '#3b5b92', 'powder blue': '#b0d4e6', 'steel blue': '#4682b4', 'ice blue': '#cfe8f3', 'airforce blue': '#5d8aa8', 'indigo': '#3f2a85',
  'ananda blue': '#2d6fb7', 'ms blue': '#1e5bb8', 'cyan': '#00b7c7', 'electric blue': '#1f6fff', 'midnight blue': '#191970', 'teal blue': '#367588', 'blue black': '#1c2333',
  purple: '#6a2c91', violet: '#7f3fbf', lavender: '#b497d6', lilac: '#c8a2c8', mauve: '#b784a7', plum: '#7d3c6b', 'onion purple': '#a26b8f', brinjal: '#5b2a4d', 'kathiri': '#5b2a4d', grape: '#6f2da8',
  'dark purple': '#4b1e6b', 'light purple': '#c3a6e0', orchid: '#da70d6', 'wine purple': '#6b2d5c',
  brown: '#6b3e26', coffee: '#6f4e37', chocolate: '#5c3317', 'coffee brown': '#6f4e37', tan: '#d2b48c', khaki: '#c3b091', camel: '#c19a6b', mocha: '#7b5d4a', 'dark brown': '#4a2c1d', 'light brown': '#a67b5b',
  'mud brown': '#70543e', 'cinnamon': '#a0522d', 'chikku': '#a47551', 'chiku': '#a47551', biscuit: '#d8b98a', 'skin': '#f1c27d', 'skin colour': '#f1c27d', nude: '#e3bc9a', fawn: '#e5aa70',
  grey: '#8a8a8a', gray: '#8a8a8a', 'ash grey': '#b2beb5', ash: '#b2beb5', 'light grey': '#c8c8c8', 'dark grey': '#4f4f4f', charcoal: '#36454f', 'charcoal grey': '#36454f', 'steel grey': '#71797e',
  'slate grey': '#708090', 'mouse grey': '#9b9b9b', 'melange grey': '#a9a9a9', 'grey melange': '#a9a9a9', silver: '#c0c0c0', 'anthra': '#383e42',
  multi: '#999999', multicolour: '#999999', multicolor: '#999999', printed: '#999999', assorted: '#999999',
};
const ALIAS: [RegExp, string][] = [[/\bcolou?rs?\b|\bshade\b/g, ''], [/\bgrey\b/g, 'grey'], [/\bgray\b/g, 'grey'], [/\bmehe?n?n?di\b|\bmehandi\b/g, 'mehendi'], [/\bramar?\b/g, 'rama'],
  [/\bpistha\b/g, 'pista'], [/\bmagenda\b/g, 'magenta'], [/\bmaron\b|\bmarron\b/g, 'maroon'], [/\bnavi\b/g, 'navy'], [/\bfiroza?\b|\bferoza?\b/g, 'firozi'], [/\bvoilet\b/g, 'violet']];

export const norm = (s: string) => {
  let x = ` ${s.toLowerCase().replace(/[^a-z ]/g, ' ')} `;
  for (const [re, to] of ALIAS) x = x.replace(re, to);
  return x.replace(/\s+/g, ' ').trim();
};
const mix = (hex: string, to: number, f: number) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - f) + to * f).toString(16).padStart(2, '0')).join('');

/** "Rama green" → "#1d8f8a"; "light rama" → a lighter tint; unknown → null. */
export function colourHex(name: string): string | null {
  const n = norm(name);
  if (!n) return null;
  if (C[n]) return C[n];
  const m = n.match(/^(light|pale|baby|pastel|soft|dark|deep|dull|bright|neon) (.+)$/);
  if (m) {
    const base = colourHex(m[2]);
    if (base) return /light|pale|baby|pastel|soft/.test(m[1]) ? mix(base, 255, 0.4) : /dark|deep|dull/.test(m[1]) ? mix(base, 0, 0.35) : base;
  }
  // "kanchi green", "sea green shade" → the last word that is a colour
  const words = n.split(' ');
  for (let i = 1; i < words.length; i++) { const h = C[words.slice(i).join(' ')]; if (h) return h; }
  for (const w of words.reverse()) if (C[w]) return C[w];
  return null;
}

/** Names to suggest while typing, in Title Case. */
export const COLOUR_NAMES: string[] = Object.keys(C).filter((k) => !['kili pachai', 'pachai', 'manjal', 'kathiri'].includes(k))
  .map((k) => k.replace(/\b\w/g, (c) => c.toUpperCase())).sort();

/** The longest known colour name inside spoken/written text ("rama green silk saree" → "Rama Green"). */
export function findColour(text: string): string | null {
  const n = ` ${norm(text)} `;
  let best = '';
  for (const k of Object.keys(C)) if (k.length > best.length && n.includes(` ${k} `)) best = k;
  return best ? best.replace(/\b\w/g, (c) => c.toUpperCase()) : null;
}

export const titleCase = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
