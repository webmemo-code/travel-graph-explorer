// Screen layout of the Swiss lens inset (#130): where its dots, rings, arcs and
// abroad rows go in a fixed viewBox. Pure and projection-agnostic (the panel
// passes a d3-geo projection fitted to Switzerland), so it is testable.
import type { SiteKey } from '../data/types';
import type { SwissLens } from './swissLens';

export const LENS_W = 560;
export const LENS_H = 260;
/** Width of the map; the abroad column starts right of it. */
export const MAP_W = 380;
export const ROW_H = 28;
/** Abroad rows at most; the rest merge into one "more" row. */
export const MAX_ROWS = 6;
/** Origin cities that carry a name label (the busiest). */
export const MAX_LABELS = 4;

export type XY = [number, number];
export type Project = (lat: number, lon: number) => XY | null;

export interface OriginMark {
  key: string;
  city: string;
  x: number;
  y: number;
  r: number;
  label: boolean;
}
export interface RingMark {
  id: string;
  site: SiteKey;
  post: number;
  x: number;
  y: number;
  r: number;
}
export interface ArcMark {
  id: string;
  site: SiteKey;
  d: string;
  /** Feed rows the arc stands for: a little thicker when busier. */
  n: number;
}
export interface AbroadRow {
  /** Country node key; null for the merged "more" row. */
  country: string | null;
  /** Countries merged into a "more" row; 0 otherwise. */
  more: number;
  y: number;
  n: Record<SiteKey, number>;
}
export interface LensLayout {
  origins: OriginMark[];
  rings: RingMark[];
  arcs: ArcMark[];
  rows: AbroadRow[];
}

/** Grows with activity, capped so a busy city never swallows its neighbours. */
const grow = (base: number, step: number, n: number) => base + step * Math.min(n - 1, 4);

/**
 * A gentle quadratic arc from a to b, bowed to the left of travel by 18 % of its
 * length; null when the two are under 3 px apart (a read in the reader's own city:
 * the ring sits on the dot and says enough).
 */
export function arcPath(a: XY, b: XY): string | null {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len < 3) return null;
  const cx = (a[0] + b[0]) / 2 + dy * 0.18;
  const cy = (a[1] + b[1]) / 2 - dx * 0.18;
  const f = (v: number) => Math.round(v * 10) / 10;
  return `M${f(a[0])},${f(a[1])} Q${f(cx)},${f(cy)} ${f(b[0])},${f(b[1])}`;
}

export function layoutLens(lens: SwissLens, project: Project): LensLayout {
  const at = new Map<string, XY>();
  const origins: OriginMark[] = [];
  const busiest = new Set(
    [...lens.origins]
      .sort((a, b) => b.n - a.n || a.key.localeCompare(b.key))
      .slice(0, MAX_LABELS)
      .map((o) => o.key),
  );
  for (const o of lens.origins) {
    const p = project(o.lat, o.lon);
    if (!p) continue;
    at.set(o.key, p);
    origins.push({ key: o.key, city: o.city, x: p[0], y: p[1], r: grow(2.5, 1, o.n), label: busiest.has(o.key) });
  }

  // One ring per Swiss article, grown by every row that reads it.
  const rings = new Map<string, RingMark & { n: number }>();
  const arcs: ArcMark[] = [];
  for (const r of lens.local) {
    const p = project(r.to.lat, r.to.lon);
    if (!p) continue;
    const id = `${r.site}:${r.post}`;
    const ring = rings.get(id);
    if (ring) ring.n += r.n;
    else rings.set(id, { id, site: r.site, post: r.post, x: p[0], y: p[1], r: 0, n: r.n });
    const from = r.from ? at.get(r.from) : undefined;
    const d = from && arcPath(from, p);
    if (d) arcs.push({ id: `${id}:${r.from}`, site: r.site, d, n: r.n });
  }

  // Abroad: one row per country, busiest first, the tail merged into "more".
  const groups = lens.abroad;
  const shown = groups.length > MAX_ROWS ? groups.slice(0, MAX_ROWS - 1) : groups;
  const tail = groups.slice(shown.length);
  const rowsIn = [...shown.map((g) => ({ country: g.country as string | null, more: 0, reads: g.reads }))];
  if (tail.length) rowsIn.push({ country: null, more: tail.length, reads: tail.flatMap((g) => g.reads) });
  const top = (LENS_H - rowsIn.length * ROW_H) / 2 + ROW_H / 2;
  const rows: AbroadRow[] = rowsIn.map((g, i) => {
    const y = top + i * ROW_H;
    const n: Record<SiteKey, number> = { travelmemo: 0, reisememo: 0 };
    for (const r of g.reads) {
      n[r.site] += r.n;
      const from = r.from ? at.get(r.from) : undefined;
      const d = from && arcPath(from, [MAP_W + 6, y]);
      if (d) arcs.push({ id: `${r.site}:${r.post}:${r.from}`, site: r.site, d, n: r.n });
    }
    return { country: g.country, more: g.more, y, n };
  });

  return {
    origins,
    rings: [...rings.values()].map(({ n, ...ring }) => ({ ...ring, r: grow(4, 1.5, n) })),
    arcs,
    rows,
  };
}
