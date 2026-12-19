import { describe, expect, it } from 'vitest';
import { parseSpeech } from './voice';

describe('spoken words', () => {
  it('English', () => {
    expect(parseSpeech('Leggings XL black two')).toEqual({ text: 'leggings black', size: 'XL', colour: 'black', qty: 2 });
    expect(parseSpeech('cotton kurti double XL')).toMatchObject({ size: 'XXL', qty: 1 });
    expect(parseSpeech('silk saree red 3 pieces')).toMatchObject({ text: 'silk saree red', colour: 'red', qty: 3, size: null });
  });
  it('Tamil', () => {
    expect(parseSpeech('கருப்பு லெக்கின்ஸ் எக்ஸ் எல் இரண்டு')).toEqual({ text: 'black leggings', size: 'XL', colour: 'black', qty: 2 });
    expect(parseSpeech('பட்டு சேலை சிவப்பு')).toMatchObject({ text: 'silk saree red', colour: 'red' });
    expect(parseSpeech('நைட்டி எல் மூணு')).toMatchObject({ text: 'nighty', size: 'L', qty: 3 });
  });
});
