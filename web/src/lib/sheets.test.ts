import { describe, expect, it } from 'vitest';
import { fitsA4, layoutSheets, LAYOUTS } from './sheets';

describe('sticker sheets', () => {
  it('every layout fits on A4', () => {
    for (const l of LAYOUTS) expect(fitsA4(l), l.name).toBe(true);
  });
  it('fills sheets in order and skips used stickers', () => {
    const l = LAYOUTS[0]; // 24 per sheet
    const sheets = layoutSheets(Array.from({ length: 30 }, (_, i) => i + 1), l, 5);
    expect(sheets).toHaveLength(2);
    expect(sheets[0].slice(0, 4).every((p) => p.item === null)).toBe(true);
    expect(sheets[0][4].item).toBe(1);
    expect(sheets[1].filter((p) => p.item !== null)).toHaveLength(10);
    expect(sheets[0][3]).toMatchObject({ x: 0, y: 37.5 });
  });
});
