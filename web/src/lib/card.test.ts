import { describe, expect, it } from 'vitest';
import { cardLine, shownStamps, type CardState } from './card';

const c = (p: Partial<CardState>): CardState => ({ visits: 4, reward_points: 100, min_bill: 50000, stamps: 0, due: false, just_won: false, ...p });
describe('loyalty card', () => {
  it('counts what is left', () => {
    expect(cardLine(c({ stamps: 1 }), 100).en).toBe('3 more visits to get ₹100');
    expect(cardLine(c({ stamps: 3 }), 100).en).toBe('1 more visit to get ₹100');
  });
  it('uses the point value', () => expect(cardLine(c({ stamps: 3 }), 50).en).toContain('₹50'));
  it('stays full right after the reward', () => {
    expect(shownStamps(c({ just_won: true }))).toBe(4);
    expect(cardLine(c({ just_won: true }), 100).en).toBe('Card full! ₹100 added to your points');
  });
  it('never draws more stamps than places', () => expect(shownStamps(c({ stamps: 9 }))).toBe(4));
});
