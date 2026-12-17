import { describe, expect, it } from 'vitest';
import { visibleBounds } from './logoTrim';

/** A w×h image, transparent, with `paint(x, y)` returning the RGBA of the pixels it sets. */
function image(w: number, h: number, paint: (x: number, y: number) => number[] | null): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = paint(x, y);
      if (c) out.set(c, (y * w + x) * 4);
    }
  return out;
}

describe('visibleBounds (#182)', () => {
  it('crops a logo to its ink inside a wide transparent canvas', () => {
    const img = image(20, 10, (x, y) => (x >= 6 && x <= 11 && y >= 3 && y <= 5 ? [200, 0, 0, 255] : null));
    expect(visibleBounds(img, 20, 10)).toEqual({ x: 6, y: 3, w: 6, h: 3 });
  });

  it('keeps light artwork at the edge of a transparent logo (Codex on #184)', () => {
    // Two tones on transparency: a dark mark with a white swoosh reaching further left.
    const img = image(20, 10, (x, y) => (y === 5 && x >= 2 && x <= 5 ? [255, 255, 255, 255] : x >= 6 && x <= 11 && y >= 3 && y <= 5 ? [20, 20, 20, 255] : null));
    expect(visibleBounds(img, 20, 10)).toEqual({ x: 2, y: 3, w: 10, h: 3 });
  });

  it('crops an opaque logo on a white sheet by colour', () => {
    const img = image(10, 10, (x, y) => (x === 4 && y === 7 ? [0, 0, 0, 255] : [250, 250, 250, 255]));
    expect(visibleBounds(img, 10, 10)).toEqual({ x: 4, y: 7, w: 1, h: 1 });
  });

  it('does not crop by colour when the white does not run around every edge', () => {
    // A white panel that is part of the design: one dark edge column means it is not a sheet.
    const img = image(10, 10, (x) => (x === 0 ? [0, 0, 0, 255] : [250, 250, 250, 255]));
    expect(visibleBounds(img, 10, 10)).toEqual({ x: 0, y: 0, w: 10, h: 10 });
  });

  it('keeps the full frame for an image with nothing visible', () => {
    expect(visibleBounds(image(8, 4, () => null), 8, 4)).toEqual({ x: 0, y: 0, w: 8, h: 4 });
  });
});
