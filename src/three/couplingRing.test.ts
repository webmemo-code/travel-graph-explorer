import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { COUPLING_ANGLE, COUPLING_NAME, couplingKind, couplingLabelAnchor, couplingPoint, type CouplingKind } from './couplingRing';
import { buildHub, hubFade } from './hub';

const camera = (pos: [number, number, number]) => {
  const c = new THREE.PerspectiveCamera();
  c.position.set(...pos);
  c.lookAt(0, 0, 0);
  c.updateMatrixWorld();
  return c;
};

describe('coupling ring (#88)', () => {
  it('maps entity classes to kinds; anything else is an article', () => {
    expect(couplingKind('places')).toBe('places');
    expect(couplingKind('organizations')).toBe('organizations');
    expect(couplingKind(undefined)).toBe('articles');
  });

  it('puts each kind on the ring, never at the centre of the face', () => {
    const cam = camera([0, 0, 10]);
    const c = new THREE.Vector3(1, 2, 0);
    for (const kind of ['articles', 'places', 'topics', 'people', 'organizations', 'trips'] as const)
      expect(couplingPoint(c, 1.5, kind, cam).distanceTo(c)).toBeCloseTo(1.5, 6);
  });

  it('places articles below and places to the left, as seen from the camera', () => {
    const cam = camera([0, 0, 10]);
    const c = new THREE.Vector3();
    expect(couplingPoint(c, 1, 'articles', cam).y).toBeCloseTo(-1, 6);
    expect(couplingPoint(c, 1, 'places', cam).x).toBeCloseTo(-1, 6);
  });

  it('keeps the ring facing the camera from any side', () => {
    const cam = camera([10, 0, 0]); // looking along -x: the ring lies in the y-z plane
    const p = couplingPoint(new THREE.Vector3(), 1, 'trips', cam);
    expect(p.x).toBeCloseTo(0, 6);
    expect(Math.hypot(p.y, p.z)).toBeCloseTo(1, 6);
  });
});

describe('coupling point labels (#181)', () => {
  it('names every point', () => {
    for (const kind of Object.keys(COUPLING_ANGLE) as CouplingKind[]) expect(COUPLING_NAME[kind]).toMatch(/^[A-Z]/);
    expect(COUPLING_NAME.articles).toBe('Articles');
  });

  it('anchors each name on the side facing the ring, so the text reads outward', () => {
    expect(couplingLabelAnchor('trips')).toEqual([0, 0.5]); // right: text starts at its left edge
    expect(couplingLabelAnchor('places')).toEqual([1, 0.5]); // left: text ends at its right edge
    expect(couplingLabelAnchor('people')).toEqual([0.5, 0]); // top: text above the point
    expect(couplingLabelAnchor('articles')).toEqual([0.5, 1]); // bottom: text below
    expect(couplingLabelAnchor('organizations')).toEqual([0, 0]); // top-right corner
    expect(couplingLabelAnchor('topics')).toEqual([1, 0]); // top-left corner
  });
});

describe('hub fade near the authors (#88)', () => {
  it('is full from afar and gone right at the hub', () => {
    expect(hubFade(40)).toBe(1);
    expect(hubFade(4)).toBe(0);
    expect(hubFade(9)).toBeGreaterThan(0);
    expect(hubFade(9)).toBeLessThan(1);
  });

  it('hides the sector labels once the walls have faded (Codex on #97)', () => {
    const hub = buildHub();
    hub.setServed({ HTML: 24, 'JSON-LD': 0, 'Entity page': 4, EntityMap: 5, 'llms.txt': 0, OKF: 3 }, 0);
    hub.tick(camera([0, 0, 40]), 0, 0, false);
    expect(hub.faded()).toBe(false);
    hub.tick(camera([0, 0, 4]), 0, 0, false);
    expect(hub.faded()).toBe(true);
  });
});
