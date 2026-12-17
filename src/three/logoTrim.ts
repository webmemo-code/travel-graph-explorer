/** A rectangle in image pixels. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The part of a logo that shows on its white disc (#182): pixels that are neither
 * transparent nor near white. Some Commons logos sit in a wide empty canvas (25hours
 * Hotels fills 29% of its image), and fitting the whole image shrank them to a speck.
 * `rgba` is ImageData order. An image with nothing visible keeps its full frame.
 */
export function visibleBounds(rgba: ArrayLike<number>, width: number, height: number): Box {
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const white = rgba[i] > 235 && rgba[i + 1] > 235 && rgba[i + 2] > 235;
      if (rgba[i + 3] <= 16 || white) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  return x1 < 0 ? { x: 0, y: 0, w: width, h: height } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
