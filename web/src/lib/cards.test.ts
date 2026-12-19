import { describe, expect, it } from 'vitest';
import { applyCards, cardIssues, findCard, type CardSetup } from './cards';

const setup: CardSetup = {
  cards: [{ id: '1', brand: 'Fly Feel', card_no: '54', colour_id: 'k' }, { id: '2', brand: '', card_no: '54', colour_id: 'r' }, { id: '3', brand: 'Fly Feel', card_no: '12', colour_id: 'g' }],
  rule: { on: true, prefixes: { L: '0', XL: '00', XXL: '000' } },
  colourName: { k: 'Black', r: 'Red', g: 'Rama Green' },
};
const row = (o: Partial<{ brand: string; size: string; colour: string; sku: string; card: string }>) => ({ brand: 'Fly Feel', size: 'L', colour: '', sku: '', card: '', ...o });

describe('colour cards and SKU rule', () => {
  it('fills colour and SKU', () => {
    expect(applyCards([row({ card: '54' }), row({ card: '54', size: 'XL' }), row({ card: '12', size: 'XXL' })], setup).map((r) => `${r.sku} ${r.colour}`))
      .toEqual(['054 Black', '0054 Black', '00012 Rama Green']);
  });
  it('brand chart first, then any-brand chart; card 054 = 54', () => {
    expect(findCard(setup.cards, 'Other', '54')?.colour_id).toBe('r');
    expect(findCard(setup.cards, 'fly feel', 'card 054')?.colour_id).toBe('k');
  });
  it('keeps typed values without a card, flags problems', () => {
    expect(applyCards([row({ sku: '999', colour: 'Blue' })], setup)[0]).toMatchObject({ sku: '999', colour: 'Blue' });
    expect(cardIssues(row({ card: '77', size: 'M' }), setup)).toEqual(['unknownCard', 'noPrefix']);
  });
});

import { skuFor as sf, skuClashes } from './cards';
describe('ankle length 2-digit cards', () => {
  const ones = { on: true, prefixes: { L: '1', XL: '11', XXL: '111' } };
  it('pads one-digit cards so they never clash', () => {
    expect([sf(ones, 'L', '1'), sf(ones, 'XL', '1'), sf(ones, 'L', '11'), sf(ones, 'XL', '11')]).toEqual(['101', '1101', '111', '1111']);
    expect(sf({ on: true, prefixes: { L: '0', XL: '00' } }, 'L', '1')).toBe('01');
  });
  it('finds clashes', () => {
    expect(skuClashes([{ sku: '111', size: 'XL', colour: 'White' }, { sku: '111', size: 'L', colour: 'Maroon' }])).toHaveLength(1);
    expect(skuClashes([{ sku: '114', size: 'L', colour: 'Rani Pink' }], new Map([['114', 'Ankle Length Rama Green XL']]))[0]).toContain('Rama Green');
  });
});
