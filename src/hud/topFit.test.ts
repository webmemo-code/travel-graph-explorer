import { describe, expect, it } from 'vitest';
import { DESKTOP_FIT_STEPS, FIT_STEPS, nextFit } from './topFit';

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

describe('nextFit on desktop (#192)', () => {
  it('goes up to the desktop steps when given its maximum', () => {
    expect(nextFit(FIT_STEPS, true, DESKTOP_FIT_STEPS)).toBe(FIT_STEPS + 1);
    expect(nextFit(DESKTOP_FIT_STEPS, true, DESKTOP_FIT_STEPS)).toBe(DESKTOP_FIT_STEPS);
  });
});
