import { describe, expect, it } from 'vitest';
import { coverageRows, filterCounts, filterRows, isCoverageFilter, sortRows } from './coverage';
import type { Graph, GraphNode, SiteStats } from './types';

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
    expect(filterCounts(rows)).toEqual({ all: 5, 'en-orphan': 1, 'de-orphan': 1, thin: 1, differs: 3 });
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

describe('the committed snapshot', () => {
  it('has the orphans named in #192', async () => {
    const { default: text } = await import('../../public/graph.json?raw');
    const counts = filterCounts(coverageRows(JSON.parse(text)));
    expect(counts['en-orphan']).toBeGreaterThan(0);
    expect(counts['de-orphan']).toBeGreaterThan(0);
  });
});
