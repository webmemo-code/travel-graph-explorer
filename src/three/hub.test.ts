import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { WHEEL_R0 } from '../data/topicWheel';
import { HUB_R0, HUB_R1, buildHub, hubHeight, hubSlots } from './hub';

const served = { HTML: 412, 'JSON-LD': 30, 'Entity page': 120, EntityMap: 55, 'llms.txt': 0, OKF: 9, Other: 0 };

describe('projection hub (#88)', () => {
  it('rises on a log scale, so a small output still shows beside a large one', () => {
    expect(hubHeight(412, 412)).toBeCloseTo(5.0, 6);
    expect(hubHeight(0, 412)).toBeCloseTo(0.35, 6);
    expect(hubHeight(9, 412)).toBeGreaterThan(1.1);
    expect(hubHeight(0, 0)).toBeCloseTo(0.35, 6);
  });

  it('is wide enough to read from outside, yet clear of the article disc (#124)', () => {
    expect(HUB_R1 - HUB_R0).toBeGreaterThanOrEqual(4);
    expect(HUB_R1).toBeLessThan(WHEEL_R0);
  });

  it('puts the largest straight behind the portraits and the smallest in front', () => {
    const s = hubSlots(served);
    expect(s.HTML).toBe(0); // back
    expect([s['Entity page'], s.EntityMap].sort()).toEqual([1, 6]); // either side of the back
    expect([s['JSON-LD'], s.OKF].sort()).toEqual([2, 5]); // middle sides
    expect([s['llms.txt'], s.Other].sort()).toEqual([3, 4]); // the two in front
    expect(new Set(Object.values(s)).size).toBe(7); // seven sectors, seven slots
  });

  it('turns so the back slot faces away from the camera', () => {
    const hub = buildHub();
    hub.setServed(served, 0);
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(20, 10, 5);
    hub.tick(cam, 0, 0, false);
    const back = hub.labelAt('HTML')!;
    const toCam = new THREE.Vector2(cam.position.x, cam.position.z).normalize();
    expect(new THREE.Vector2(back.x, back.z).normalize().dot(toCam)).toBeCloseTo(-1, 5);
  });

  it('hides when Live is off', () => {
    const hub = buildHub();
    hub.setServed(served, 0);
    hub.setServed(null, 1);
    expect(hub.group.visible).toBe(false);
    expect(hub.labelAt('HTML')).toBeNull();
  });

  it('flushes on a rise within one blog filter, not on a change of filter', () => {
    const hub = buildHub();
    const cam = new THREE.PerspectiveCamera();
    const hot = () => {
      hub.tick(cam, 0, 10.1, false);
      return (hub.group.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material.uniforms.uHot.value as number;
    };
    hub.setServed({ ...served, HTML: 10 }, 0, 'travelmemo');
    hub.setServed({ ...served, HTML: 30 }, 10, 'both'); // Codex on #96: same feed, wider filter
    expect(hot()).toBe(0);
    hub.setServed({ ...served, HTML: 31 }, 10, 'both');
    expect(hot()).toBeGreaterThan(0.9);
  });

  it('clears a flush when Live ends, so a quick restart shows none', () => {
    const hub = buildHub();
    const cam = new THREE.PerspectiveCamera();
    hub.setServed(served, 0, 'both');
    hub.setServed({ ...served, HTML: 413 }, 10, 'both');
    hub.setServed(null, 10.05);
    hub.setServed({ ...served, HTML: 413 }, 10.1, 'both');
    hub.tick(cam, 0, 10.2, false);
    const u = (hub.group.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material.uniforms;
    expect(u.uHot.value).toBe(0);
  });
});
