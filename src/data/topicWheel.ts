// Topics live on a level wheel in the middle of the globe: direction = family,
// distance from the centre = articles, on one log scale for every family
// (few near the hub, many towards the rim).
import type { Graph } from './types';
import type { Vec3 } from './model';

/**
 * Outer radius of the wheel. It used to fit inside the innermost place shell
 * (22), but from the opening view it read as a small disc; at 36 the family
 * names have room around it. Continents near its plane are lifted clear of it
 * in globe.ts (#88).
 */
export const WHEEL_R = 36;
/** The article scale: 0 articles at WHEEL_R0, WHEEL_MAX at WHEEL_R1, log10 in between. */
export const WHEEL_R0 = 7; // room for the wider projection hub inside it (#124)
export const WHEEL_R1 = WHEEL_R - 1.5;
export const WHEEL_MAX = 1000;
export const articleRadius = (n: number) =>
  WHEEL_R0 + (WHEEL_R1 - WHEEL_R0) * Math.min(1, Math.log10(1 + Math.max(0, n)) / Math.log10(1 + WHEEL_MAX));

// Fallback for snapshots without graph.wheel; the families now live in entity-map
// (ontology/travel/topic_families.yaml) and come with the snapshot (#94).
export const TOPIC_FAMILIES: { name: string; topics: string[] }[] = [
  { name: 'Hotels', topics: ['boutique-hotel', 'resort', 'lodge', 'masseria', 'wellness-tourism', 'thermal-springs', 'luxury-travel', 'design'] },
  { name: 'Restaurants', topics: ['restaurant', 'culinary-tourism'] },
  { name: 'Hiking & nature', topics: ['hiking', 'peak-hike', 'levada-walk', 'long-distance-trail', 'lake', 'landscape', 'nature-tourism', 'canopy-walk'] },
  { name: 'City trips', topics: ['city-trip', 'culture', 'museum', 'architecture', 'shopping'] },
  { name: 'Golf & active', topics: ['golf', 'winter-tourism', 'scuba-diving', 'adventure-travel'] },
  { name: 'Wildlife & countryside', topics: ['safari', 'wildlife-tourism', 'wildlife-viewing', 'rural-tourism', 'agritourism'] },
  { name: 'Journeys', topics: ['itinerary', 'round-trip', 'road-trip', 'air-travel', 'sea-travel', 'vehicle-rental'] },
  { name: 'Formats', topics: ['review', 'experience-travel', 'excursion-tips', 'travel-photography'] },
];

const GAP = 0.06;
const ZIGZAG = [0.5, 0.25, 0.75, 0.4, 0.6, 0.15, 0.85, 0.5];

/**
 * True for a point on the wheel's disc (a topic), within a little of its plane.
 * Places near the plane are lifted clear of it (globe.ts), so they never match.
 */
export const onWheel = (v: Vec3) => Math.abs(v.y) < 3 && Math.hypot(v.x, v.z) <= WHEEL_R + 1;

/** Angle (0 = world -z, clockwise from above) and radius to a point on the wheel plane. */
export const wheelPoint = (a: number, r: number): Vec3 => ({ x: Math.sin(a) * r, y: 0, z: -Math.cos(a) * r });

/** One family's slice of the wheel; `keys` are its topics, `share` its share of AI fetches (absent: not measured). */
export interface WheelSector { name: string; from: number; to: number; mid: number; keys: string[]; share?: number }

export function topicWheelLayout(graph: Graph): {
  pos: Map<string, Vec3>;
  sectors: WheelSector[];
} {
  const topics = graph.nodes.filter((n) => n.class === 'topics');
  const posts = (k: string) => {
    const s = topics.find((n) => n.key === k)?.sites;
    return (s?.travelmemo?.posts ?? 0) + (s?.reisememo?.posts ?? 0);
  };
  const families: { name: string; keys: string[]; share?: number }[] = graph.wheel
    ? graph.wheel.families.map((f) => ({ name: f.name, keys: f.topics, share: f.share }))
    : TOPIC_FAMILIES.map((f) => ({ name: f.name, keys: f.topics.map((t) => `topics/${t}`) }));
  const listed = new Set(families.flatMap((f) => f.keys));
  const other = topics.map((n) => n.key).filter((k) => !listed.has(k));
  if (other.length) families.push({ name: 'Other', keys: other });

  const have = new Set(topics.map((n) => n.key));
  const groups = families
    .map((f) => ({ ...f, keys: f.keys.filter((k) => have.has(k)) }))
    .filter((f) => f.keys.length);
  const weight = (n: number) => 1 + n;
  const total = groups.reduce((s, g) => s + weight(g.keys.length), 0);
  const free = 2 * Math.PI - GAP * groups.length;

  const pos = new Map<string, Vec3>();
  const sectors: WheelSector[] = [];
  let at = GAP / 2;
  for (const g of groups) {
    const width = (free * weight(g.keys.length)) / total;
    const from = at;
    const to = at + width;
    sectors.push({ name: g.name, from, to, mid: (from + to) / 2, keys: g.keys, share: g.share });
    // Sorted by articles so the zigzag spreads neighbours on the scale apart in angle.
    const sorted = [...g.keys].sort((a, b) => posts(a) - posts(b) || a.localeCompare(b));
    sorted.forEach((k, i) => pos.set(k, wheelPoint(from + width * ZIGZAG[i % ZIGZAG.length], articleRadius(posts(k)))));
    at = to + GAP;
  }
  return { pos, sectors };
}

/**
 * What the V2 wheel draws per family (#88): `share`, the fog's density, is the
 * family's share of AI fetches from the snapshot (entity-map sums raw fetches
 * before any log step, #94; 0 when not measured); `places`, one rim tick each,
 * is every place tagged in a post together with any topic of the family, with
 * the number of such posts, most first.
 */
export function familyStats(graph: Graph, sectors: WheelSector[]): { share: number; places: [string, number][] }[] {
  return sectors.map((s) => {
    const topics = new Set(s.keys);
    const counts = new Map<string, number>();
    for (const p of graph.posts) {
      if (!p.entities.some((e) => topics.has(e))) continue;
      for (const e of p.entities) if (e.startsWith('places/')) counts.set(e, (counts.get(e) ?? 0) + 1);
    }
    const places = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return { share: s.share ?? 0, places };
  });
}

/** How much the wheel names, by camera distance from its centre (#88). */
export type WheelLod = 'far' | 'middle' | 'inside' | 'close';
/** Beyond this many globe radii the wheel shows only its family names, grown with wheelFar. */
export const LOD_FAR = 1.6;
/** Nearer than this (world units) topics show their article counts. */
export const LOD_CLOSE = 53; // about 17 units outside the rim (WHEEL_R 36)

/** Family names grow from this pixel size just outside the globe ... */
export const FAMILY_PX: [number, number] = [12, 15];
/** ... to the larger one this many globe radii out, where the wheel also regains full strength. */
export const WHEEL_FAR = 2.5;

/**
 * How far out the camera is for the wheel (#88): 0 at the globe's edge, 1 from
 * WHEEL_FAR globe radii on. From afar the wheel must still read as the map's key,
 * so its names grow and its lines come back while the globe's own detail fades.
 */
export function wheelFar(distance: number, domeR: number): number {
  const t = Math.min(1, Math.max(0, (distance - domeR) / (domeR * (WHEEL_FAR - 1))));
  return t * t * (3 - 2 * t);
}

/** Pixel height of a family name at wheelFar `far`. */
export const familyPx = (far: number) => FAMILY_PX[0] + (FAMILY_PX[1] - FAMILY_PX[0]) * far;

/**
 * Far and middle (outside the globe): family names only. Inside:
 * today's labels. Close: topics add their article count.
 */
export function wheelLod(distance: number, domeR: number): WheelLod {
  if (distance > domeR * LOD_FAR) return 'far';
  if (distance > domeR) return 'middle';
  return distance < LOD_CLOSE ? 'close' : 'inside';
}
