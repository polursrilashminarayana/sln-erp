// Spoken words at the counter ("leggings XL black two", "கருப்பு லெக்கின்ஸ் எக்ஸ் எல் இரண்டு") → what to look for.
import { findColour } from './colourNames';

const TA: [RegExp, string][] = [
  [/கிளி ?பச்சை/g, 'parrot green'], [/பாட்டில் ?(க்ரீன்|கிரீன்|பச்சை)/g, 'bottle green'], [/ராமா|ராமர்/g, 'rama'], [/மெஹந்தி|மெகந்தி|மருதாணி/g, 'mehendi'],
  [/மயில் ?(நீலம்|ப்ளூ)|பீகாக்/g, 'peacock blue'], [/அரக்கு/g, 'arakku'], [/காவி/g, 'kavi'], [/ராணி/g, 'rani'], [/ஆனியன்|வெங்காய/g, 'onion'], [/வைன்|ஒயின்/g, 'wine'], [/மேங்கோ|மாம்பழ/g, 'mango'], [/பிஸ்தா/g, 'pista'], [/கத்திரி/g, 'brinjal'], [/சந்தன/g, 'sandal'], [/மஸ்டர்டு|கடுகு/g, 'mustard'],
  [/கருப்பு|கறுப்பு/g, 'black'], [/வெள்ளை/g, 'white'], [/சிவப்பு|ரெட்/g, 'red'], [/நீலம்|ப்ளூ/g, 'blue'], [/பச்சை|க்ரீன்|கிரீன்/g, 'green'],
  [/மஞ்சள்|எல்லோ/g, 'yellow'], [/இளஞ்சிவப்பு|ரோஸ்|பிங்க்/g, 'pink'], [/ஆரஞ்சு/g, 'orange'], [/ஊதா|பர்பிள்/g, 'purple'], [/சாம்பல்|கிரே/g, 'grey'],
  [/மரூன்/g, 'maroon'], [/கோல்டு|தங்க/g, 'gold'], [/நேவி/g, 'navy'], [/பிரவுன்|காபி/g, 'brown'], [/பீச்/g, 'peach'], [/கிரீம்/g, 'cream'],
  [/சேலை|புடவை|சாரி/g, 'saree'], [/பட்டு/g, 'silk'], [/காட்டன்|பருத்தி/g, 'cotton'], [/லெக்கின்ஸ்|லெக்கிங்ஸ்/g, 'leggings'],
  [/குர்த்தி|குர்தி/g, 'kurti'], [/சுடிதார்|சுரிதார்/g, 'churidar'], [/நைட்டி/g, 'nighty'], [/ஜீன்ஸ்/g, 'jeans'], [/சட்டை|ஷர்ட்/g, 'shirt'],
  [/டீ ?ஷர்ட்/g, 't-shirt'], [/ரவிக்கை|ப்ளவுஸ்/g, 'blouse'], [/பாவாடை|பெட்டிகோட்/g, 'petticoat'], [/வேஷ்டி|வேட்டி/g, 'dhoti'], [/லுங்கி/g, 'lungi'],
  [/துண்டு|டவல்/g, 'towel'], [/துப்பட்டா|ஷால்/g, 'dupatta'], [/பேண்ட்/g, 'pant'], [/ஷார்ட்ஸ்/g, 'shorts'], [/டாப்/g, 'top'], [/ஃப்ராக்|பிராக்/g, 'frock'],
  [/இன்னர்/g, 'inner'], [/பனியன்/g, 'banian'], [/ஜட்டி/g, 'brief'],
];
const SIZES: [RegExp, string][] = [
  [/(ட்ரிபிள்|triple|3) ?(எக்ஸ்|x) ?(எல்|l)\b/gi, 'XXXL'], [/(டபுள்|double|2) ?(எக்ஸ்|x) ?(எல்|l)\b/gi, 'XXL'], [/\bxxl\b/gi, 'XXL'], [/\bxxxl\b/gi, 'XXXL'],
  [/(எக்ஸ் ?எல்|\bx ?l\b|\bxl\b|extra large)/gi, 'XL'], [/(எக்ஸ் ?எஸ்|\bxs\b|extra small)/gi, 'XS'],
  [/(^|\s)(எல்|large|\bl\b)(?=\s|$)/gi, ' L'], [/(^|\s)(எம்|medium|\bm\b)(?=\s|$)/gi, ' M'], [/(^|\s)(எஸ்|small|\bs\b)(?=\s|$)/gi, ' S'],
  [/ஃப்ரீ ?சைஸ்|free ?size/gi, 'FREE'],
];
const NUMS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  ஒன்று: 1, ஒண்ணு: 1, ஒரு: 1, இரண்டு: 2, ரெண்டு: 2, மூன்று: 3, மூணு: 3, நான்கு: 4, நாலு: 4, ஐந்து: 5, அஞ்சு: 5, ஆறு: 6, ஏழு: 7, எட்டு: 8, ஒன்பது: 9, பத்து: 10,
};
const COLOURS = ['black', 'white', 'red', 'blue', 'green', 'yellow', 'pink', 'orange', 'purple', 'grey', 'gray', 'maroon', 'gold', 'navy', 'brown', 'peach', 'cream', 'beige', 'violet', 'silver'];

export interface Spoken { text: string; size: string | null; colour: string | null; qty: number }

export function parseSpeech(said: string): Spoken {
  let s = ` ${said.toLowerCase()} `;
  for (const [re, en] of TA) s = s.replace(re, ` ${en} `);
  let size: string | null = null;
  for (const [re, v] of SIZES) {
    if (size) break;
    s = s.replace(re, () => { size = v.trim(); return ' '; });
  }
  let qty = 1;
  s = s.replace(/(?:^|\s)(\d{1,2}|[a-z\u0B80-\u0BFF]+)(?=\s|$)/g, (m, w: string) => {
    const n = /^\d+$/.test(w) ? Number(w) : NUMS[w];
    if (n && n <= 50) { qty = n; return ' '; }
    return m;
  });
  s = s.replace(/\b(pieces?|pcs|நம்பர்|பீஸ்|வேணும்|வேண்டும்|குடுங்க|கொடுங்க|add|size|சைஸ்)\b/g, ' ');
  const colour = findColour(s)?.toLowerCase() ?? COLOURS.find((c) => new RegExp(`\\b${c}\\b`).test(s)) ?? null;
  return { text: s.replace(/\s+/g, ' ').trim(), size, colour, qty };
}

type Rec = { lang: string; interimResults: boolean; maxAlternatives: number; onresult: (e: { results: { 0: { transcript: string } }[] }) => void; onerror: (e: { error: string }) => void; onend: () => void; start: () => void; stop: () => void };
export function speechSupported(): boolean {
  const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
}
/** Listen once; resolves with what was said. */
export function listen(lang: 'ta-IN' | 'en-IN'): { done: Promise<string>; stop: () => void } {
  const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
  const C = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!C) return { done: Promise.reject(new Error('This browser cannot listen. Use Chrome.')), stop: () => undefined };
  const r = new C();
  r.lang = lang; r.interimResults = false; r.maxAlternatives = 1;
  const done = new Promise<string>((res, rej) => {
    let got = '';
    r.onresult = (e) => { got = e.results[0]?.[0]?.transcript ?? ''; };
    r.onerror = (e) => rej(new Error(e.error === 'not-allowed' ? 'Allow the microphone for this page.' : e.error === 'no-speech' ? 'Did not hear anything. Try again.' : e.error));
    r.onend = () => res(got);
  });
  r.start();
  return { done, stop: () => r.stop() };
}
