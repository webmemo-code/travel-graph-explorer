import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { updateLineDistances } from './lineDistances';

const geo = (pts: number[]) => new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
const reference = (pts: number[], segments: boolean) => {
  const line = segments ? new THREE.LineSegments(geo(pts)) : new THREE.Line(geo(pts));
  line.computeLineDistances();
  return [...(line.geometry.getAttribute('lineDistance').array as Float32Array)];
};
const distances = (g: THREE.BufferGeometry) => [...(g.getAttribute('lineDistance').array as Float32Array)];

describe('updateLineDistances (#163)', () => {
  const strip = [0, 0, 0, 3, 4, 0, 3, 4, 12];
  const pairs = [0, 0, 0, 3, 4, 0, 10, 0, 0, 10, 0, 2, -1, -1, -1, 1, 1, 1];

  it('matches Three for a strip and for disconnected segments', () => {
    for (const [pts, seg] of [[strip, false], [pairs, true], [pairs.slice(0, 6), true]] as const) {
      const g = geo([...pts]);
      updateLineDistances(g, seg);
      const want = reference([...pts], seg);
      distances(g).forEach((d, i) => expect(d).toBeCloseTo(want[i], 5));
    }
  });

  it('matches Three exactly on long lines with fractional lengths', () => {
    // 120 segments: summing in Float32 drifted up to ~0.008 units from Three here.
    const pts: number[] = [];
    for (let i = 0; i < 240; i++) pts.push(Math.sin(i * 1.7) * 13.37, Math.cos(i * 0.9) * 7.1, i * 0.311);
    for (const seg of [true, false]) {
      const g = geo([...pts]);
      updateLineDistances(g, seg);
      expect(distances(g)).toEqual(reference([...pts], seg));
    }
  });

  it('keeps one attribute and array while the ends move, and flags each update', () => {
    const g = geo([...pairs]);
    updateLineDistances(g, true);
    const attr = g.getAttribute('lineDistance') as THREE.BufferAttribute;
    const arr = attr.array;
    const version = attr.version;
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    for (let f = 1; f <= 60; f++) {
      pos.setXYZ(0, f, 0, 0);
      updateLineDistances(g, true);
    }
    expect(g.getAttribute('lineDistance')).toBe(attr);
    expect(attr.array).toBe(arr);
    expect(attr.version).toBe(version + 60);
    const want = reference([...(pos.array as Float32Array)], true);
    distances(g).forEach((d, i) => expect(d).toBeCloseTo(want[i], 5));
  });

  it('makes a new attribute only when the vertex count changes', () => {
    const g = geo(pairs.slice(0, 6));
    updateLineDistances(g, true);
    const first = g.getAttribute('lineDistance');
    g.setAttribute('position', new THREE.Float32BufferAttribute(pairs, 3));
    updateLineDistances(g, true);
    expect(g.getAttribute('lineDistance')).not.toBe(first);
    expect(g.getAttribute('lineDistance').count).toBe(6);
  });

  it('leaves an empty line alone', () => {
    const none = new THREE.BufferGeometry();
    updateLineDistances(none, true);
    expect(none.getAttribute('lineDistance')).toBeUndefined();
    const empty = geo([]);
    updateLineDistances(empty, true);
    expect(empty.getAttribute('lineDistance')).toBeUndefined();
  });
});
