// Coverage list (#192): each entity's standing on both blogs, side by side, so an
// editor can find gaps without hunting through the globe. A difference between the
// blogs is a review candidate, not an error: one blog may cover a place on purpose.
import type { Changes, EntityChange, Graph, GraphNode, GraphPost, SiteKey, SiteStats, Status } from './types';

export type CoverageFilter = 'all' | 'en-orphan' | 'de-orphan' | 'thin' | 'differs' | 'unlinked' | 'changed';
/** `total` is an entity's unlinked articles or changes on both blogs together; it has no column of its own. */
export type CoverageSort = 'entity' | 'en' | 'de' | 'total';
export type CoverageOrder = { by: CoverageSort; dir: 'asc' | 'desc' };

/** What the blog columns show under a filter: coverage, unlinked articles (#230) or changes (#231). */
export type CoverageShows = 'stats' | 'gap' | 'change';
export const filterShows = (filter: CoverageFilter): CoverageShows => (filter === 'unlinked' ? 'gap' : filter === 'changed' ? 'change' : 'stats');

/** A blog as the list's columns name it, and the blog its articles would link to. */
export type Side = 'en' | 'de';
export const SIDES: Record<Side, { site: SiteKey; label: string; other: string }> = {
  en: { site: 'travelmemo', label: 'EN', other: 'DE' },
  de: { site: 'reisememo', label: 'DE', other: 'EN' },
};
/** Which unlinked articles the details panel lists (#230), whatever blog the globe shows. */
export type GapScope = Side | 'both';
export const isGapScope = (v: string | null): v is GapScope => v === 'en' || v === 'de' || v === 'both';
/** The review of one entity's unlinked articles. `scope: null` lists all its articles, and the choice of scope stays (#232). */
export type GapView = { key: string; scope: GapScope | null };
/** The view while its entity stays selected; any other selection, or none, ends it. */
export const gapViewFor = (view: GapView | null, selected: string | null): GapView | null => (view && view.key === selected ? view : null);

/**
 * A blog's articles tagged with `key` that name no counterpart on the other blog (#230). No link
 * is recorded: that does not prove no translation exists, nor that one is wanted.
 */
export const unlinkedPosts = (graph: Graph, side: Side, key: string): GraphPost[] =>
  graph.posts.filter((p) => p.site === SIDES[side].site && !p.pair && p.entities.includes(key));

export interface CoverageRow {
  node: GraphNode;
  en: SiteStats | null;
  de: SiteStats | null;
  /** Articles on the entity itself without a linked counterpart. An article counts once per entity: never sum rows. */
  gap: Record<Side, number>;
  /** What changed since the baselines (#231); null when nothing did, or nothing could be compared. */
  change: EntityChange | null;
  flags: Set<Exclude<CoverageFilter, 'all'>>;
}

export const COVERAGE_FILTERS: { key: CoverageFilter; label: string; title: string }[] = [
  { key: 'all', label: 'All', title: 'Every entity' },
  { key: 'en-orphan', label: 'EN orphan, DE has', title: 'No Travelmemo article, but Reisememo articles' },
  { key: 'de-orphan', label: 'DE orphan, EN has', title: 'No Reisememo article, but Travelmemo articles' },
  { key: 'thin', label: 'Thin', title: 'Thin on at least one blog' },
  { key: 'differs', label: 'Status differs', title: 'A different status on each blog' },
  { key: 'unlinked', label: 'No EN/DE link', title: 'Articles without a linked counterpart on the other blog' },
  { key: 'changed', label: 'Changes', title: 'Articles, status, parents or translation links changed since an earlier snapshot' },
];

export const isCoverageFilter = (v: string | null): v is CoverageFilter => COVERAGE_FILTERS.some((f) => f.key === v);

/** Status as text and a shape, so it never rests on colour alone. */
export const STATUS_MARK: Record<Status, { glyph: string; text: string }> = {
  hub: { glyph: '▲', text: 'hub' },
  covered: { glyph: '●', text: 'covered' },
  thin: { glyph: '◆', text: 'thin' },
  orphan: { glyph: '○', text: 'orphan' },
};
const STATUS_RANK: Record<Status, number> = { hub: 3, covered: 2, thin: 1, orphan: 0 };

/** A blog's orphan whose entity has articles on the other blog. */
const orphanWithOther = (here: SiteStats | null, there: SiteStats | null) => here?.status === 'orphan' && (there?.posts ?? 0) > 0;

/** One row per entity, in snapshot order. `changes` arrives after the list opens. */
export function coverageRows(graph: Graph, changes?: Changes | null): CoverageRow[] {
  const gaps = new Map<string, Record<Side, number>>(graph.nodes.map((n) => [n.key, { en: 0, de: 0 }]));
  for (const p of graph.posts) {
    if (p.pair) continue;
    for (const e of p.entities) {
      const gap = gaps.get(e);
      if (gap) gap[p.site === 'travelmemo' ? 'en' : 'de']++;
    }
  }
  return graph.nodes.map((node) => {
    const gap = gaps.get(node.key)!;
    const en = node.sites.travelmemo ?? null;
    const de = node.sites.reisememo ?? null;
    const flags: CoverageRow['flags'] = new Set();
    if (orphanWithOther(en, de)) flags.add('en-orphan');
    if (orphanWithOther(de, en)) flags.add('de-orphan');
    if (en?.status === 'thin' || de?.status === 'thin') flags.add('thin');
    if (en && de && en.status !== de.status) flags.add('differs');
    if (gap.en + gap.de > 0) flags.add('unlinked');
    const change = changes?.entities[node.key] ?? null;
    if (change) flags.add('changed');
    return { node, en, de, gap, change, flags };
  });
}

/** Rows a filter keeps. */
export const filterRows = (rows: CoverageRow[], filter: CoverageFilter) => (filter === 'all' ? rows : rows.filter((r) => r.flags.has(filter)));

/** The order a filter opens with: the most unlinked articles or changes first, else by name. */
export const defaultOrder = (filter: CoverageFilter): CoverageOrder => (filterShows(filter) === 'stats' ? { by: 'entity', dir: 'asc' } : { by: 'total', dir: 'desc' });

/** How many rows each filter keeps, for the filter buttons. */
export function filterCounts(rows: CoverageRow[]): Record<CoverageFilter, number> {
  const counts = Object.fromEntries(COVERAGE_FILTERS.map((f) => [f.key, 0])) as Record<CoverageFilter, number>;
  counts.all = rows.length;
  for (const r of rows) for (const f of r.flags) counts[f]++;
  return counts;
}

/** A blog column's order: status, then articles in the subtree, then direct articles; a missing blog last. */
const statsOrder = (s: SiteStats | null) => (s ? STATUS_RANK[s.status] * 1e6 + s.subtree * 1e3 + s.posts : -1);

/** How much changed on one blog: each article added, removed or relinked, and a new status. */
const sideChanges = (r: CoverageRow, side: Side) => {
  const c = r.change?.[SIDES[side].site];
  return c ? c.added + c.removed + c.links + (c.status ? 1 : 0) : 0;
};
const totalChanges = (r: CoverageRow) => sideChanges(r, 'en') + sideChanges(r, 'de') + (r.change?.parents ? 1 : 0) + (r.change?.isNew ? 1 : 0);

/**
 * Rows sorted by entity name (in `lang`) or a blog's coverage. Ascending puts the weakest
 * coverage first, the rows an editor reviews; ties fall back to the name. The blog columns sort by
 * what they show: coverage, unlinked articles or changes.
 */
export function sortRows(rows: CoverageRow[], by: CoverageSort, dir: 'asc' | 'desc', lang: 'en' | 'de', shows: CoverageShows = 'stats'): CoverageRow[] {
  const name = (r: CoverageRow) => r.node.label[lang] || r.node.label.en || r.node.key;
  const byName = (a: CoverageRow, b: CoverageRow) => name(a).localeCompare(name(b), lang);
  const sign = dir === 'asc' ? 1 : -1;
  const value = (r: CoverageRow, col: Side | 'total') => {
    if (shows === 'change') return col === 'total' ? totalChanges(r) : sideChanges(r, col);
    if (col === 'total') return r.gap.en + r.gap.de;
    return shows === 'gap' ? r.gap[col] : statsOrder(r[col]);
  };
  const cmp =
    by === 'entity'
      ? (a: CoverageRow, b: CoverageRow) => sign * byName(a, b)
      : (a: CoverageRow, b: CoverageRow) => sign * (value(a, by) - value(b, by)) || byName(a, b);
  return [...rows].sort(cmp);
}
