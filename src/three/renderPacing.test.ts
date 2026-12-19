import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { IDLE_AFTER_MS, PIXEL_BUDGET, SceneClock, easeFor, frameDue, hiddenShift, pixelRatioFor } from './renderPacing';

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

describe('hiddenShift (Codex on #197)', () => {
  const progress = (t0: number, now: number, ms: number) => Math.min(1, (now - t0) / ms);
  const from = 10_000;
  const to = from + 60_000;

  it('moves a flight under way at the hide by the whole gap, so it carries on where it was', () => {
    const t0 = from - 1000;
    const shifted = t0 + hiddenShift(t0, from, to);
    expect(progress(shifted, to, 2400)).toBeCloseTo(1000 / 2400, 10);
  });

  it('starts a flight created while hidden at zero on return, and ends it after its normal length', () => {
    const t0 = from + 30_000; // the live feed started it half-way through the hide
    const shifted = t0 + hiddenShift(t0, from, to);
    expect(progress(shifted, to, 2400)).toBe(0);
    expect(progress(shifted, to + 1200, 2400)).toBeCloseTo(0.5, 10);
    expect(progress(shifted, to + 2400, 2400)).toBe(1);
  });

  it('leaves a flight started after the return alone', () => {
    expect(hiddenShift(to + 5, from, to)).toBe(0);
  });
});

describe('globe spin with paced frames (Codex on #197)', () => {
  // OrbitControls only listens on its element; a stub that takes listeners is enough.
  const element = { style: {}, addEventListener() {}, removeEventListener() {}, getRootNode() { return this; }, ownerDocument: { addEventListener() {}, removeEventListener() {} } } as unknown as HTMLElement;
  const spin = (rates: [fps: number, seconds: number][]) => {
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 0, 100);
    const controls = new OrbitControls(camera, element);
    controls.enableDamping = true;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.3;
    for (let i = 0; i < 60; i++) controls.update(1 / 60); // warm-up
    const start = Math.atan2(camera.position.x, camera.position.z);
    let turned = 0;
    let last = start;
    for (const [fps, seconds] of rates)
      for (let f = 0; f < fps * seconds; f++) {
        controls.update(1 / fps);
        const a = Math.atan2(camera.position.x, camera.position.z);
        turned += Math.atan2(Math.sin(a - last), Math.cos(a - last));
        last = a;
      }
    return Math.abs((turned * 180) / Math.PI);
  };

  it('turns as far in ten seconds at 30, 60 and 120 fps, and across the drop into idle', () => {
    const at60 = spin([[60, 10]]);
    expect(at60).toBeGreaterThan(10);
    // Within 5%: damping holds back a little rotation once when the rate changes, a lag, not a drift.
    // Turning per call instead of per second was off by half (9 degrees against 18 at 30 fps).
    const near = (deg: number) => expect(Math.abs(deg - at60) / at60).toBeLessThan(0.05);
    near(spin([[30, 10]]));
    near(spin([[120, 10]]));
    near(spin([[60, 5], [30, 5]]));
  });
});
