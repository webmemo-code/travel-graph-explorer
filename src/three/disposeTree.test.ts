import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { clearAndDispose } from './disposeTree';

/** Counts live geometries and materials as the renderer would: made minus disposed. */
function tracker() {
  let live = 0;
  const track = <T extends THREE.EventDispatcher<{ dispose: object }>>(x: T) => {
    live++;
    x.addEventListener('dispose', () => live--);
    return x;
  };
  return { track, live: () => live };
}

describe('clearAndDispose (#163)', () => {
  it('frees geometry and materials of nested children, material arrays included, and empties the group', () => {
    const t = tracker();
    const group = new THREE.Group();
    const inner = new THREE.Group();
    inner.add(new THREE.Mesh(t.track(new THREE.BoxGeometry()), [t.track(new THREE.MeshBasicMaterial()), t.track(new THREE.MeshBasicMaterial())]));
    group.add(new THREE.LineSegments(t.track(new THREE.BufferGeometry()), t.track(new THREE.LineBasicMaterial())), inner);
    expect(t.live()).toBe(5);
    clearAndDispose(group);
    expect(t.live()).toBe(0);
    expect(group.children).toHaveLength(0);
  });

  it('leaves one outline registered after 100 selection changes, not 100', () => {
    const t = tracker();
    const focus = new THREE.Group();
    for (let i = 0; i < 100; i++) {
      clearAndDispose(focus);
      const g = t.track(new THREE.BufferGeometry());
      g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 1], 3));
      focus.add(new THREE.LineSegments(g, t.track(new THREE.LineBasicMaterial())));
    }
    expect(t.live()).toBe(2); // the current outline's geometry and material
  });

  it('does nothing to an empty group', () => {
    const group = new THREE.Group();
    expect(() => clearAndDispose(group)).not.toThrow();
  });
});
