import { describe, expect, it } from 'vitest';
import { frameAt, orderPhotos } from './spinFrames';

describe('360 spin', () => {
  it('drag moves through frames and wraps around', () => {
    expect(frameAt(0, -100, 400, 24)).toBe(6);
    expect(frameAt(0, 100, 400, 24)).toBe(18);
    expect(frameAt(20, -400, 400, 24)).toBe(20);
    expect(frameAt(23, -20, 400, 24)).toBe(0);
  });
  it('orders photos by name with numbers', () => {
    const f = (n: string) => new File([''], n);
    expect(orderPhotos([f('IMG_10.jpg'), f('IMG_2.jpg'), f('IMG_1.jpg')]).map((x) => x.name)).toEqual(['IMG_1.jpg', 'IMG_2.jpg', 'IMG_10.jpg']);
  });
});
