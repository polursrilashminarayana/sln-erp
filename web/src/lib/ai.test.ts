import { afterEach, describe, expect, it, vi } from 'vitest';
import { ask, forModel, paiseToRupees, systemPrompt, TOOLS } from './ai';
import { REPORTS } from './reports';

afterEach(() => vi.unstubAllGlobals());

describe('ai helpers', () => {
  it('offers every report as a tool and in the prompt', () => {
    const enumKeys = (TOOLS[0].functionDeclarations[0].parameters as { properties: { name: { enum: string[] } } }).properties.name.enum;
    expect(enumKeys).toEqual(REPORTS.map((r) => r.key));
    expect(systemPrompt('2026-12-18', 'SLN')).toContain('- sales_day: Sales by day');
  });
  it('turns paise into rupees for the model', () => {
    const def = REPORTS.find((r) => r.key === 'sales_staff');
    expect(forModel(def, [{ staff: 'Kavitha', sales: 2650000, bills: 17, staff_id: 'x' }])).toEqual({ rows: [{ staff: 'Kavitha', sales: 26500, bills: 17 }], total_rows: 1 });
    expect(paiseToRupees({ today: { sales: 684200, bills: 47, items: 112 }, stock: { value: 100, low: 3 } })).toEqual({ today: { sales: 6842, bills: 47, items: 112 }, stock: { value: 1, low: 3 } });
  });
  it('runs the tool the model asks for and returns the answer', async () => {
    const replies = [
      { candidates: [{ content: { parts: [{ functionCall: { name: 'run_report', args: { name: 'sales_staff', from: '2026-12-01', to: '2026-12-18' } } }] } }] },
      { candidates: [{ content: { parts: [{ text: 'Kavitha sold the most: ₹26,500.' }] } }] },
    ];
    const fetchMock = vi.fn().mockImplementation(async () => ({ ok: true, status: 200, json: async () => replies.shift() }));
    vi.stubGlobal('fetch', fetchMock);
    const run = vi.fn().mockResolvedValue({ rows: [{ staff: 'Kavitha', sales: 26500 }] });
    const r = await ask({ gemini_key: 'k', model: 'gemini-2.5-flash' }, 'Who sold most this month?', [], 'sys', run);
    expect(run).toHaveBeenCalledWith('run_report', { name: 'sales_staff', from: '2026-12-01', to: '2026-12-18' });
    expect(r.answer).toBe('Kavitha sold the most: ₹26,500.');
    expect(r.used).toEqual(['sales_staff 2026-12-01→2026-12-18']);
    const second = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(second.contents.at(-1).parts[0].functionResponse.name).toBe('run_report');
    expect(fetchMock.mock.calls[0][1].headers['x-goog-api-key']).toBe('k');
  });
  it('explains a bad key', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 400, json: async () => ({ error: { message: 'API key not valid. Please pass a valid API key.' } }) }));
    await expect(ask({ gemini_key: 'bad', model: 'm' }, 'q', [], 's', vi.fn())).rejects.toThrow('not valid');
  });
});

describe('model and history', () => {
  it('moves old 2.x model names to the current default', async () => {
    const { modelOf, DEFAULT_MODEL } = await import('./ai');
    expect(modelOf({ gemini_key: 'k', model: 'gemini-2.5-flash' })).toBe(DEFAULT_MODEL);
    expect(modelOf({ gemini_key: 'k', model: '' })).toBe(DEFAULT_MODEL);
    expect(modelOf({ gemini_key: 'k', model: 'gemini-3.6-flash' })).toBe('gemini-3.6-flash');
  });
  it('keeps history starting at a question', async () => {
    const { trimHistory } = await import('./ai');
    const h = [
      { role: 'user' as const, parts: [{ text: 'q1' }] },
      { role: 'model' as const, parts: [{ functionCall: { name: 'dashboard', args: {} } }] },
      { role: 'user' as const, parts: [{ functionResponse: { name: 'dashboard', response: {} } }] },
      { role: 'model' as const, parts: [{ text: 'a1' }] },
      { role: 'user' as const, parts: [{ text: 'q2' }] },
      { role: 'model' as const, parts: [{ text: 'a2' }] },
    ];
    expect(trimHistory(h, 4).map((c) => c.parts[0].text ?? '·')).toEqual(['q2', 'a2']);
    expect(trimHistory(h, 12)).toHaveLength(6);
  });
});
