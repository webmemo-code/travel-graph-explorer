import { describe, expect, it } from 'vitest';
import { needKey, needOf, postsForNeed } from './model';
import type { Graph, GraphPost } from './types';

const post = (site: GraphPost['site'], id: number, cluster: string): GraphPost =>
  ({ site, id, url: `https://example.org/${id}`, entities: [], cluster, perf: 'seen' }) as GraphPost;

const graph = {
  posts: [post('travelmemo', 1, 'dining'), post('reisememo', 2, 'dining'), post('reisememo', 3, 'lodging'), post('reisememo', 4, '_unclustered')],
} as unknown as Graph;

describe('need keys (#152)', () => {
  it('round-trips a cluster', () => {
    expect(needOf(needKey('dining'))).toBe('dining');
  });

  it('ignores other keys', () => {
    expect(needOf('places/italy')).toBeNull();
    expect(needOf('post:travelmemo:1')).toBeNull();
    expect(needOf('need:')).toBeNull();
    expect(needOf(null)).toBeNull();
  });

  it('lists the need within the blog scope', () => {
    expect(postsForNeed(graph, 'both', 'dining').map((p) => p.id)).toEqual([1, 2]);
    expect(postsForNeed(graph, 'reisememo', 'dining').map((p) => p.id)).toEqual([2]);
  });

  it('gives unclustered posts no need', () => {
    expect(postsForNeed(graph, 'both', '_unclustered')).toEqual([]);
  });
});
