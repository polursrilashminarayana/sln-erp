// A4 sticker sheet layouts (all sizes in millimetres). Pick the one printed on the box of sticker paper.
export interface SheetLayout {
  id: string; name: string; cols: number; rows: number;
  w: number; h: number; top: number; left: number; gapX: number; gapY: number;
}

export const LAYOUTS: SheetLayout[] = [
  { id: 'a4-24-70x37', name: '24 per sheet · 70 × 37 mm (3 × 8)', cols: 3, rows: 8, w: 70, h: 37, top: 0.5, left: 0, gapX: 0, gapY: 0 },
  { id: 'a4-24-64x34', name: '24 per sheet · 64 × 34 mm (3 × 8, with margins)', cols: 3, rows: 8, w: 63.5, h: 33.9, top: 13.1, left: 7.2, gapX: 2.5, gapY: 0 },
  { id: 'a4-40-52x30', name: '40 per sheet · 52.5 × 29.7 mm (4 × 10)', cols: 4, rows: 10, w: 52.5, h: 29.7, top: 0, left: 0, gapX: 0, gapY: 0 },
  { id: 'a4-65-38x21', name: '65 per sheet · 38 × 21 mm (5 × 13)', cols: 5, rows: 13, w: 38.1, h: 21.2, top: 10.7, left: 4.7, gapX: 2.5, gapY: 0 },
  { id: 'a4-12-105x48', name: '12 per sheet · 105 × 48 mm (2 × 6)', cols: 2, rows: 6, w: 105, h: 48, top: 4.5, left: 0, gapX: 0, gapY: 0 },
];

export interface Placed<T> { item: T | null; x: number; y: number }

/** Lay out items onto sheets, skipping the first (startAt - 1) stickers of the first sheet. */
export function layoutSheets<T>(items: T[], l: SheetLayout, startAt = 1): Placed<T>[][] {
  const per = l.cols * l.rows;
  const skip = Math.min(Math.max(0, startAt - 1), per - 1);
  const slots: (T | null)[] = [...Array(skip).fill(null), ...items];
  const sheets: Placed<T>[][] = [];
  for (let s = 0; s * per < slots.length; s++) {
    sheets.push(slots.slice(s * per, (s + 1) * per).map((item, i) => ({
      item,
      x: l.left + (i % l.cols) * (l.w + l.gapX),
      y: l.top + Math.floor(i / l.cols) * (l.h + l.gapY),
    })));
  }
  return sheets;
}

/** Check a layout fits on A4 (210 × 297 mm). */
export function fitsA4(l: SheetLayout): boolean {
  const width = l.left + l.cols * l.w + (l.cols - 1) * l.gapX;
  const height = l.top + l.rows * l.h + (l.rows - 1) * l.gapY;
  return width <= 210.01 && height <= 297.01;
}
