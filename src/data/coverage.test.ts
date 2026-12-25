import { describe, expect, it } from 'vitest';
import { coverageRows, defaultOrder, filterCounts, filterRows, filterShows, gapViewFor, isCoverageFilter, isGapScope, sortRows, unlinkedPosts } from './coverage';
import type { Changes, Graph, GraphNode, SiteStats } from './types';

const s = (status: SiteStats['status'], posts: number, subtree = posts): SiteStats => ({ status, posts, subtree, perf: 'none' });
const node = (key: string, en: string, sites: GraphNode['sites'], de = en): GraphNode =>
  ({ key, id: key, class: 'places', type: 'City', label: { en, de }, wikidata: null, source: 't', depth: 1, geo: null, route: null, sites }) as GraphNode;

const graph = {
  nodes: [
    node('places/zermatt', 'Zermatt', { travelmemo: s('hub', 14), reisememo: s('thin', 2) }),
    node('places/algarve', 'Algarve', { travelmemo: s('orphan', 0), reisememo: s('covered', 6, 9) }),
    node('places/engadin', 'Engadine', { travelmemo: s('covered', 5, 8), reisememo: s('orphan', 0) }, 'Engadin'),
    node('organizations/25hours', '25hours Hotels', { travelmemo: s('orphan', 0), reisememo: s('orphan', 0) }),
    node('places/lugano', 'Lugano', { travelmemo: s('covered', 3) }),
  ],
  posts: [],
} as unknown as Graph;

describe('coverage rows (#192)', () => {
  const rows = coverageRows(graph);
  const keys = (rs: typeof rows) => rs.map((r) => r.node.key);

  it('flags an orphan only when the other blog has articles', () => {
    expect(keys(filterRows(rows, 'en-orphan'))).toEqual(['places/algarve']);
    expect(keys(filterRows(rows, 'de-orphan'))).toEqual(['places/engadin']);
  });

  it('flags thin on either blog and a differing status, not a blog that lacks the entity', () => {
    expect(keys(filterRows(rows, 'thin'))).toEqual(['places/zermatt']);
    expect(keys(filterRows(rows, 'differs'))).toEqual(['places/zermatt', 'places/algarve', 'places/engadin']);
  });

  it('counts each filter', () => {
    expect(filterCounts(rows)).toEqual({ all: 5, 'en-orphan': 1, 'de-orphan': 1, thin: 1, differs: 3, unlinked: 0, changed: 0 });
  });

  it('sorts a blog column weakest first, a missing blog before an orphan', () => {
    expect(keys(sortRows(rows, 'de', 'asc', 'en'))).toEqual(['places/lugano', 'organizations/25hours', 'places/engadin', 'places/zermatt', 'places/algarve']);
    expect(keys(sortRows(rows, 'en', 'desc', 'en'))[0]).toBe('places/zermatt');
  });

  it('sorts names in the blog language', () => {
    expect(sortRows(rows, 'entity', 'asc', 'de').map((r) => r.node.label.de)).toEqual(['25hours Hotels', 'Algarve', 'Engadin', 'Lugano', 'Zermatt']);
  });

  it('accepts only known filters from a URL', () => {
    expect(isCoverageFilter('thin')).toBe(true);
    expect(isCoverageFilter('nope')).toBe(false);
    expect(isCoverageFilter(null)).toBe(false);
  });
});

describe('unlinked articles (#230)', () => {
  const post = (site: string, id: number, entities: string[], pair?: string) => ({ site, id, url: '', entities, cluster: '', perf: 'none', pair });
  const g = {
    nodes: [
      node('places/a', 'A', { travelmemo: s('covered', 3), reisememo: s('covered', 2) }),
      node('places/b', 'B', { travelmemo: s('covered', 1), reisememo: s('covered', 3) }),
      node('places/c', 'C', { travelmemo: s('thin', 1), reisememo: s('thin', 1) }),
    ],
    posts: [
      post('travelmemo', 1, ['places/a']),
      post('travelmemo', 2, ['places/a', 'places/b']),
      post('travelmemo', 3, ['places/a', 'places/c'], 'reisememo:3'),
      post('reisememo', 3, ['places/a', 'places/c'], 'travelmemo:3'),
      post('reisememo', 4, ['places/b']),
      post('reisememo', 5, ['places/b']),
      post('reisememo', 6, ['places/b', 'places/a', 'places/unknown']),
    ],
  } as unknown as Graph;
  const rows = filterRows(coverageRows(g), 'unlinked');
  const keys = (rs: typeof rows) => rs.map((r) => r.node.key);

  it('counts each blog apart and leaves out an entity whose articles are all linked', () => {
    expect(rows.map((r) => [r.node.key, r.gap])).toEqual([
      ['places/a', { en: 2, de: 1 }],
      ['places/b', { en: 1, de: 3 }],
    ]);
  });
  it('opens with the largest combined gap, and sorts each blog by its own count', () => {
    const { by, dir } = defaultOrder('unlinked');
    expect(keys(sortRows(rows, by, dir, 'en', 'gap'))).toEqual(['places/b', 'places/a']);
    expect(keys(sortRows(rows, 'en', 'desc', 'en', 'gap'))).toEqual(['places/a', 'places/b']);
    expect(keys(sortRows(rows, 'de', 'desc', 'en', 'gap'))).toEqual(['places/b', 'places/a']);
  });
  it('lists the articles behind a count', () => {
    for (const r of rows) for (const side of ['en', 'de'] as const) expect(unlinkedPosts(g, side, r.node.key)).toHaveLength(r.gap[side]);
    expect(unlinkedPosts(g, 'de', 'places/b').map((p) => p.id)).toEqual([4, 5, 6]);
  });
  it('keeps the view through All articles and ends it with the selection (#232)', () => {
    const all = gapViewFor({ key: 'places/b', scope: null }, 'places/b');
    expect(all).toEqual({ key: 'places/b', scope: null }); // the choice of scope stays, so the way back does
    expect(gapViewFor(all && { ...all, scope: 'de' }, 'places/b')?.scope).toBe('de');
    expect(gapViewFor(all, 'places/a')).toBeNull();
    expect(gapViewFor(all, null)).toBeNull();
  });
  it('accepts only known scopes from a URL', () => {
    expect(['en', 'de', 'both', 'fr', null].map(isGapScope)).toEqual([true, true, true, false, false]);
    expect(isCoverageFilter('unlinked')).toBe(true);
  });
});

describe('the committed snapshot', () => {
  it('has the orphans named in #192', async () => {
    const { default: text } = await import('../../public/graph.json?raw');
    const counts = filterCounts(coverageRows(JSON.parse(text)));
    expect(counts['en-orphan']).toBeGreaterThan(0);
    expect(counts['de-orphan']).toBeGreaterThan(0);
  });
});

describe('changes since an earlier snapshot (#231)', () => {
  const change = (added: number, removed: number) => ({ added, removed, links: 0 });
  const changes = {
    entities: {
      'places/zermatt': { travelmemo: change(1, 1) },
      'places/algarve': { reisememo: change(3, 0) },
      'places/lugano': { parents: true },
    },
  } as unknown as Changes;
  const keys = (rs: ReturnType<typeof coverageRows>) => rs.map((r) => r.node.key);
  const rows = filterRows(coverageRows(graph, changes), 'changed');

  it('keeps only changed entities, and none before the comparison has loaded', () => {
    expect(keys(rows)).toEqual(['places/zermatt', 'places/algarve', 'places/lugano']);
    expect(filterRows(coverageRows(graph), 'changed')).toEqual([]);
  });

  it('opens with the most changes first, and sorts a blog column by its own changes', () => {
    const { by, dir } = defaultOrder('changed');
    expect(keys(sortRows(rows, by, dir, 'en', filterShows('changed')))).toEqual(['places/algarve', 'places/zermatt', 'places/lugano']);
    expect(keys(sortRows(rows, 'en', 'desc', 'en', 'change'))[0]).toBe('places/zermatt');
  });
});
