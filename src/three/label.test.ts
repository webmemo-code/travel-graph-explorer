import { describe, expect, it } from 'vitest';
import { nudgeDown } from './label';

describe('nudgeDown (#88)', () => {
  it('keeps a free box where it is', () => {
    expect(nudgeDown([0, 0, 10, 5], [[20, 0, 30, 5]])).toEqual([0, 0, 10, 5]);
  });

  it('steps a clashing box below everything it hits', () => {
    expect(nudgeDown([0, 0, 10, 5], [[5, 2, 15, 8], [0, 9, 10, 14]])).toEqual([0, 15, 10, 20]);
  });

  it('drops a box pushed past the bottom of the viewport', () => {
    // Codex on #95: the nudged box landed at y 101-117 on a 100 px canvas and still took a budget slot.
    expect(nudgeDown([0, 80, 10, 96], [[0, 80, 10, 100]], 200, 100)).toBeNull();
  });

  it('drops a side-anchored box past a horizontal edge', () => {
    expect(nudgeDown([190, 10, 230, 26], [], 200, 100)).toBeNull();
    expect(nudgeDown([150, 10, 190, 26], [], 200, 100)).toEqual([150, 10, 190, 26]);
  });

  it('gives up after a dozen steps', () => {
    const stack = Array.from({ length: 20 }, (_, i) => [0, i * 6, 10, i * 6 + 5] as [number, number, number, number]);
    expect(nudgeDown([0, 0, 10, 5], stack)).toBeNull();
  });
});

describe('label obstacles (#88)', () => {
  it('treats a portrait box as taken, so a nudged label steps below it', () => {
    expect(nudgeDown([10, 10, 60, 26], [[0, 0, 100, 100]], 400, 300)).toEqual([10, 101, 60, 117]);
  });
});
