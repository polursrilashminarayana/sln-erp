import { describe, expect, it } from 'vitest';
import { colourHex, findColour, titleCase } from './colourNames';
import { parseSpeech } from './voice';
import { rowFromSpeech } from './quickEntry';

describe('colour names', () => {
  it('knows shop colour names', () => {
    expect(colourHex('Rama Green')).toBe('#1d8f8a');
    expect(colourHex('ramar green colour')).toBe('#1d8f8a');
    expect(colourHex('Mehandi')).toBe(colourHex('mehendi green'));
    expect(colourHex('Onion Pink')).toBe('#e8a2a8');
    expect(colourHex('Kanchi Green')).toBe('#2e9e4f');
    expect(colourHex('xyzzy')).toBeNull();
  });
  it('makes light and dark shades', () => {
    expect(colourHex('light rama')).not.toBe(colourHex('rama'));
    expect(colourHex('dark peacock blue')).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('finds a colour inside text and speech', () => {
    expect(findColour('rama green silk saree')).toBe('Rama Green');
    expect(parseSpeech('ராமா கிரீன் பட்டு சேலை இரண்டு').colour).toBe('rama green');
    expect(rowFromSpeech('silk saree onion pink 3 pieces MRP 2500')).toMatchObject({ name: 'Silk Saree', colour: 'Onion Pink', qty: '3' });
    expect(titleCase(' bottle  green ')).toBe('Bottle Green');
  });
});
