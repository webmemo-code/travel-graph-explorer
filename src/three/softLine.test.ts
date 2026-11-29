import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { NEAR_FADE, placeBeam, softBeam } from './softLine';

describe('placeBeam (#88)', () => {
  it('stretches the unit beam from a to b', () => {
    const m = softBeam('#2F7DE1');
    const a = new THREE.Vector3(10, 5, -3);
    const b = new THREE.Vector3(-4, 20, 8);
    placeBeam(m, a, b, 0.3);
    m.updateMatrixWorld();
    expect(new THREE.Vector3(0, 0, 0).applyMatrix4(m.matrixWorld).distanceTo(a)).toBeLessThan(1e-6);
    expect(new THREE.Vector3(0, 1, 0).applyMatrix4(m.matrixWorld).distanceTo(b)).toBeLessThan(1e-6);
    expect(new THREE.Vector3(1, 0, 0).applyMatrix4(m.matrixWorld).distanceTo(a)).toBeCloseTo(0.3, 6);
  });

  it('survives a zero-length beam', () => {
    const m = softBeam('#2F7DE1');
    const a = new THREE.Vector3(1, 2, 3);
    placeBeam(m, a, a.clone(), 0.3);
    expect(Number.isFinite(m.scale.y)).toBe(true);
    expect(m.position.equals(a)).toBe(true);
  });
});

describe('soft halo edges (#88)', () => {
  it('fades from the middle out, and away when the camera is close', () => {
    const m = softBeam('#12D6A8').material;
    expect(m.fragmentShader).toContain('smoothstep(0.15, 1.0');
    expect(m.fragmentShader).toContain('smoothstep(NEAR_FROM, NEAR_TO, dist)');
    expect(Number(m.defines.NEAR_FROM)).toBeLessThan(Number(m.defines.NEAR_TO));
  });

  it('fades the middle of a long beam when the camera is next to it', () => {
    // The GPU interpolates varyings linearly between the beam's two end rings, so
    // the shader must interpolate the view position and take its length per pixel.
    const beam = softBeam('#12D6A8');
    placeBeam(beam, new THREE.Vector3(-40, 0, 0), new THREE.Vector3(40, 0, 0), 0.3);
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 0, 3.5);
    camera.lookAt(0, 0, 0);
    beam.updateMatrixWorld();
    camera.updateMatrixWorld();
    const mv = new THREE.Matrix4().multiplyMatrices(camera.matrixWorldInverse, beam.matrixWorld);
    const a = new THREE.Vector3(0, 0, 1).applyMatrix4(mv); // near side, bottom ring
    const b = new THREE.Vector3(0, 1, 1).applyMatrix4(mv); // near side, top ring
    const mid = a.clone().lerp(b, 0.5).length();
    const lerpedLength = (a.length() + b.length()) / 2;
    expect(mid).toBeLessThan(NEAR_FADE[0]); // fully faded, as it should be
    expect(lerpedLength).toBeGreaterThan(NEAR_FADE[1]); // what the old shader saw
    expect(beam.material.vertexShader).toContain('vPos = mv.xyz');
    expect(beam.material.fragmentShader).toContain('length(vPos)');
  });
});
