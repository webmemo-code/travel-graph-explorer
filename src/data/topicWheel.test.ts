import { describe, expect, it } from 'vitest';
import { FAMILY_PX, WHEEL_FAR, familyPx, familyStats, onWheel, WHEEL_R, topicWheelLayout, wheelFar, wheelLod } from './topicWheel';
import type { Graph, GraphNode, GraphPost } from './types';

// AI values in a snapshot are log weights in 0..1, never counts (types.ts).
const node = (key: string, ai = 0): GraphNode => ({
  key, id: key, class: key.split('/')[0], type: '', label: { en: key, de: key }, wikidata: null, source: '', depth: 0, geo: null, route: null,
  sites: { travelmemo: { posts: 1, ai } as never },
});
const post = (id: number, entities: string[]): GraphPost => ({ site: 'travelmemo', id, url: '', entities, cluster: '', perf: 'none' as never });

// Codex's case on #94: golf has one topic fetched 1,000 times (weight 1.0), the
// other family ten topics fetched 10 times each (weight 0.35). entity-map sums
// the raw fetches, so the snapshot says 0.91 and 0.09.
const many = Array.from({ length: 10 }, (_, i) => `topics/t${i}`);
const graph = {
  nodes: [node('topics/golf', 1), ...many.map((k) => node(k, 0.35)), node('places/zermatt'), node('places/ticino')],
  posts: [post(1, ['topics/golf', 'places/zermatt']), post(2, ['topics/t0', 'topics/t1', 'places/zermatt', 'places/ticino']), post(3, ['places/ticino'])],
  wheel: { families: [{ name: 'Golf', topics: ['topics/golf'], share: 0.91 }, { name: 'Many', topics: many, share: 0.09 }] },
} as unknown as Graph;

describe('topic wheel from the snapshot (#94)', () => {
  it('lays out the families entity-map sends, in its order', () => {
    expect(topicWheelLayout(graph).sectors.map((s) => s.name)).toEqual(['Golf', 'Many']);
  });

  it('takes the fog density from the published shares, not from summed log weights', () => {
    const [golf, rest] = familyStats(graph, topicWheelLayout(graph).sectors);
    expect(golf.share).toBe(0.91);
    expect(rest.share).toBe(0.09);
  });

  it('lists one rim tick per place tagged with the family, counted per post', () => {
    const [golf, rest] = familyStats(graph, topicWheelLayout(graph).sectors);
    expect(golf.places).toEqual([['places/zermatt', 1]]);
    expect(rest.places).toEqual([['places/ticino', 1], ['places/zermatt', 1]]);
  });

  it('falls back to its own families with plain fog for an older snapshot', () => {
    const old = { ...graph, wheel: undefined } as Graph;
    const sectors = topicWheelLayout(old).sectors;
    expect(sectors.map((s) => s.name)).toEqual(['Golf & active', 'Other']);
    expect(familyStats(old, sectors).map((f) => f.share)).toEqual([0, 0]);
  });
});

describe('wheelLod (#88)', () => {
  it('names less the further the camera is', () => {
    expect(wheelLod(200, 60)).toBe('far');
    expect(wheelLod(80, 60)).toBe('middle');
    expect(wheelLod(57, 60)).toBe('inside');
    expect(wheelLod(20, 60)).toBe('close');
  });
});

describe('wheel from afar (#88)', () => {
  it('rises from the globe edge to full strength WHEEL_FAR radii out', () => {
    expect(wheelFar(50, 60)).toBe(0);
    expect(wheelFar(60, 60)).toBe(0);
    expect(wheelFar(60 * WHEEL_FAR, 60)).toBe(1);
    expect(wheelFar(260, 60)).toBe(1);
    const mid = wheelFar(60 * (1 + WHEEL_FAR) / 2, 60);
    expect(mid).toBeCloseTo(0.5, 6);
  });

  it('grows family names from the near to the far size', () => {
    expect(familyPx(0)).toBe(FAMILY_PX[0]);
    expect(familyPx(1)).toBe(FAMILY_PX[1]);
    expect(familyPx(wheelFar(184, 60))).toBeGreaterThan(FAMILY_PX[0]);
  });
});

describe('onWheel (#88)', () => {
  it('matches topics on the disc, not places lifted off it or beyond the rim', () => {
    expect(onWheel({ x: WHEEL_R - 2, y: 0.5, z: 0 })).toBe(true);
    expect(onWheel({ x: 10, y: 6, z: 0 })).toBe(false);
    expect(onWheel({ x: WHEEL_R + 5, y: 0, z: 0 })).toBe(false);
  });
});
