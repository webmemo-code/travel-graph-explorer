import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BAKE_H, BAKE_W, SKY_FOG_R, buildSkyFog, cloudDensity } from './skyFog';

describe('star fog (#88, V3)', () => {
  it('sits between the star shell and the photo sky, seen from inside', () => {
    const { mesh } = buildSkyFog();
    expect(SKY_FOG_R).toBeGreaterThan(580);
    expect(SKY_FOG_R).toBeLessThan(590);
    expect(mesh.material.side).toBe(THREE.BackSide);
    expect(mesh.material.depthWrite).toBe(false);
  });

  it('is fixed in world directions: it reads a baked map by vertex direction, not by view', () => {
    const { mesh } = buildSkyFog();
    expect(mesh.material.vertexShader).toContain('vDir = normalize(position)');
    expect(mesh.material.fragmentShader).toContain('texture2D(uMap');
    expect(mesh.material.fragmentShader).not.toContain('fbm');
    const map = mesh.material.uniforms.uMap.value as THREE.DataTexture;
    expect([map.image.width, map.image.height]).toEqual([BAKE_W, BAKE_H]);
  });

  it('bakes a patchy density: clear sky and clouds both occur', () => {
    const samples = Array.from({ length: 400 }, (_, i) => {
      const lat = (Math.floor(i / 20) / 19 - 0.5) * Math.PI;
      const lon = ((i % 20) / 20) * 2 * Math.PI;
      return cloudDensity(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
    });
    expect(Math.min(...samples)).toBe(0);
    expect(Math.max(...samples)).toBeGreaterThan(0.5);
  });

  it('takes the visitor light and releases its GPU resources (Codex on #100)', () => {
    const fog = buildSkyFog();
    fog.set(1);
    expect(fog.mesh.material.uniforms.uMix.value).toBe(1);
    let disposed = 0;
    fog.mesh.geometry.addEventListener('dispose', () => disposed++);
    fog.mesh.material.addEventListener('dispose', () => disposed++);
    (fog.mesh.material.uniforms.uMap.value as THREE.Texture).addEventListener('dispose', () => disposed++);
    fog.dispose();
    expect(disposed).toBe(3);
  });
});
