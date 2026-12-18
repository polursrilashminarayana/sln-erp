import { describe, expect, it } from 'vitest';
import { DEFAULT_LOYALTY, daysUntilYearly, fillTemplate, matches, tierOf, type Cust } from './crm';

const c = (o: Partial<Cust>): Cust => ({
  id: '1', mobile: '9876543210', name: 'Lakshmi Devi', birthday: null, anniversary: null, area: 'Polur', notes: null, tags: [],
  whatsapp_ok: true, created_at: '', visits: 3, spent: 1200000, spend12: 1200000, first_visit: '2026-01-01', last_visit: '2026-12-01',
  points: 120, rating: null, ...o,
});
const T = DEFAULT_LOYALTY.tiers;

describe('tiers', () => {
  it('picks the highest tier reached', () => {
    expect(tierOf(0, T)?.name).toBe('Silver');
    expect(tierOf(2499999, T)?.name).toBe('Silver');
    expect(tierOf(2500000, T)?.name).toBe('Gold');
    expect(tierOf(9000000, T)?.name).toBe('Platinum');
  });
});

describe('dates', () => {
  it('counts days to the next birthday', () => {
    expect(daysUntilYearly('1990-12-18', '2026-12-18')).toBe(0);
    expect(daysUntilYearly('1990-12-25', '2026-12-18')).toBe(7);
    expect(daysUntilYearly('1990-12-10', '2026-12-18')).toBe(357);
    expect(daysUntilYearly('2000-02-29', '2027-02-27')).toBe(1);
    expect(daysUntilYearly(null, '2026-12-18')).toBe(null);
  });
});

describe('groups', () => {
  const today = '2026-12-18';
  it('filters', () => {
    expect(matches(c({}), { q: 'laksh' }, today, T)).toBe(true);
    expect(matches(c({}), { q: '98765' }, today, T)).toBe(true);
    expect(matches(c({}), { lapsedDays: 90 }, today, T)).toBe(false);
    expect(matches(c({ last_visit: '2026-08-01' }), { lapsedDays: 90 }, today, T)).toBe(true);
    expect(matches(c({ birthday: '1990-12-30' }), { specialMonth: true }, today, T)).toBe(true);
    expect(matches(c({}), { tier: 'Gold' }, today, T)).toBe(false);
    expect(matches(c({ tags: ['Wedding'] }), { tag: 'wedding' }, today, T)).toBe(true);
    expect(matches(c({}), { area: 'polur', minVisits: 3 }, today, T)).toBe(true);
  });
  it('fills messages', () => {
    expect(fillTemplate('Hi {name}, {points} points = {value} · {tier} · {shop}', c({}), 'SLN', DEFAULT_LOYALTY))
      .toBe('Hi Lakshmi, 120 points = ₹120 · Silver · SLN');
    expect(fillTemplate('Hi {name}', c({ name: null }), 'SLN', DEFAULT_LOYALTY)).toBe('Hi Customer');
  });
});
