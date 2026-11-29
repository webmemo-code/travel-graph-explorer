import { describe, expect, it } from 'vitest';
import { familyStats, type WheelSector } from './topicWheel';
import type { Graph, GraphNode, GraphPost } from './types';

const node = (key: string, ai = 0): GraphNode => ({
  key, id: key, class: key.split('/')[0], type: '', label: { en: key, de: key }, wikidata: null, source: '', depth: 0, geo: null, route: null,
  sites: { travelmemo: { posts: 1, ai } as never },
});
const post = (id: number, entities: string[]): GraphPost => ({ site: 'travelmemo', id, url: '', entities, cluster: '', perf: 'none' as never });
const sector = (name: string, keys: string[]): WheelSector => ({ name, from: 0, to: 1, mid: 0.5, keys });

describe('familyStats (#88)', () => {
  const graph = {
    nodes: [node('topics/hiking', 30), node('topics/lake', 10), node('topics/golf', 60), node('places/zermatt'), node('places/ticino')],
    posts: [
      post(1, ['topics/hiking', 'places/zermatt']),
      post(2, ['topics/lake', 'topics/hiking', 'places/zermatt', 'places/ticino']),
      post(3, ['topics/golf', 'places/ticino']),
      post(4, ['places/zermatt']),
    ],
  } as unknown as Graph;
  const sectors = [sector('Hiking', ['topics/hiking', 'topics/lake']), sector('Golf', ['topics/golf'])];

  it('gives each family its share of topic AI fetches', () => {
    const [hike, golf] = familyStats(graph, sectors);
    expect(hike.share).toBeCloseTo(0.4);
    expect(golf.share).toBeCloseTo(0.6);
  });

  it('lists one entry per place tagged with any topic of the family, counted per post', () => {
    const [hike, golf] = familyStats(graph, sectors);
    expect(hike.places).toEqual([['places/zermatt', 2], ['places/ticino', 1]]);
    expect(golf.places).toEqual([['places/ticino', 1]]);
  });

  it('gives no share when there are no AI fetches', () => {
    const quiet = { ...graph, nodes: graph.nodes.map((n) => ({ ...n, sites: {} })) } as Graph;
    expect(familyStats(quiet, sectors).map((f) => f.share)).toEqual([0, 0]);
  });
});
