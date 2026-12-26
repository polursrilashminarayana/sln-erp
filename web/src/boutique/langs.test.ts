import { expect, it } from 'vitest';
import { DICT, type Key } from './i18n';
import { allWords, extraWord } from './langs';

it('every word has all four languages and keeps its {numbers}', () => {
  for (const [k, v] of Object.entries(allWords)) {
    const w = v!.split('|');
    expect(w, k).toHaveLength(4);
    expect(w.every((x) => x.trim()), k).toBe(true);
    const need = (DICT.en[k as Key].match(/\{\w+\}/g) ?? []).sort().join();
    for (const x of w) expect((x.match(/\{\w+\}/g) ?? []).sort().join(), k).toBe(need);
  }
});
it('English and Tamil keep their own words', () => { expect(extraWord('en', 'bag')).toBeUndefined(); expect(extraWord('ta', 'bag')).toBeUndefined(); expect(extraWord('hi', 'bag')).toBe('बैग'); });
