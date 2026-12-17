// The Swiss lens (#130): when every reader in scope is in Switzerland, an
// inset can show where in Switzerland they read from (GA4 names cities only
// there) and where their articles are set. Pure, so every case is testable
// without the scene; the panel only draws what this returns.
import { cityCentre, foldCity, type LiveBySite, type LiveSnapshot } from '../data/live';
import { articleSpot, type Atlas } from '../data/atlas';
import { articleCountry } from '../data/globe';
import { ancestorOfType, labelFor, type PlaceTree } from '../data/model';
import type { GraphNode, GraphPost, SiteKey, SiteMode } from '../data/types';

export const SWISS_NODE = 'places/switzerland';

/** Where an article is set: [lat, lon] and its country node; null when the globe cannot place it. */
export interface Destination {
  lat: number;
  lon: number;
  country: string;
  /** The place the ring is named after on the lens (#186): its node key and name; null when the article names only its country. */
  place?: { key: string; name: string } | null;
}
export type ResolveDestination = (site: SiteKey, post: number) => Destination | null;

/** One origin dot: a GA4 city with known coordinates. `n` counts feed rows (busier, not people). */
export interface Origin {
  key: string;
  city: string;
  lat: number;
  lon: number;
  n: number;
}

/** One arc: rows from one origin (null when the city is unknown) to one article. */
export interface Read {
  site: SiteKey;
  post: number;
  from: string | null;
  to: Destination;
  n: number;
}

export interface SwissLens {
  /** True only for healthy reader feeds with at least one row, every row from CH (Codex on #130). */
  eligible: boolean;
  origins: Origin[];
  /** Arcs to articles set in Switzerland. */
  local: Read[];
  /** Arcs to articles abroad, grouped by country node, busiest country first. */
  abroad: { country: string; reads: Read[]; n: number }[];
  /** Rows whose city GA4 did not name or the city table does not know. */
  unknownOrigin: number;
  /** Rows on no article (homepage, archive, unmatched title) or on one the globe cannot place. */
  unmapped: number;
}

/**
 * The place a destination ring is named after (#186): the article's most specific place inside
 * its country (deepest in the place tree; a tie goes to the one nearest the article's spot), in
 * the article's own language. Null when the article names nothing finer than its country.
 * Places across borders (the Alps) and those of another country never qualify.
 */
export function destinationPlace(
  post: GraphPost,
  nodes: Map<string, GraphNode>,
  tree: PlaceTree,
  country: string,
  spot: [number, number],
): { key: string; name: string; geo: { lat: number; lon: number } | null } | null {
  let best: { node: GraphNode; d: number } | null = null;
  for (const key of post.entities) {
    const node = nodes.get(key);
    if (!node || node.class !== 'places' || key === country || ancestorOfType(tree, nodes, key, 'Country') !== country) continue;
    const d = node.geo ? Math.hypot(node.geo.lat - spot[0], node.geo.lon - spot[1]) : Infinity;
    if (!best || node.depth > best.node.depth || (node.depth === best.node.depth && d < best.d)) best = { node, d };
  }
  return best ? { key: best.node.key, name: labelFor(best.node, post.site), geo: best.node.geo ?? null } : null;
}

/**
 * Where an article is set, as [lat, lon], country and the place its ring is named after; null
 * for an unknown post or one without a country the atlas knows. Shared by the Swiss lens and the
 * globe's reader arcs, so both land in one spot. articleSpot first: the article's photo point inside its country. Without one, the ring goes to its named
 * place's own coordinates (Codex on #188: Travelmemo's Arnensee post has no photo point, and
 * "Gstaad" at the country centre sat 76 km off). With neither, it sits at the country centre
 * unnamed, since a place name there would claim a precision the lens does not have.
 */
export function destinationResolver(posts: Map<string, GraphPost>, nodes: Map<string, GraphNode>, tree: PlaceTree, atlas: Atlas): ResolveDestination {
  const exact = (at: [number, number], geo: { lat: number; lon: number } | null | undefined) => !!geo && at[0] === geo.lat && at[1] === geo.lon;
  return (site, id) => {
    const p = posts.get(`post:${site}:${id}`);
    const country = p ? articleCountry(p, nodes, tree) : null;
    const feat = country ? atlas.byNode.get(country) : undefined;
    if (!p || !country || !feat) return null;
    const photo = articleSpot(feat, p.geo);
    const found = destinationPlace(p, nodes, tree, country, photo);
    const place = found && { key: found.key, name: found.name };
    if (exact(photo, p.geo)) return { lat: photo[0], lon: photo[1], country, place };
    const at = found?.geo ? articleSpot(feat, found.geo) : null;
    if (at && exact(at, found?.geo)) return { lat: at[0], lon: at[1], country, place };
    return { lat: photo[0], lon: photo[1], country, place: null };
  };
}

const SITES: SiteKey[] = ['travelmemo', 'reisememo'];

/**
 * Why the lens may or may not be offered (Codex on #131), in order of precedence:
 * - `no-feed`: a blog in scope is missing or has no reader data (`'both'` needs both)
 * - `empty`: no reader rows in the window
 * - `foreign`: a row reports a country other than CH
 * - `unknown`: a row's country is missing or unknown (ZZ), so Swiss-only can't be confirmed
 * - `swiss`: every row, unmatched and non-article ones included, reports CH
 * AI agents never count.
 */
export type SwissStatus = 'swiss' | 'foreign' | 'unknown' | 'empty' | 'no-feed';

export function swissStatus(data: LiveBySite | null, mode: SiteMode): SwissStatus {
  if (!data) return 'no-feed';
  const snaps = (mode === 'both' ? SITES : [mode]).map((s) => data[s]);
  if (snaps.some((s) => !s || s.readers_status !== 'ok')) return 'no-feed';
  const rows = (snaps as LiveSnapshot[]).flatMap((s) => s.readers);
  if (rows.length === 0) return 'empty';
  const codes = rows.map((r) => (r.country ?? '').toUpperCase());
  const known = (c: string) => /^[A-Z]{2}$/.test(c) && c !== 'ZZ';
  if (codes.some((c) => known(c) && c !== 'CH')) return 'foreign';
  if (codes.some((c) => !known(c))) return 'unknown';
  return 'swiss';
}

/** Whether the lens may be offered: swissStatus is `swiss`. */
export const swissEligible = (data: LiveBySite | null, mode: SiteMode) => swissStatus(data, mode) === 'swiss';

/** What the inset says while it closes, and the announcement after: the real reason, never a guess. */
export const SWISS_LEAVING: Record<Exclude<SwissStatus, 'swiss'>, string> = {
  foreign: 'Readers outside Switzerland now',
  unknown: 'A reader’s country is unknown, so Swiss-only activity can’t be confirmed',
  empty: 'No readers in the last 30 minutes',
  'no-feed': 'Reader data is unavailable right now',
};

/**
 * The lens's content for the blogs in scope. Computed whether or not the scope is
 * eligible (the panel keeps showing it while it fades out); non-Swiss rows are
 * left out, since the lens only ever speaks about Swiss readers.
 * `cityAt` defaults to the GA4 city table; tests pass their own.
 */
export function swissLens(
  data: LiveBySite | null,
  mode: SiteMode,
  resolve: ResolveDestination,
  cityAt: (city: string) => [number, number] | null = (city) => cityCentre('CH', city),
): SwissLens {
  const origins = new Map<string, Origin>();
  const reads = new Map<string, Read>();
  let unknownOrigin = 0;
  let unmapped = 0;
  for (const site of mode === 'both' ? SITES : [mode]) {
    const snap = data?.[site];
    if (!snap || snap.readers_status !== 'ok') continue;
    for (const r of snap.readers) {
      if (r.country.toUpperCase() !== 'CH') continue;
      const at = r.city ? cityAt(r.city) : null;
      const key = at ? foldCity(r.city) : null;
      if (at && key) {
        const o = origins.get(key);
        if (o) o.n++;
        else origins.set(key, { key, city: r.city, lat: at[0], lon: at[1], n: 1 });
      } else unknownOrigin++;
      const to = r.post != null ? resolve(site, r.post) : null;
      if (!to || r.post == null) {
        unmapped++;
        continue;
      }
      const id = `${site}:${r.post}:${key}`;
      const read = reads.get(id);
      if (read) read.n++;
      else reads.set(id, { site, post: r.post, from: key, to, n: 1 });
    }
  }
  const all = [...reads.values()];
  const groups = new Map<string, Read[]>();
  for (const r of all) if (r.to.country !== SWISS_NODE) groups.set(r.to.country, [...(groups.get(r.to.country) ?? []), r]);
  const abroad = [...groups]
    .map(([country, rs]) => ({ country, reads: rs, n: rs.reduce((s, r) => s + r.n, 0) }))
    .sort((a, b) => b.n - a.n || a.country.localeCompare(b.country));
  return {
    eligible: swissEligible(data, mode),
    origins: [...origins.values()],
    local: all.filter((r) => r.to.country === SWISS_NODE),
    abroad,
    unknownOrigin,
    unmapped,
  };
}
