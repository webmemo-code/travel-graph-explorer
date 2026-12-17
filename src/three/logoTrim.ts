/** A rectangle in image pixels. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const opaque = (rgba: ArrayLike<number>, i: number) => rgba[i + 3] > 16;
const nearWhite = (rgba: ArrayLike<number>, i: number) => rgba[i] > 235 && rgba[i + 1] > 235 && rgba[i + 2] > 235;

/** Whether every edge pixel is opaque and near white: a logo pasted on a white sheet. */
function whiteSheet(rgba: ArrayLike<number>, width: number, height: number): boolean {
  for (let x = 0; x < width; x++)
    for (const y of [0, height - 1]) {
      const i = (y * width + x) * 4;
      if (!opaque(rgba, i) || !nearWhite(rgba, i)) return false;
    }
  for (let y = 0; y < height; y++)
    for (const x of [0, width - 1]) {
      const i = (y * width + x) * 4;
      if (!opaque(rgba, i) || !nearWhite(rgba, i)) return false;
    }
  return true;
}

/**
 * The part of a logo that shows on its white disc (#182). Some Commons logos sit in a wide
 * empty canvas (25hours Hotels fills 29% of its image), and fitting the whole image shrank
 * them to a speck. A transparent logo is cropped by alpha alone, so light artwork at its edge
 * stays; only an opaque logo on a white sheet (every edge pixel near white) is cropped by
 * colour too (Codex on #184). `rgba` is ImageData order. Nothing visible keeps the full frame.
 */
export function visibleBounds(rgba: ArrayLike<number>, width: number, height: number): Box {
  const sheet = whiteSheet(rgba, width, height);
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (!opaque(rgba, i) || (sheet && nearWhite(rgba, i))) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  return x1 < 0 ? { x: 0, y: 0, w: width, h: height } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
