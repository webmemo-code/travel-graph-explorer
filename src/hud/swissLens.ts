// The Swiss lens (#130): when every reader in scope is in Switzerland, an
// inset can show where in Switzerland they read from (GA4 names cities only
// there) and where their articles are set. Pure, so every case is testable
// without the scene; the panel only draws what this returns.
import { cityCentre, foldCity, type LiveBySite, type LiveSnapshot } from '../data/live';
import { articleSpot, type Atlas } from '../data/atlas';
import { articleCountry } from '../data/globe';
import type { PlaceTree } from '../data/model';
import type { GraphNode, GraphPost, SiteKey, SiteMode } from '../data/types';

export const SWISS_NODE = 'places/switzerland';

/** Where an article is set: [lat, lon] and its country node; null when the globe cannot place it. */
export interface Destination {
  lat: number;
  lon: number;
  country: string;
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
 * The globe's destination rule as [lat, lon] and country (articleSpot): an
 * article's photo point inside its country, else the country's centroid; null
 * for an unknown post or one without a country the atlas knows.
 */
export function destinationResolver(posts: Map<string, GraphPost>, nodes: Map<string, GraphNode>, tree: PlaceTree, atlas: Atlas): ResolveDestination {
  return (site, id) => {
    const p = posts.get(`post:${site}:${id}`);
    const country = p ? articleCountry(p, nodes, tree) : null;
    const feat = country ? atlas.byNode.get(country) : undefined;
    if (!p || !country || !feat) return null;
    const [lat, lon] = articleSpot(feat, p.geo);
    return { lat, lon, country };
  };
}

const SITES: SiteKey[] = ['travelmemo', 'reisememo'];

/**
 * Whether the lens may be offered: every blog in scope answers with reader data
 * (`'both'` needs both blogs), there is at least one reader row, and every row,
 * unmatched and non-article ones included, reports CH. AI agents do not count.
 */
export function swissEligible(data: LiveBySite | null, mode: SiteMode): boolean {
  if (!data) return false;
  const snaps = (mode === 'both' ? SITES : [mode]).map((s) => data[s]);
  if (snaps.some((s) => !s || s.readers_status !== 'ok')) return false;
  const rows = (snaps as LiveSnapshot[]).flatMap((s) => s.readers);
  return rows.length > 0 && rows.every((r) => r.country.toUpperCase() === 'CH');
}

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
