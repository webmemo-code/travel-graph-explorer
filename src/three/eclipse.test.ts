import { describe, expect, it } from 'vitest';
import { ECLIPSE_BUFFER, eclipsing } from './eclipse';

const disc = (key: string, x: number, r = 40, y = 0) => ({ key, x, y, r });

describe('eclipsing marks (#161)', () => {
  it('hides a logo drawn almost on top of the selected one', () => {
    // 25hours Hotels and GetYourGuide were about 5 px apart.
    expect([...eclipsing(disc('25h', 800), [disc('gyg', 805)])]).toEqual(['gyg']);
  });

  it('judges what the camera shows: a nearer, bigger mark covers even when its anchor is far away', () => {
    // Aman and Mövenpick on a phone: 56 px apart, 89 px of radii (Codex on #179).
    expect(eclipsing(disc('aman', 200, 45), [disc('movenpick', 256, 44)]).has('movenpick')).toBe(true);
  });

  it('keeps marks with room around them, and never the selection itself', () => {
    const sel = disc('aman', 0);
    expect(eclipsing(sel, [sel, disc('far', 200), disc('small', 40 + 8 + ECLIPSE_BUFFER + 1, 8)]).size).toBe(0);
  });

  it('brings a hidden mark back only once it is clearly clear, so it does not blink at the edge', () => {
    const sel = disc('a', 0);
    const edge = disc('b', 80 + ECLIPSE_BUFFER + 3);
    expect(eclipsing(sel, [edge]).has('b')).toBe(false);
    expect(eclipsing(sel, [edge], new Set(['b'])).has('b')).toBe(true);
    expect(eclipsing(sel, [disc('b', 80 + 2 * ECLIPSE_BUFFER + 1)], new Set(['b'])).has('b')).toBe(false);
  });
});
