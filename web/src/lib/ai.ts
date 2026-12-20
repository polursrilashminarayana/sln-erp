// AI helpers using Google Gemini (free tier) with the owner's own key, straight from the owner's browser.
// "Ask your shop": Gemini picks ready-made reports to run (it cannot write SQL or change anything), reads the numbers, answers.
import { REPORTS, type ReportDef } from './reports';

export interface AiCfg { gemini_key: string; model: string; shop_on?: boolean }
export type Part = { text?: string; inlineData?: { mimeType: string; data: string }; functionCall?: { name: string; args: Record<string, unknown> }; functionResponse?: { name: string; response: unknown }; thoughtSignature?: string };
export interface Content { role: 'user' | 'model'; parts: Part[] }
export type Runner = (name: string, args: Record<string, unknown>) => Promise<unknown>;

const API = 'https://generativelanguage.googleapis.com/v1beta/models';

export const TOOLS = [{
  functionDeclarations: [
    {
      name: 'run_report',
      description: 'Run one of the shop\'s ready-made reports for a date range and get its rows. Money is in rupees.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', enum: REPORTS.map((r) => r.key), description: 'Which report' },
          from: { type: 'string', description: 'Start date YYYY-MM-DD' },
          to: { type: 'string', description: 'End date YYYY-MM-DD' },
        },
        required: ['name', 'from', 'to'],
      },
    },
    {
      name: 'dashboard',
      description: 'Today\'s (or a given day\'s) summary: sales, bills, profit, month so far vs last month, payments, staff, best sellers, stock value, dues. Money is in rupees.',
      parameters: { type: 'object', properties: { day: { type: 'string', description: 'YYYY-MM-DD, default today' } } },
    },
    {
      name: 'find_stock',
      description: 'Stock in the shop right now, product-wise and item by item. Search with words: brand, product, size, colour, colour card number or SKU (e.g. "palazzo xl", "fly feel full length 019", "0054", "black leggings"). Leave query empty for every product. Returns product totals (pieces by size, low and out-of-stock items, value in rupees) and the matching items with colour card number, SKU, stock and status.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search words; empty = whole shop' },
          only: { type: 'string', enum: ['all', 'low', 'out'], description: 'all items, only low stock, or only out of stock' },
        },
      },
    },
    {
      name: 'reorder_forecast',
      description: 'Items to buy now: sales speed, days of stock left and suggested quantity for the next 30 days.',
      parameters: { type: 'object', properties: {} },
    },
  ],
}];

export function systemPrompt(today: string, shop: string): string {
  const list = REPORTS.map((r) => `- ${r.key}: ${r.en} (columns: ${r.cols.map((c) => c.k).join(', ')})`).join('\n');
  return [
    `You are the helpful assistant inside the billing software of ${shop}, a clothing shop (sarees, silks, readymades) in Polur, Tamil Nadu, India.`,
    `Today is ${today} (India time). The financial year starts on 1 April. "This month" means from the 1st of this month to today.`,
    'For stock questions (how many pieces, which sizes or colours are left, is an item available, low or out of stock, product-wise stock) use find_stock: one call per product the owner names. Leggings colours are known by colour card number; mention it with the colour.',
    'Answer the owner\'s question using the tools; never guess numbers. Use as few tool calls as needed (at most 4).',
    'Reply in the same language as the question (Tamil question → Tamil answer in simple words; English → simple English).',
    'Keep answers short: lead with the answer, then 2–5 bullet points with the key numbers. Write money as ₹ with Indian commas (₹1,25,000).',
    'If the data cannot answer the question, say so plainly and suggest which report to look at. Do not give tax or legal advice as fact.',
    'Reports available:', list,
  ].join('\n');
}

/** Money columns to rupees, drop ids, keep at most `max` rows so the request stays small. */
export function forModel(def: ReportDef | undefined, rows: Record<string, unknown>[], max = 150) {
  const money = new Set((def?.cols ?? []).filter((c) => c.type === 'money').map((c) => c.k));
  return {
    rows: rows.slice(0, max).map((r) => Object.fromEntries(Object.entries(r)
      .filter(([k]) => !k.endsWith('_id') && k !== 'id')
      .map(([k, v]) => [k, money.has(k) && typeof v === 'number' ? Math.round(v) / 100 : v]))),
    total_rows: rows.length,
  };
}

export function paiseToRupees(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(paiseToRupees);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) =>
    [k, typeof x === 'number' && /sales|profit|amount|value|due|dues|cost|taxable|total|cash|expenses|balance|price|mrp|out|_sales/.test(k) && !/qty|bills|items|count|points|pieces|days|ratings|low|^out$/.test(k) ? Math.round(x) / 100 : paiseToRupees(x)]));
  return v;
}

export const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
/** used for reading photos of notes and bills: better with handwriting */
export const CAREFUL_MODEL = 'gemini-3.6-flash';
export const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.6-flash'];
/** Old 2.x model names are no longer given to new keys: use the current default instead. */
export const modelOf = (cfg: AiCfg) => (!cfg.model || /^gemini-2/.test(cfg.model) ? DEFAULT_MODEL : cfg.model);

/** Keep the chat short, starting at one of the person's own questions (a cut call/answer pair would be refused). */
export function trimHistory(h: Content[], max = 12): Content[] {
  const cut = h.slice(-max);
  const i = cut.findIndex((c) => c.role === 'user' && c.parts.some((p) => p.text));
  return i < 0 ? [] : cut.slice(i);
}

async function call(cfg: AiCfg, body: unknown, model = modelOf(cfg)): Promise<Content> {
  const res = await fetch(`${API}/${model}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.gemini_key }, body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const m = (j as { error?: { message?: string; status?: string } }).error;
    if (res.status === 400 && /API key/i.test(m?.message ?? '')) throw new Error('The Gemini key is not valid. Check it in Smart helpers → AI setup.');
    if (res.status === 404 || /no longer available|not found for API version|is not found/i.test(m?.message ?? '')) throw new Error(`Gemini model ${model} is not available for this key. Choose another model in Smart helpers → AI setup.`);
    if (res.status === 429) throw new Error('The free Gemini limit is used up for now. Try again in a minute (or tomorrow).');
    throw new Error(m?.message ?? `Gemini error ${res.status}`);
  }
  const c = (j as { candidates?: { content?: Content }[] }).candidates?.[0]?.content;
  if (!c) throw new Error('Gemini gave no answer. Try asking in other words.');
  // keep every part as sent (Gemini 3 needs its thought signatures back on the next turn)
  return { role: 'model', parts: c.parts ?? [] };
}

/** One question → answer. `run` executes the tool calls against the shop database. Returns the answer and which reports were used. */
export async function ask(cfg: AiCfg, question: string, history: Content[], system: string, run: Runner): Promise<{ answer: string; used: string[]; history: Content[] }> {
  const contents: Content[] = [...trimHistory(history), { role: 'user', parts: [{ text: question }] }];
  const used: string[] = [];
  for (let step = 0; step < 5; step++) {
    const reply = await call(cfg, { systemInstruction: { parts: [{ text: system }] }, contents, tools: TOOLS, generationConfig: { thinkingConfig: { thinkingLevel: 'low' } } });
    contents.push(reply);
    const calls = reply.parts.filter((p) => p.functionCall);
    if (!calls.length) {
      return { answer: reply.parts.map((p) => p.text ?? '').join('').trim() || '—', used, history: trimHistory(contents) };
    }
    const responses: Part[] = [];
    for (const p of calls) {
      const { name, args } = p.functionCall!;
      used.push(name === 'run_report' ? `${String(args.name)} ${String(args.from)}→${String(args.to)}` : name);
      let result: unknown;
      try { result = await run(name, args); } catch (e) { result = { error: (e as Error).message }; }
      responses.push({ functionResponse: { name, response: { result } } });
    }
    contents.push({ role: 'user', parts: responses });
  }
  throw new Error('Could not finish the answer. Ask a simpler question.');
}

/** Short website description for a product. */
export async function writeDescription(cfg: AiCfg, p: { name: string; brand?: string | null; category?: string | null; colours: string[]; sizes: string[]; price?: number; notes?: string }, lang: 'en' | 'ta' = 'en'): Promise<string> {
  const prompt = [
    `Write a product description for an Indian clothing shop's website (Sri Lashmi Narayana Silks & Readymades, Polur).`,
    `Product: ${p.name}${p.brand ? ` by ${p.brand}` : ''}. Category: ${p.category ?? ''}.`,
    p.colours.length ? `Colours: ${p.colours.join(', ')}.` : '', p.sizes.length ? `Sizes: ${p.sizes.join(', ')}.` : '',
    p.price ? `Price ₹${Math.round(p.price / 100)}.` : '', p.notes ? `Owner's notes: ${p.notes}` : '',
    `Write ${lang === 'ta' ? 'in simple Tamil' : 'in simple English'}: one warm sentence, then 3–4 short lines starting with "• " about fabric/feel, fit, occasions and care.`,
    'Only say what is likely true for this kind of product; do not invent brand claims, certifications or exact fabric percentages unless given. No price, no emojis, under 70 words.',
  ].filter(Boolean).join('\n');
  const r = await call(cfg, { contents: [{ role: 'user', parts: [{ text: prompt }] }] });
  return r.parts.map((x) => x.text ?? '').join('').trim();
}

// ---------------------------------------------------------------- answers as JSON, pictures, PDFs
export type AiPart = Part;

/** Ask for an answer that follows a JSON schema (Gemini structured output). */
/** careful: the stronger model, more thinking and full photo detail — for reading handwriting and bills. Falls back to the chosen model. */
export async function askJson<T>(cfg: AiCfg, parts: Part[], schema: Record<string, unknown>, system?: string, opts: { careful?: boolean } = {}): Promise<T> {
  const body = (careful: boolean) => ({
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    contents: [{ role: 'user', parts }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: careful ? 0 : undefined,
      thinkingConfig: { thinkingLevel: careful ? 'high' : 'low' }, ...(careful ? { mediaResolution: 'MEDIA_RESOLUTION_HIGH' } : {}) },
  });
  let r: Content;
  if (opts.careful) {
    try { r = await call(cfg, body(true), CAREFUL_MODEL); }
    catch (e) {
      if (/key is not valid/i.test((e as Error).message)) throw e;
      // the careful model or its settings not available for this key: same request on the chosen model, without the extra settings
      const b = body(true) as { generationConfig: Record<string, unknown> }; delete b.generationConfig.mediaResolution;
      r = await call(cfg, b);
    }
  } else r = await call(cfg, body(false));
  const text = r.parts.map((x) => x.text ?? '').join('').trim();
  try { return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, '')) as T; }
  catch { throw new Error('The AI answer could not be read. Try again with a clearer photo.'); }
}

/** A photo (made smaller) or a PDF as an inline part. */
export async function fileToPart(file: Blob & { type: string; name?: string }, maxSide = 1600, quality = 0.85): Promise<Part> {
  let blob: Blob = file;
  if (file.type.startsWith('image/')) {
    const { shrinkImage } = await import('./image');
    blob = await shrinkImage(file as File, maxSide, quality);
  } else if (file.type !== 'application/pdf') throw new Error('Choose a photo (JPG/PNG) or a PDF');
  if (blob.size > 15 * 1024 * 1024) throw new Error('File is too big (over 15 MB)');
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { inlineData: { mimeType: blob.type || file.type, data: btoa(bin) } };
}
