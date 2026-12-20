import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { COUPLING_ANGLE, COUPLING_NAME, couplingKind, couplingLabelAnchor, couplingPoint, placeRingLabels, type CouplingKind } from './couplingRing';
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

describe('ring label placement (Codex on #181)', () => {
  const screen: [number, number, number, number] = [0, 0, 390, 600];
  const label = (kind: CouplingKind, x: number, y: number) => ({ kind, x, y, w: 50, h: 18 });

  it('puts a clear name on its outward side', () => {
    expect(placeRingLabels([label('trips', 200, 300)], screen, []).get('trips')).toEqual([200, 291, 250, 309]);
    expect(placeRingLabels([label('articles', 200, 300)], screen, []).get('articles')).toEqual([175, 300, 225, 318]);
  });

  it('hides a name whose point is off screen (the phone shot with Places at x = -23)', () => {
    expect(placeRingLabels([label('places', -23, 300)], screen, []).has('places')).toBe(false);
  });

  it('slides a name inside the free area when its point is near the edge', () => {
    const r = placeRingLabels([label('places', 20, 300)], screen, []).get('places')!;
    expect(r[0]).toBe(0);
    expect(r[2]).toBe(50);
  });

  it('moves People beside its point when the selected name sits above it', () => {
    const name: [number, number, number, number] = [170, 260, 230, 290];
    const r = placeRingLabels([label('people', 200, 300)], screen, [name]).get('people')!;
    expect(r).toEqual([200, 291, 250, 309]); // right of the point
  });

  it('keeps names off each other and drops one with no free slot', () => {
    const wall: [number, number, number, number] = [0, 0, 390, 600];
    expect(placeRingLabels([label('trips', 200, 300)], screen, [wall]).size).toBe(0);
    const two = placeRingLabels([label('trips', 200, 300), label('organizations', 190, 250)], screen, []);
    const [a, b] = [two.get('trips')!, two.get('organizations')!];
    expect(a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]).toBe(false);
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
    hub.setServed({ HTML: 24, 'JSON-LD': 0, 'Entity page': 4, EntityMap: 5, 'llms.txt': 0, OKF: 3, Other: 0 }, 0);
    hub.tick(camera([0, 0, 40]), 0, 0, false);
    expect(hub.faded()).toBe(false);
    hub.tick(camera([0, 0, 4]), 0, 0, false);
    expect(hub.faded()).toBe(true);
  });
});
