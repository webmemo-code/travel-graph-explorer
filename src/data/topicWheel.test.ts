import { describe, expect, it } from 'vitest';
import { familyStats, topicWheelLayout, wheelLod } from './topicWheel';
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
    expect(wheelLod(50, 60)).toBe('inside');
    expect(wheelLod(20, 60)).toBe('close');
  });
});
