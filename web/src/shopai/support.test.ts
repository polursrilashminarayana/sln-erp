import { describe, expect, it } from 'vitest';
import { shopOpenNow } from './api';

describe('shop open now (India time, 7 AM – 10 PM)', () => {
  it('is open at 9 AM and 9:30 PM IST, closed at 6 AM and 10:30 PM IST', () => {
    expect(shopOpenNow(7, 22, new Date('2026-12-19T03:30:00Z'))).toBe(true); // 9:00 IST
    expect(shopOpenNow(7, 22, new Date('2026-12-19T16:00:00Z'))).toBe(true); // 21:30 IST
    expect(shopOpenNow(7, 22, new Date('2026-12-19T00:30:00Z'))).toBe(false); // 6:00 IST
    expect(shopOpenNow(7, 22, new Date('2026-12-19T17:00:00Z'))).toBe(false); // 22:30 IST
  });
});
