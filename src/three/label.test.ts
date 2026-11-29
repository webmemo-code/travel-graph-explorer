import { describe, expect, it } from 'vitest';
import { nudgeDown } from './label';

describe('nudgeDown (#88)', () => {
  it('keeps a free box where it is', () => {
    expect(nudgeDown([0, 0, 10, 5], [[20, 0, 30, 5]])).toEqual([0, 0, 10, 5]);
  });

  it('steps a clashing box below everything it hits', () => {
    expect(nudgeDown([0, 0, 10, 5], [[5, 2, 15, 8], [0, 9, 10, 14]])).toEqual([0, 15, 10, 20]);
  });

  it('gives up after a dozen steps', () => {
    const stack = Array.from({ length: 20 }, (_, i) => [0, i * 6, 10, i * 6 + 5] as [number, number, number, number]);
    expect(nudgeDown([0, 0, 10, 5], stack)).toBeNull();
  });
});
