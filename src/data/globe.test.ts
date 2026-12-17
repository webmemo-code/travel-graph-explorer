import { describe, expect, it } from 'vitest';
import { clearWheel, orgOverlaps, orgsOverHeadquarters, spreadOrgs, WHEEL_CLEAR_R, WHEEL_CLEAR_Y } from './globe';
import type { Vec3 } from './model';
import type { Graph, GraphNode } from './types';

describe('clearWheel', () => {
  it('pushes a point inside the slab to |y| = 6, keeping sign and x/z', () => {
    expect(clearWheel({ x: 20, y: 2, z: 5 })).toEqual({ x: 20, y: WHEEL_CLEAR_Y, z: 5 });
    expect(clearWheel({ x: -10, y: -1, z: 3 })).toEqual({ x: -10, y: -WHEEL_CLEAR_Y, z: 3 });
  });
  it('sends y = 0 up', () => {
    expect(clearWheel({ x: 22, y: 0, z: 0 }).y).toBe(WHEEL_CLEAR_Y);
  });
  it('leaves points outside the radius or slab unchanged', () => {
    const far = { x: WHEEL_CLEAR_R, y: 1, z: 0 };
    const high = { x: 5, y: WHEEL_CLEAR_Y, z: 5 };
    const low = { x: 5, y: -9, z: 5 };
    expect(clearWheel(far)).toEqual(far);
    expect(clearWheel(high)).toEqual(high);
    expect(clearWheel(low)).toEqual(low);
  });
});

const node = (key: string, cls: string, type: string, extra: Partial<GraphNode> = {}): GraphNode =>
  ({ key, id: key, class: cls, type, label: { en: key, de: key }, wikidata: null, source: 't', depth: 1, geo: null, route: null, sites: {}, ...extra }) as GraphNode;

describe('companies over their headquarters (#161)', () => {
  // Denmark's centre is nearer to Hamburg than Germany's, as in the real snapshot.
  const graph = {
    nodes: [
      node('places/denmark', 'places', 'Country', { wikidata: 'Q35', geo: { lat: 56, lon: 10 } }),
      node('places/germany', 'places', 'Country', { wikidata: 'Q183', geo: { lat: 51, lon: 10 } }),
      node('places/munich', 'places', 'City', { depth: 2, geo: { lat: 48.1, lon: 11.6 } }),
      node('organizations/25hours', 'organizations', 'Brand'),
      node('organizations/getyourguide', 'organizations', 'Brand'),
    ],
    edges: [{ from: 'places/munich', to: 'places/germany', rel: 'parent' }],
    posts: [],
  } as unknown as Graph;
  const pos = new Map<string, Vec3>([
    ['places/denmark', { x: 0, y: 10, z: -40 }],
    ['places/germany', { x: 3, y: 4, z: -40 }],
    ['places/munich', { x: 4, y: -2, z: -46 }],
    ['organizations/25hours', { x: 0, y: 0, z: 40 }],
    ['organizations/getyourguide', { x: 0, y: 0, z: 40 }],
  ]);
  const dir = (v: Vec3) => {
    const l = Math.hypot(v.x, v.y, v.z);
    return [v.x / l, v.y / l, v.z / l];
  };

  it('stays inside the headquarters country: Hamburg goes to Germany, not Denmark', () => {
    const out = orgsOverHeadquarters(graph, pos, { 'organizations/25hours': { city: 'Hamburg', country: 'Q183', lat: 53.55, lon: 10 } });
    const want = dir(pos.get('places/germany')!);
    dir(out.get('organizations/25hours')!).forEach((c, i) => expect(c).toBeCloseTo(want[i], 2));
  });

  it('keeps a company on its footprint when its known country has no place, rather than over a neighbour', () => {
    const out = orgsOverHeadquarters(graph, pos, { 'organizations/25hours': { city: 'Hamburg', country: 'Q999', lat: 53.55, lon: 10 } });
    expect(out.get('organizations/25hours')).toEqual(pos.get('organizations/25hours'));
  });

  it('takes the nearest place anywhere only for a record without a country', () => {
    const out = orgsOverHeadquarters(graph, pos, { 'organizations/25hours': { city: 'Hamburg', lat: 53.55, lon: 10 } });
    const want = dir(pos.get('places/denmark')!);
    dir(out.get('organizations/25hours')!).forEach((c, i) => expect(c).toBeCloseTo(want[i], 2));
  });

  it('spreads overlapping logos apart by their size, keeping each shell', () => {
    const close = new Map(pos);
    close.set('organizations/getyourguide', { x: 0.12, y: 0, z: 40 });
    const size = (k: string) => (k.endsWith('25hours') ? 2.2 : 3.4);
    const out = spreadOrgs(graph, close, size);
    const a = out.get('organizations/25hours')!;
    const b = out.get('organizations/getyourguide')!;
    expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeGreaterThanOrEqual(((2.2 + 3.4) / 2) * 0.99);
    expect(Math.hypot(a.x, a.y, a.z)).toBeCloseTo(40, 6);
    expect(out.get('places/germany')).toEqual(pos.get('places/germany')); // only companies move
  });

  it('leaves companies that already have room where they are, and is the same every time', () => {
    const apart = new Map(pos);
    apart.set('organizations/getyourguide', { x: 10, y: 0, z: 39 });
    expect(spreadOrgs(graph, apart, () => 2.2)).toEqual(apart);
    const close = new Map(pos);
    expect(spreadOrgs(graph, close, () => 2.2)).toEqual(spreadOrgs(graph, close, () => 2.2));
  });

  it('parts a dense cluster, or reports the pairs it could not', () => {
    // Ten companies on one spot, some large: more than one place's worth of logos.
    const many = Array.from({ length: 10 }, (_, i) => node(`organizations/o${i}`, 'organizations', 'Brand'));
    const dense = { ...graph, nodes: many } as Graph;
    const at = new Map(many.map((n) => [n.key, { x: 0, y: 0, z: 44 }]));
    const size = (k: string) => (k.endsWith('0') || k.endsWith('5') ? 5.4 : 2.2);
    expect(orgOverlaps(dense, at, size).length).toBe(45);
    const out = spreadOrgs(dense, at, size);
    expect(orgOverlaps(dense, out, size)).toEqual([]);
    // Too few rounds to finish: whatever is left is named, not silently dropped.
    const short = spreadOrgs(dense, at, size, 1);
    expect(orgOverlaps(dense, short, size).length).toBeGreaterThan(0);
  });
});
