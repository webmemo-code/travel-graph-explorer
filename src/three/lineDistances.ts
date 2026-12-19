import * as THREE from 'three';

const a = new THREE.Vector3();
const b = new THREE.Vector3();

/**
 * Fill a dashed line's `lineDistance` attribute in place, as Three's `computeLineDistances()` does.
 * That method sets a new attribute on each call, and a new GPU buffer with it: once a frame for a
 * moving beam (#163). This one makes the attribute when the geometry first needs it or its vertex
 * count changes, then rewrites the same array and flags it for upload. `segments` follows
 * LineSegments (pairs, distances summed across gaps) rather than Line (one strip).
 */
export function updateLineDistances(geometry: THREE.BufferGeometry, segments: boolean): void {
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!pos || pos.count === 0) return;
  let attr = geometry.getAttribute('lineDistance') as THREE.BufferAttribute | undefined;
  if (!attr || attr.count !== pos.count) {
    attr = new THREE.Float32BufferAttribute(new Float32Array(pos.count), 1);
    geometry.setAttribute('lineDistance', attr);
  }
  const d = attr.array as Float32Array;
  // Sum in a JS number, as Three does, and round to Float32 only on writing: adding to the
  // stored Float32 values drifts the dash phase on long beams.
  let total = 0;
  if (segments) {
    for (let i = 0; i + 1 < pos.count; i += 2) {
      a.fromBufferAttribute(pos, i);
      b.fromBufferAttribute(pos, i + 1);
      d[i] = total;
      total += a.distanceTo(b);
      d[i + 1] = total;
    }
  } else {
    d[0] = 0;
    for (let i = 1; i < pos.count; i++) {
      a.fromBufferAttribute(pos, i - 1);
      b.fromBufferAttribute(pos, i);
      total += a.distanceTo(b);
      d[i] = total;
    }
  }
  attr.needsUpdate = true;
}
