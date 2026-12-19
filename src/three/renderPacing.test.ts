import { describe, expect, it } from 'vitest';
import { IDLE_AFTER_MS, PIXEL_BUDGET, SceneClock, easeFor, frameDue, pixelRatioFor } from './renderPacing';

describe('pixelRatioFor (#163)', () => {
  it('keeps the device ratio while within budget, at most 2', () => {
    expect(pixelRatioFor(1400, 900, 1)).toBe(1);
    expect(pixelRatioFor(390, 844, 3)).toBe(2);
    expect(pixelRatioFor(1512, 982, 2) ** 2 * 1512 * 982).toBeLessThanOrEqual(PIXEL_BUDGET + 1);
  });

  it('caps a large hi-dpi monitor at the budget', () => {
    const r = pixelRatioFor(2560, 1440, 2);
    expect(r).toBeLessThan(2);
    expect(r * r * 2560 * 1440).toBeCloseTo(PIXEL_BUDGET, -3);
  });

  it('never drops below 1, and passes a zero-size canvas through', () => {
    expect(pixelRatioFor(3840, 2160, 1)).toBe(1);
    expect(pixelRatioFor(7680, 4320, 2)).toBe(1);
    expect(pixelRatioFor(0, 0, 2)).toBe(2);
  });
});

describe('frameDue (#163)', () => {
  const idle = 100_000;
  it('draws every frame while busy or after recent input', () => {
    expect(frameDue(idle, idle - 1, 0, true)).toBe(true);
    expect(frameDue(idle, idle - 1, idle - IDLE_AFTER_MS + 10, false)).toBe(true);
  });

  it('draws every second 60 Hz frame when unattended, with jitter', () => {
    let drawnAt = idle;
    let drawn = 0;
    for (let f = 1; f <= 600; f++) {
      const now = idle + f * 16.667 + (f % 3 === 0 ? 1.5 : -1.5);
      if (frameDue(now, drawnAt, 0, false)) {
        drawnAt = now;
        drawn++;
      }
    }
    expect(drawn).toBe(300);
  });

  it('draws every fourth 120 Hz frame when unattended', () => {
    let drawnAt = idle;
    let drawn = 0;
    for (let f = 1; f <= 1200; f++) {
      const now = idle + f * 8.333;
      if (frameDue(now, drawnAt, 0, false)) {
        drawnAt = now;
        drawn++;
      }
    }
    expect(drawn).toBe(300);
  });
});

describe('SceneClock (#163)', () => {
  it('does not count time paused, and reports the gap once', () => {
    let now = 1000;
    const c = new SceneClock(() => now);
    now = 3000;
    expect(c.elapsed()).toBe(2);
    c.pause();
    now = 63_000;
    expect(c.elapsed()).toBe(2);
    c.pause(); // a second hide changes nothing
    expect(c.resume()).toBe(60_000);
    expect(c.resume()).toBe(0);
    now = 64_000;
    expect(c.elapsed()).toBe(3);
  });
});

describe('easeFor (#163)', () => {
  it('closes the same gap per second at 30 fps as at 60', () => {
    let a = 0;
    let b = 0;
    for (let i = 0; i < 60; i++) a += (1 - a) * easeFor(0.04, 1 / 60);
    for (let i = 0; i < 30; i++) b += (1 - b) * easeFor(0.04, 1 / 30);
    expect(b).toBeCloseTo(a, 10);
    expect(easeFor(0.04, 1 / 60)).toBeCloseTo(0.04, 10);
    expect(easeFor(0.04, 0)).toBe(0);
  });
});
