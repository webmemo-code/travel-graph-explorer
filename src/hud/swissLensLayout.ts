// Screen layout of the Swiss lens inset (#130): where its dots, rings, arcs and
// abroad marks go in a fixed viewBox. Switzerland sits in the middle; countries
// abroad sit on a ring around it, each in its direction on a flat world map.
// Pure and projection-agnostic (the panel passes a d3-geo projection fitted to
// the frame's map box), so it is testable.
import type { SiteKey } from '../data/types';
import { foldCity } from '../data/live';
import type { SwissLens } from './swissLens';

export const LENS_W = 640;
export const LENS_H = 300;
export interface Rim {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}
/**
 * Where the map of Switzerland is fitted ([[left, top], [right, bottom]]) and the ring
 * the abroad marks sit on (centre and radii; labels sit LABEL_GAP further out).
 */
export interface LensFrame {
  map: [XY, XY];
  rim: Rim;
}
/**
 * With countries abroad: the map inside the ring. The ring is as wide as its labels allow:
 * an east label as long as "United Arab Emirates" (about 125 units) still ends inside.
 */
export const RING_FRAME: LensFrame = {
  map: [
    [195, 72],
    [445, 228],
  ],
  rim: { cx: 320, cy: 150, rx: 175, ry: 105 },
};
/** Only Swiss reads: no ring, so the map fills the inset (#167). */
export const CLOSE_FRAME: LensFrame = {
  map: [
    [24, 14],
    [616, 286],
  ],
  rim: RING_FRAME.rim,
};
/** The frame for a lens: the ring only when there are countries abroad to put on it. */
export const lensFrame = (lens: Pick<SwissLens, 'abroad'>): LensFrame => (lens.abroad.length > 0 ? RING_FRAME : CLOSE_FRAME);
export const LABEL_GAP = 10;
/** Countries abroad shown at most; the rest are counted in the footer. */
export const MAX_ABROAD = 8;
/** Least angle between two abroad marks, so their labels do not collide. */
export const MIN_GAP_DEG = 20;
/** The tallest city label, in viewBox units: .swiss-city is 19px on phones (index.css). */
export const CITY_FONT = 19;
/** Origin cities that carry a name label (the busiest). */
export const MAX_LABELS = 4;
/** Where directions are measured from: the middle of Switzerland (the globe's focus). */
export const SWISS_CENTRE = { lat: 46.8, lon: 8.2 };

export type XY = [number, number];
export type Project = (lat: number, lon: number) => XY | null;

export interface OriginMark {
  key: string;
  city: string;
  x: number;
  y: number;
  r: number;
  label: boolean;
  /** Where the city label goes: above-right of the dot, or below it near the top edge (#178). */
  lx: number;
  ly: number;
}
export interface RingMark {
  id: string;
  site: SiteKey;
  post: number;
  x: number;
  y: number;
  r: number;
  /** The destination's name (#186), drawn at (lx, ly) with `anchor`; null when it has none or no room. */
  place: string | null;
  /** The destination's name whether or not it is drawn: tap and keyboard reach it (#189). */
  name: string | null;
  lx: number;
  ly: number;
  anchor: 'start' | 'middle' | 'end';
}
export interface ArcMark {
  id: string;
  site: SiteKey;
  d: string;
  /** Start (reader) and end (article or abroad mark): the colour runs orange to amber along it. */
  a: XY;
  b: XY;
  /** Feed rows the arc stands for: a little thicker when busier. */
  n: number;
}
export interface AbroadMark {
  country: string;
  /** Compass angle in degrees, clockwise from north, after spreading. */
  angle: number;
  /** The mark on the ring, where arcs end. */
  x: number;
  y: number;
  r: number;
  /** The label, just outside the ring, anchored away from the map. */
  lx: number;
  ly: number;
  anchor: 'start' | 'middle' | 'end';
  n: number;
}
export interface LensLayout {
  origins: OriginMark[];
  rings: RingMark[];
  arcs: ArcMark[];
  abroad: AbroadMark[];
  /** Countries abroad beyond MAX_ABROAD, left off the ring. */
  more: number;
}

/** Grows with activity, capped so a busy city never swallows its neighbours. */
const grow = (base: number, step: number, n: number) => base + step * Math.min(n - 1, 4);
const RAD = Math.PI / 180;

type Box = [number, number, number, number];
/** What a destination ring says when picked or read aloud (#189): "Gstaad · Arnensee hike", or the title alone. */
export const ringText = (name: string | null, title: string | null) => [name, title ?? 'Article'].filter(Boolean).join(' · ');

/**
 * The rings a pick of `id` stands for (Codex on #190): itself and every ring whose centre lies
 * within `near` viewBox units, so articles on one spot (the EN and DE Fluhalp posts) share one
 * tap target and are all listed. Picked ring first, the rest in drawing order.
 */
export function ringsAt<T extends Pick<RingMark, 'id' | 'x' | 'y'>>(rings: T[], id: string | null, near = 6): T[] {
  const at = rings.find((r) => r.id === id);
  if (!at) return [];
  return [at, ...rings.filter((r) => r !== at && Math.hypot(r.x - at.x, r.y - at.y) <= near)];
}

/** Keys that press a ring, as on any button (WAI-ARIA button pattern): Enter and Space. */
export const pressesRing = (key: string) => key === 'Enter' || key === ' ';

/** Rough text box of a label at baseline `y`: glyphs average a bit over half the font size wide. */
export function textBox(x: number, y: number, text: string, anchor: 'start' | 'middle' | 'end'): Box {
  const w = text.length * CITY_FONT * 0.56;
  const l = anchor === 'start' ? x : anchor === 'end' ? x - w : x - w / 2;
  return [l - 2, y - CITY_FONT * 0.95, l + w + 2, y + CITY_FONT * 0.35];
}
const hit = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const dot = (x: number, y: number, r: number): Box => [x - r, y - r, x + r, y + r];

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

/**
 * Direction from Switzerland to a point as on a flat (Mercator) world map, in
 * degrees clockwise from north: Japan east, the US west, Australia south-east.
 * Longitude takes the short way round, so New Zealand is east, not west.
 */
export function mapBearing(lat: number, lon: number, from = SWISS_CENTRE): number {
  const merc = (la: number) => Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, la)) * RAD) / 2));
  const dLon = ((((lon - from.lon) % 360) + 540) % 360) - 180;
  const dx = dLon * RAD;
  const dy = merc(lat) - merc(from.lat);
  return ((Math.atan2(dx, dy) / RAD) % 360 + 360) % 360;
}

/**
 * Push angles apart until neighbours (round the circle) are at least `gap`
 * degrees apart, moving each as little as it can; the order is kept. Input in
 * any order; output in the input's order.
 */
export function spreadAngles(angles: number[], gap = MIN_GAP_DEG): number[] {
  const n = angles.length;
  if (n < 2) return [...angles];
  const g = Math.min(gap, 360 / n);
  const order = angles.map((a, i) => ({ a, i })).sort((x, y) => x.a - y.a);
  const pos = order.map((o) => o.a);
  for (let iter = 0; iter < 200; iter++) {
    let moved = false;
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n;
      const gapNow = j === 0 ? pos[0] + 360 - pos[k] : pos[j] - pos[k];
      if (gapNow < g - 1e-6) {
        const push = (g - gapNow) / 2;
        pos[k] -= push;
        pos[j] += push;
        moved = true;
      }
    }
    if (!moved) break;
  }
  const out = new Array<number>(n);
  order.forEach((o, k) => (out[o.i] = ((pos[k] % 360) + 360) % 360));
  return out;
}

/** A point on the ring (grown by `out` px) at a compass angle. */
const onRim = (rim: Rim, deg: number, out = 0): XY => [rim.cx + (rim.rx + out) * Math.sin(deg * RAD), rim.cy - (rim.ry + out) * Math.cos(deg * RAD)];

/** `countryName` sizes the abroad labels, so destination names keep clear of them (#186). */
export function layoutLens(lens: SwissLens, project: Project, rim: Rim = lensFrame(lens).rim, countryName: (key: string) => string = (k) => k.split('/').pop() ?? k): LensLayout {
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
    const r = grow(2.5, 1, o.n);
    // Above-right of the dot; a city so far north that its label would cross the top edge
    // (the Swiss-only frame reaches y=14) gets it below the dot instead.
    const above = p[1] - r - 2;
    const ly = above - CITY_FONT < 0 ? p[1] + r + CITY_FONT : above;
    origins.push({ key: o.key, city: o.city, x: p[0], y: p[1], r, label: busiest.has(o.key), lx: p[0] + r + 3, ly });
  }

  // One ring per Swiss article, grown by every row that reads it.
  const rings = new Map<string, Pick<RingMark, 'id' | 'site' | 'post' | 'x' | 'y'> & { n: number }>();
  const placeOf = new Map<string, { key: string; name: string }>();
  const arcs: ArcMark[] = [];
  for (const r of lens.local) {
    const p = project(r.to.lat, r.to.lon);
    if (!p) continue;
    const id = `${r.site}:${r.post}`;
    const ring = rings.get(id);
    if (ring) ring.n += r.n;
    else rings.set(id, { id, site: r.site, post: r.post, x: p[0], y: p[1], n: r.n });
    if (r.to.place) placeOf.set(id, r.to.place);
    const from = r.from ? at.get(r.from) : undefined;
    const d = from && arcPath(from, p);
    if (d) arcs.push({ id: `${id}:${r.from}`, site: r.site, d, a: from, b: p, n: r.n });
  }

  // Abroad: the busiest countries on the ring, each in its map direction (from
  // the activity-weighted mean of its articles), spread so labels stay apart.
  const shown = lens.abroad.slice(0, MAX_ABROAD);
  const wanted = shown.map((g) => {
    let lat = 0;
    let lon = 0;
    for (const r of g.reads) {
      lat += r.to.lat * r.n;
      lon += r.to.lon * r.n;
    }
    return mapBearing(lat / g.n, lon / g.n);
  });
  const angles = spreadAngles(wanted);
  const abroad: AbroadMark[] = shown.map((g, i) => {
    const deg = angles[i];
    const [x, y] = onRim(rim, deg);
    const [lx, ly] = onRim(rim, deg, LABEL_GAP + 4);
    const s = Math.sin(deg * RAD);
    const anchor = s > 0.35 ? 'start' : s < -0.35 ? 'end' : 'middle';
    for (const r of g.reads) {
      const from = r.from ? at.get(r.from) : undefined;
      const d = from && arcPath(from, [x, y]);
      if (d) arcs.push({ id: `${r.site}:${r.post}:${r.from}`, site: r.site, d, a: from, b: [x, y], n: r.n });
    }
    // Labels above the ring sit on their baseline, below it hang from the top.
    const c = Math.cos(deg * RAD);
    return { country: g.country, angle: deg, x, y, r: grow(3, 1.2, g.n), lx, ly: ly + (c < -0.35 ? 10 : c > 0.35 ? 0 : 4), anchor, n: g.n };
  });

  // Destination names (#186): the busiest rings first, one label per place (keyed by node: Zurich
  // and Zürich are one), at most MAX_LABELS. A place a labelled reader city already names stays
  // unnamed. Each tries right, left, below, then above its ring, inside the inset and clear of the
  // city and country labels, the dots, the other rings and the names already placed.
  const sized = [...rings.values()].map(({ n, ...ring }) => ({ ...ring, n, r: grow(4, 1.5, n) }));
  const taken: Box[] = [
    ...origins.flatMap((o) => (o.label ? [textBox(o.lx, o.ly, o.city, 'start'), dot(o.x, o.y, o.r)] : [dot(o.x, o.y, o.r)])),
    ...abroad.flatMap((m) => [textBox(m.lx, m.ly, countryName(m.country), m.anchor), dot(m.x, m.y, m.r)]),
  ];
  const cityNames = new Set(origins.filter((o) => o.label).map((o) => foldCity(o.city)));
  const named = new Map<string, { place: string; lx: number; ly: number; anchor: RingMark['anchor'] }>();
  const placesNamed = new Set<string>();
  for (const ring of [...sized].sort((a, b) => b.n - a.n || a.id.localeCompare(b.id))) {
    const place = placeOf.get(ring.id);
    if (!place || placesNamed.has(place.key) || placesNamed.size >= MAX_LABELS || cityNames.has(foldCity(place.name))) continue;
    const others = sized.filter((o) => o.id !== ring.id).map((o) => dot(o.x, o.y, o.r));
    const mid = ring.y + CITY_FONT * 0.3;
    const slots: [number, number, RingMark['anchor']][] = [
      [ring.x + ring.r + 4, mid, 'start'],
      [ring.x - ring.r - 4, mid, 'end'],
      [ring.x, ring.y + ring.r + CITY_FONT * 0.85, 'middle'],
      [ring.x, ring.y - ring.r - 4, 'middle'],
    ];
    for (const [lx, ly, anchor] of slots) {
      const b = textBox(lx, ly, place.name, anchor);
      if (b[0] < 0 || b[1] < 0 || b[2] > LENS_W || b[3] > LENS_H) continue;
      if (taken.some((t) => hit(t, b)) || others.some((t) => hit(t, b))) continue;
      named.set(ring.id, { place: place.name, lx, ly, anchor });
      placesNamed.add(place.key);
      taken.push(b);
      break;
    }
  }

  return {
    origins,
    rings: sized.map(({ id, site, post, x, y, r }) => ({
      id,
      site,
      post,
      x,
      y,
      r,
      name: placeOf.get(id)?.name ?? null,
      ...(named.get(id) ?? { place: null, lx: 0, ly: 0, anchor: 'start' as const }),
    })),
    arcs,
    abroad,
    more: lens.abroad.length - shown.length,
  };
}
