import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildWheelFx } from './wheelV2';
import type { WheelSector } from '../data/topicWheel';

const sectors: WheelSector[] = [
  { name: 'Hotels', from: 0, to: 1, mid: 0.5, keys: ['topics/hotels'] },
  { name: 'Golf', from: 1, to: 2, mid: 1.5, keys: ['topics/golf'] },
];

/** The per-sector amber uniform of each fog sector, in sector order. */
const touchUniforms = (group: THREE.Group) =>
  group.children
    .filter((c): c is THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> => c instanceof THREE.Mesh && 'uTouch' in (c.material as THREE.ShaderMaterial).uniforms)
    .map((m) => m.material.uniforms.uTouch);

describe('wheel sector touch (#110)', () => {
  it('flushes only the touched sector, clamped, and cools back', () => {
    const fx = buildWheelFx(sectors, [{ share: 0.5, places: [] }, { share: 0.5, places: [] }], 4, 36, { value: 1 });
    const u = touchUniforms(fx.group);
    expect(u).toHaveLength(2);
    fx.touch([0, 1.4]);
    expect(u.map((x) => x.value)).toEqual([0, 1]);
    fx.touch([]);
    expect(u.map((x) => x.value)).toEqual([0, 0]);
  });
});
