import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createBloomComposer } from './bloomComposer';

// The composer only allocates render targets until it renders: a renderer that reports a size is enough.
const g = globalThis as { window?: unknown; navigator?: unknown };
const real = { window: g.window, navigator: g.navigator };
beforeAll(() => {
  g.window = { innerWidth: 1400, innerHeight: 900 };
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'test' }, configurable: true });
});
afterAll(() => {
  g.window = real.window;
  Object.defineProperty(globalThis, 'navigator', { value: real.navigator, configurable: true });
});
const renderer = {
  getPixelRatio: () => 1,
  getSize: (v: THREE.Vector2) => v.set(1400, 900),
} as unknown as THREE.WebGLRenderer;

describe('bloomComposer: enabled bypasses the bloom pass (#163)', () => {
  it('turns the bloom pass off and on, leaving the scene and output passes', () => {
    const b = createBloomComposer(renderer, new THREE.Scene(), new THREE.PerspectiveCamera());
    expect(b.bloomPass.enabled).toBe(true);
    b.setConfig({ enabled: false });
    expect(b.bloomPass.enabled).toBe(false);
    expect(b.getConfig().enabled).toBe(false);
    expect(b.composer.passes.filter((p) => p.enabled)).toHaveLength(2);
    b.setConfig({ enabled: true });
    expect(b.bloomPass.enabled).toBe(true);
  });

  it('starts bypassed when created disabled', () => {
    const b = createBloomComposer(renderer, new THREE.Scene(), new THREE.PerspectiveCamera(), { enabled: false });
    expect(b.bloomPass.enabled).toBe(false);
  });
});
