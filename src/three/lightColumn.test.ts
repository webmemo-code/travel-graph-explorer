import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { columnFade, columnGeometry, pickCapped, withLightColumn } from './lightColumn';

describe('light columns (#88)', () => {
  it('is full at the foot and gone at the top', () => {
    expect(columnFade(0)).toBe(1);
    expect(columnFade(0.05)).toBe(1);
    expect(columnFade(0.5)).toBeGreaterThan(0.4);
    expect(columnFade(1)).toBe(0);
  });

  it('builds an open, tapered column standing on y 0', () => {
    const g = columnGeometry(0.3, 0.1, 4);
    g.computeBoundingBox();
    expect(g.boundingBox!.min.y).toBeCloseTo(0, 6);
    expect(g.boundingBox!.max.y).toBeCloseTo(4, 6);
    expect(g.parameters.openEnded).toBe(true);
    expect(g.parameters.radiusTop).toBeLessThan(g.parameters.radiusBottom);
  });

  it('keys the program by mode and chains an earlier hook', () => {
    const m = new THREE.MeshBasicMaterial();
    let earlier = false;
    m.onBeforeCompile = () => { earlier = true; };
    withLightColumn(m, { along: 'uv', grain: 4 });
    expect(m.customProgramCacheKey()).toContain('lightColumn:uv');
    const shader = { uniforms: {}, vertexShader: '#include <common>\n#include <fog_vertex>', fragmentShader: '#include <common>\n#include <tonemapping_fragment>' };
    m.onBeforeCompile(shader as never, null as never);
    expect(earlier).toBe(true);
    expect(shader.fragmentShader).toContain('colFade');
    expect(shader.vertexShader).toContain('vColH = uv.y');
  });

  it('picks an open column from straight above, through its opening', () => {
    const open = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.5, 1, 24, 1, true));
    open.scale.set(1, 0.2, 1); // a column with no fetches is short
    open.updateMatrixWorld();
    const down = new THREE.Raycaster(new THREE.Vector3(0, 10, 0), new THREE.Vector3(0, -1, 0));
    expect(down.intersectObject(open)).toHaveLength(0); // the bug: the ray falls through the opening
    pickCapped(open, new THREE.CylinderGeometry(0.32, 0.5, 1, 24));
    const hits = down.intersectObject(open);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].object).toBe(open);
    expect(hits[0].point.y).toBeCloseTo(0.1, 5);
  });
});
