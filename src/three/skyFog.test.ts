import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SKY_FOG_R, buildSkyFog } from './skyFog';

describe('star fog (#88, V3)', () => {
  it('sits between the star shell and the photo sky, seen from inside', () => {
    const { mesh } = buildSkyFog();
    expect(SKY_FOG_R).toBeGreaterThan(580);
    expect(SKY_FOG_R).toBeLessThan(590);
    expect(mesh.material.side).toBe(THREE.BackSide);
    expect(mesh.material.depthWrite).toBe(false);
  });

  it('is fixed in world directions: its shader reads the vertex direction, not the view', () => {
    const { mesh } = buildSkyFog();
    expect(mesh.material.vertexShader).toContain('vDir = normalize(position)');
    expect(mesh.rotation.equals(new THREE.Euler())).toBe(true);
  });

  it('takes the visitor light and holds still at time 0 (reduced motion)', () => {
    const fog = buildSkyFog();
    fog.set(1, 0);
    expect(fog.mesh.material.uniforms.uMix.value).toBe(1);
    expect(fog.mesh.material.uniforms.uTime.value).toBe(0);
  });
});
