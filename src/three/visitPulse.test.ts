import { describe, expect, it } from 'vitest';
import { PULSE_LOW, visitPulse } from './visitPulse';
import { envelope, FLICKER_S } from './agentFlash';

/** Peaks per second of `f` over `secs`, sampled at 240 Hz (a peak: higher than both neighbours by a visible step). */
function peaksPerSecond(f: (t: number) => number, secs: number): number {
  const dt = 1 / 240;
  let peaks = 0;
  let prev = f(0);
  let cur = f(dt);
  for (let t = 2 * dt; t < secs; t += dt) {
    const next = f(t);
    if (cur > prev && cur >= next) peaks++;
    prev = cur;
    cur = next;
  }
  return peaks / secs;
}

describe('visit pulse (#176)', () => {
  it('stays under 3 Hz for every entity (WCAG 2.3.1)', () => {
    for (const seed of [0, 0.13, 0.5, 0.77, 0.999]) expect(peaksPerSecond((t) => visitPulse(t, seed), 20)).toBeLessThan(3);
  });
  it('never goes dark: each cycle is a swell, not an on/off flash', () => {
    for (let t = 0; t < 10; t += 0.01) {
      const v = visitPulse(t, 0.42);
      expect(v).toBeGreaterThanOrEqual(PULSE_LOW - 1e-9);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
  it('holds full colour under reduced motion', () => {
    for (const t of [0, 0.3, 1.7, 9]) expect(visitPulse(t, 0.3, true)).toBe(1);
  });
  it('gives neighbours their own rhythm', () => {
    expect(visitPulse(1, 0.1)).not.toBeCloseTo(visitPulse(1, 0.6), 2);
  });
});

describe('agent fetch flash rate (#176, measured, unchanged)', () => {
  it('rises at most three times in any second of its flicker', () => {
    const dt = 0.01;
    const rises: number[] = [];
    for (let s = dt; s < FLICKER_S + 1; s += dt) if (envelope(s) - envelope(s - dt) > 0.2) rises.push(s);
    for (const a of rises) expect(rises.filter((b) => b >= a && b < a + 1).length).toBeLessThanOrEqual(3);
  });
});
