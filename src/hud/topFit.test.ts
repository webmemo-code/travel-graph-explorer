import { describe, expect, it } from 'vitest';
import { FIT_STEPS, nextFit } from './topFit';

describe('nextFit', () => {
  it('takes one more step while the row overflows', () => {
    expect(nextFit(0, true)).toBe(1);
    expect(nextFit(2, true)).toBe(3);
  });
  it('stays put once the row fits', () => {
    expect(nextFit(0, false)).toBe(0);
    expect(nextFit(2, false)).toBe(2);
  });
  it('stops at the last step', () => {
    expect(nextFit(FIT_STEPS, true)).toBe(FIT_STEPS);
  });
});
