import { describe, expect, it } from 'vitest';
import { fetchAll } from './fetchAll';

describe('fetchAll', () => {
  it('reads page after page until a short page', async () => {
    const rows = Array.from({ length: 2345 }, (_, i) => i);
    const calls: [number, number][] = [];
    const r = await fetchAll<number>(async (a, b) => { calls.push([a, b]); return { data: rows.slice(a, b + 1), error: null }; });
    expect(r.data).toHaveLength(2345);
    expect(calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });
  it('stops on an error', async () => {
    const r = await fetchAll<number>(async () => ({ data: null, error: { message: 'x' } }));
    expect(r.error?.message).toBe('x');
  });
});
