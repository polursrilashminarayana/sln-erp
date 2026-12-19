import { describe, expect, it } from 'vitest';
import { bestAuto, evalOffer, freeGap, nextAuto, offerBadge, type Offer } from './offers';

const o = (p: Partial<Offer>): Offer => ({ code: null, title: 't', kind: 'percent', value: 10, min_order: 0, min_qty: 0, max_off: null, ends_at: null, auto: true, ...p });

describe('website offers', () => {
  it('works out percent, flat and free delivery like the server', () => {
    expect(evalOffer(o({ value: 10 }), 44000, 2)).toEqual({ discount: 4400, free: false });
    expect(evalOffer(o({ value: 50, max_off: 10000 }), 44000, 2).discount).toBe(10000);
    expect(evalOffer(o({ kind: 'flat', value: 10000 }), 5000, 1).discount).toBe(5000);
    expect(evalOffer(o({ kind: 'free_delivery' }), 100, 1)).toEqual({ discount: 0, free: true });
  });
  it('says what is missing', () => {
    expect(evalOffer(o({ min_order: 50000 }), 44000, 2)).toMatchObject({ err: 'min_order', need: 6000 });
    expect(evalOffer(o({ min_qty: 3 }), 44000, 2)).toMatchObject({ err: 'min_qty', need: 1 });
  });
  it('picks the automatic offer that saves most', () => {
    const offers = [o({ title: 'a', kind: 'flat', value: 5000 }), o({ title: 'b', kind: 'free_delivery' }), o({ title: 'c', code: 'X', auto: false, kind: 'flat', value: 99999 })];
    expect(bestAuto(offers, 44000, 2, 6000)?.offer.title).toBe('b');
    expect(bestAuto(offers, 44000, 2, 0)?.offer.title).toBe('a');
    expect(bestAuto([], 1, 1, 0)).toBeNull();
  });
  it('finds the next offer to reach and the free-delivery gap', () => {
    expect(nextAuto([o({ min_qty: 3, kind: 'flat', value: 10000 })], 44000, 2)).toMatchObject({ err: 'min_qty', need: 1 });
    expect(freeGap(80000, { code: 'TN', name: 'TN', fee: 6000, free_above: 99900 })).toBe(19900);
    expect(freeGap(80000, { code: 'IN', name: 'IN', fee: 6000, free_above: null })).toBeNull();
    expect(offerBadge(o({ kind: 'flat', value: 10000 }))).toBe('₹100 OFF');
  });
});
