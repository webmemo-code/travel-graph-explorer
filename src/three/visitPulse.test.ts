import { describe, expect, it } from 'vitest';
import { PULSE_LOW, visitPulse } from './visitPulse';
import { envelope, FLICKER_S, FADE_S, FlashQueue, REDUCED_SECTOR_PEAK, SECTOR_LIFE_S, flashOnArrival, sectorTouchAt } from './agentFlash';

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

/** Distinct rises of `f` sampled every 10 ms: each run of increase worth more than `min`. */
function rises(f: (t: number) => number, until: number, min = 0.1): number[] {
  const out: number[] = [];
  let runStart: number | null = null;
  let runFrom = 0;
  let prev = f(0);
  for (let t = 0.01; t < until; t += 0.01) {
    const v = f(t);
    if (v > prev + 1e-6) {
      if (runStart === null) [runStart, runFrom] = [t, prev];
    } else if (runStart !== null) {
      if (prev - runFrom > min) out.push(runStart);
      runStart = null;
    }
    prev = v;
  }
  if (runStart !== null && prev - runFrom > min) out.push(runStart);
  return out;
}
const maxPerSecond = (at: number[]) => Math.max(0, ...at.map((a) => at.filter((b) => b >= a && b < a + 1).length));

describe('wheel sector cue (#193)', () => {
  const sector = (starts: number[], reduced = false) => (t: number) => Math.max(0, ...starts.map((s0) => sectorTouchAt(t - s0, reduced)));

  it('rises once for two topics of one family 640 ms apart (Codex on #191: four rises before)', () => {
    expect(rises(sector([0, 0.64]), 5)).toHaveLength(1);
  });
  it('stays under three rises a second for any stagger of cues, the queue at its busiest', () => {
    for (const gap of [0.4, 0.5, 0.64, 0.9, 1.3, 2, 2.9])
      expect(maxPerSecond(rises(sector([0, 1, 2, 3, 4, 5].map((i) => i * gap)), 20))).toBeLessThan(3);
  });
  it('swells, holds while the topic flickers, then fades to nothing', () => {
    expect(sectorTouchAt(0)).toBe(0);
    expect(sectorTouchAt(0.5)).toBe(1);
    expect(sectorTouchAt(FLICKER_S - 0.01)).toBe(1);
    expect(sectorTouchAt(FLICKER_S + FADE_S + 0.1)).toBeCloseTo(0, 6);
  });
  it('keeps the reduced-motion fade-in, under three rises a second too', () => {
    expect(sectorTouchAt(0, true)).toBe(0);
    expect(sectorTouchAt(0.2, true)).toBeLessThan(1);
    for (const gap of [0.4, 0.64, 1]) expect(maxPerSecond(rises(sector([0, 1, 2, 3].map((i) => i * gap), true), 10))).toBeLessThan(3);
  });
});

describe('wheel sector cue through a camera landing (Codex on #194)', () => {
  const topic = { id: 'r1', key: 'topics/hiking', kind: 'topic' as const, color: '#fff', site: 'travelmemo', age: 0 };
  const weight = (q: FlashQueue, t: number, reduced = false) => {
    const f = q.flashes.get('topics/hiking')!;
    return sectorTouchAt(t - (f.sectorStart ?? f.start!), reduced);
  };

  for (const reduced of [false, true]) {
    it(`carries on through a landing at 1.9 s, no drop and no new rise${reduced ? ' (reduced motion)' : ''}`, () => {
      const q = new FlashQueue();
      q.sync([topic]);
      q.update(0);
      const before = weight(q, 1.89, reduced);
      expect(flashOnArrival(q, 'topics/hiking', 'done', 1.9)).toBe(true);
      expect(q.flashes.get('topics/hiking')!.start).toBe(1.9); // the cylinder's cue restarts
      expect(Math.abs(weight(q, 1.9, reduced) - before)).toBeLessThan(0.02);
      for (let t = 1.91; t < 5; t += 0.01) expect(weight(q, t, reduced)).toBeLessThanOrEqual(weight(q, t - 0.01, reduced) + 1e-9);
    });
  }
  it('starts a fresh swell when the landing comes after the sector cue ended', () => {
    const q = new FlashQueue();
    q.sync([topic]);
    q.update(0);
    flashOnArrival(q, 'topics/hiking', 'done', SECTOR_LIFE_S + 1);
    expect(q.flashes.get('topics/hiking')!.sectorStart).toBe(SECTOR_LIFE_S + 1);
  });
  it('keeps the reduced-motion cue no brighter than before #193', () => {
    let peak = 0;
    for (let s = 0; s < 2; s += 0.005) peak = Math.max(peak, sectorTouchAt(s, true));
    expect(peak).toBeLessThanOrEqual(REDUCED_SECTOR_PEAK + 1e-9);
    expect(REDUCED_SECTOR_PEAK).toBeLessThanOrEqual(0.835); // the old curve peaked at 0.834
  });
});
