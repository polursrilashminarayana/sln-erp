import { describe, expect, it } from 'vitest';
import { cellQty, chartCards, chartRows, priceFor, writtenCards } from './chartGrid';
import type { CardSetup } from './cards';

const setup: CardSetup = {
  cards: [
    { id: 'a', brand: 'Fly Feel', card_no: '02', colour_id: 'k' },
    { id: 'b', brand: 'Fly Feel', card_no: '1', colour_id: 'w' },
    { id: 'c', brand: 'Fly Feel', card_no: '11', colour_id: 'm' },
    { id: 'd', brand: '', card_no: '5', colour_id: 'w' },
  ],
  rule: { on: true, prefixes: { L: '0', XL: '00', XXL: '000' } },
  colourName: { k: 'Black', w: 'White', m: 'Maroon' },
};
const head = { brand: 'Fly Feel', name: 'Full Length Leggings', category: 'Leggings', mrp: '280', price: '220', cost: '130' };

describe('colour-chart bulk add', () => {
  it('adds up 9+5', () => {
    expect(cellQty('9+5')).toBe(14); expect(cellQty('')).toBe(0); expect(cellQty(' 12 ')).toBe(12);
  });
  it('lists the brand chart in number order, else the any-brand chart', () => {
    expect(chartCards(setup, 'fly feel').map((c) => `${c.card} ${c.colour}`)).toEqual(['1 White', '2 Black', '11 Maroon']);
    expect(chartCards(setup, 'Other').map((c) => c.card)).toEqual(['5']);
  });
  it('makes SKUs even when the automatic tick is off', () => {
    const off = { ...setup, rule: { ...setup.rule, on: false } };
    expect(chartRows(head, ['L', 'XL', 'XXL'], chartCards(off, 'Fly Feel'), { '1|L': '7+1' }, off).map((r) => `${r.sku}:${r.qty}`)).toEqual(['01:8']);
  });
  it('makes only the cards and sizes written in the notes (a written 0 counts), SKU = zeros by size + card', () => {
    const qty = { '1|L': '10', '1|XL': '11', '11|XXL': '8+5', '2|L': '0', '2|XL': ' ' };
    const rows = chartRows(head, ['L', 'XL', 'XXL'], chartCards(setup, 'Fly Feel'), qty, setup);
    expect(rows.map((r) => `${r.sku}:${r.qty}`)).toEqual(['01:10', '001:11', '02:0', '00011:13']);
    expect(rows[0]).toMatchObject({ brand: 'Fly Feel', name: 'Full Length Leggings', colour: 'White', mrp: '280', price: '220', cost: '130', size: 'L' });
    expect(writtenCards(chartCards(setup, 'Fly Feel'), ['L', 'XL', 'XXL'], qty).map((c) => c.card)).toEqual(['1', '2', '11']);
  });
  it('uses a different price per size when typed, else the top price', () => {
    const sp = { XXL: { mrp: '320', price: '260', cost: '' }, xl: { price: '240' } };
    expect(priceFor(head, sp, 'XXL')).toEqual({ mrp: '320', price: '260', cost: '130' });
    expect(priceFor(head, sp, 'L')).toEqual({ mrp: '280', price: '220', cost: '130' });
    const rows = chartRows(head, ['L', 'XXL'], chartCards(setup, 'Fly Feel'), { '1|L': '2', '1|XXL': '3' }, setup, sp);
    expect(rows.map((r) => `${r.size}:${r.mrp}/${r.price}/${r.cost}`)).toEqual(['L:280/220/130', 'XXL:320/260/130']);
  });
});
