import { describe, expect, it } from 'vitest';
import { placeFor, RICH, richOf, txt } from './richCfg';

const item = (id: string) => RICH.collections.items.find((i) => i.id === id)!;
const shop = [{ name: 'Palazzo', category: 'Pants', group: 'Women Readymades' }, { name: 'Synthetic Set', category: 'Churidar Sets', group: 'Women Readymades' }, { name: 'Formal', category: 'Shirts', group: 'Men' }, { name: 'Party frock', category: 'Frocks', group: 'Kids' }];
describe('home page look', () => {
  it('sends women, men and kids to their own products', () => {
    expect(placeFor(item('women'), shop)).toBe('#/c/Women%20Readymades');
    expect(placeFor(item('men'), shop)).toBe('#/c/Men');
    expect(placeFor(item('kids'), shop)).toBe('#/c/Kids');
  });
  it('never mistakes women for men', () => { expect(placeFor(item('men'), shop.slice(0, 2))).toBeNull(); });
  it('opens the WhatsApp form when nothing is online', () => {
    expect(placeFor(item('silks'), shop)).toBeNull(); expect(placeFor(item('kids'), [])).toBeNull();
    expect(placeFor({ ...item('men'), link: '#/c/Gone' }, shop)).toBeNull();
    expect(placeFor({ ...item('men'), link: 'ask' }, shop)).toBeNull();
  });
  it('leggings and pants card does not open men’s pants', () => { expect(placeFor(item('pants'), [{ name: 'Jeans', category: 'Men Pants', group: 'Men' }])).toBeNull(); });
  it('uses the chosen link and new cards by name', () => {
    expect(placeFor({ ...item('men'), link: '#/new' }, shop)).toBe('#/new');
    expect(placeFor({ id: 'z1', on: true, photo: '', name: { en: 'Shirts' }, link: 'auto' }, shop)).toBe('#/k/Shirts');
    expect(placeFor({ id: 'z2', on: true, photo: '', name: { en: 'Boys wear' }, link: 'auto' }, shop)).toBe('#/c/Kids');
  });
  it('keeps defaults for parts not saved, and English when Tamil is empty', () => {
    expect(richOf(null)).toEqual(RICH);
    const r = richOf({ ask: { ...RICH.ask, on: false } }); expect(r.ask.on).toBe(false); expect(r.banner).toEqual(RICH.banner);
    expect(txt({ en: 'Hi', ta: ' ' }, 'ta')).toBe('Hi'); expect(txt({ en: 'Hi', ta: 'வா' }, 'ta')).toBe('வா');
  });
});
