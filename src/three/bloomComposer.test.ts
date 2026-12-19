import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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

describe('bloomComposer: dispose frees what it made (#163)', () => {
  it('disposes every pass and the composer, each mount and unmount', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    for (let i = 0; i < 3; i++) {
      const b = createBloomComposer(renderer, scene, camera);
      const spies = [b.composer, ...b.composer.passes].map((x) => vi.spyOn(x, 'dispose'));
      b.dispose();
      spies.forEach((s) => expect(s).toHaveBeenCalledTimes(1));
    }
  });

  it('frees every bloom render target and material exactly once, the high-pass filter included', () => {
    const b = createBloomComposer(renderer, new THREE.Scene(), new THREE.PerspectiveCamera());
    const p = b.bloomPass;
    const owned: THREE.EventDispatcher<{ dispose: object }>[] = [
      ...p.renderTargetsHorizontal, ...p.renderTargetsVertical, p.renderTargetBright,
      ...p.separableBlurMaterials, p.compositeMaterial, p.blendMaterial, p.materialHighPassFilter,
    ];
    const counts = owned.map(() => 0);
    owned.forEach((x, i) => x.addEventListener('dispose', () => counts[i]++));
    b.dispose();
    expect(counts).toEqual(owned.map(() => 1));
  });

  it('leaves the scene and camera it was given', () => {
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    scene.add(mesh);
    let freed = 0;
    mesh.geometry.addEventListener('dispose', () => freed++);
    mesh.material.addEventListener('dispose', () => freed++);
    createBloomComposer(renderer, scene, new THREE.PerspectiveCamera()).dispose();
    expect(freed).toBe(0);
    expect(scene.children).toContain(mesh);
  });
});
