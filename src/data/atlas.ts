// True country borders (Natural Earth via world-atlas, public domain), used as
// a faint ghost layer under the cartogram so the distortion is visible.
import { feature, mesh } from 'topojson-client';
import { geoArea, geoCentroid, geoContains } from 'd3-geo';
import type { Feature, FeatureCollection, GeoJsonProperties, Geometry, MultiLineString, Polygon, Position } from 'geojson';
import atlasUrl from 'world-atlas/countries-50m.json?url';
import type { Graph } from './types';

// Ontology label -> Natural Earth name where they differ. England and Scotland
// are not separate countries in the atlas, so they light up the UK.
const ALIASES: Record<string, string> = {
  'places/czech-republic': 'Czechia',
  'places/united-states': 'United States of America',
  'places/england': 'United Kingdom',
  'places/scotland': 'United Kingdom',
};

export interface Atlas {
  features: Feature<Geometry, { name: string }>[];
  byNode: Map<string, Feature<Geometry, { name: string }>>;
  /** Share of the world's land area, 0..1. */
  landShare: Map<string, number>;
  /** Coastlines only (borders no other country shares), without small islands no article is about, for continent contours. */
  coast: MultiLineString;
}

/**
 * [lat, lon] where an article is set: its photo point when that lies in its
 * country (give or take ~50 km for coasts and islands), else the country's
 * centroid. Some OKF photo lists carry another site's images (wrong GPS), and
 * a line to the wrong continent is worse than one to the country centre.
 * The first step of destinationResolver (swissLens.ts), which the globe's reader arcs and the Swiss lens share.
 */
export function articleSpot(country: Feature<Geometry, GeoJsonProperties>, geo?: { lat: number; lon: number } | null): [number, number] {
  const near = (lat: number, lon: number) =>
    [0, -0.5, 0.5].some((dy) => [0, -0.5, 0.5].some((dx) => geoContains(country, [lon + dx, lat + dy])));
  if (geo && near(geo.lat, geo.lon)) return [geo.lat, geo.lon];
  const [lon, lat] = geoCentroid(country);
  return [lat, lon];
}

/** Islands below this area (km²) are left out of the contours, unless an article is set on them or NAMED_ISLANDS lists them. */
export const MIN_ISLAND_KM2 = 50000;
const EARTH_R_KM = 6371;
/** Coast points closer than this to the last one kept (degrees) are skipped: a rough shape to recognise, not a map. */
export const COAST_STEP_DEG = 1;

/**
 * Islands kept by name, as [lat, lon] inside each: those whose articles are tagged only with the
 * country, plus Corsica and Crete, which have no article but belong to the picture. The others
 * (Mallorca, Sardinia, Madeira, ...) are found by their articles' place tag or photo GPS.
 */
export const NAMED_ISLANDS: Record<string, [number, number]> = {
  sicily: [37.5, 14.2],
  corsica: [42.2, 9.1],
  crete: [35.2, 24.9],
  tenerife: [28.27, -16.6],
  lanzarote: [29.03, -13.65],
  santorini: [36.4, 25.44],
  gozo: [36.05, 14.25],
  hvar: [43.17, 16.6],
  sylt: [54.9, 8.34],
  lofoten: [68.2, 13.8],
  faroe: [62.13, -7.0],
  samui: [9.5, 100],
  cebu: [10.4, 123.85],
  negros: [10, 123],
  chiloe: [-42.6, -73.9],
  kgari: [-25.2, 153.15],
  kangaroo: [-35.8, 137.2],
};

/** Where the articles are set, as [lat, lon]: their tagged places, their photo GPS and NAMED_ISLANDS. */
export function articleSpots(graph: Pick<Graph, 'nodes' | 'posts'>): [number, number][] {
  const places = new Map(graph.nodes.flatMap((n) => (n.class === 'places' && n.geo ? [[n.key, n.geo] as const] : [])));
  const spots = new Map<string, [number, number]>();
  for (const p of graph.posts)
    for (const geo of [p.geo, ...p.entities.map((k) => places.get(k))]) if (geo) spots.set(`${geo.lat},${geo.lon}`, [geo.lat, geo.lon]);
  return [...spots.values(), ...Object.values(NAMED_ISLANDS)];
}

/**
 * The coastlines that outline continents, large islands and any island with one of `spots` on it.
 * Every coastline is a closed ring, so its area decides. This also drops the ring of no area around
 * the South Pole. What stays is thinned to COAST_STEP_DEG, finer on small islands so they keep a
 * shape: a calmer line, and cheap to draw on phones.
 */
export function mainCoast(coast: MultiLineString, spots: [number, number][] = []): MultiLineString {
  const rad = Math.PI / 180;
  // Degrees, flat: close enough to skip points by, and far cheaper than geoDistance. A step over the 180° meridian is kept.
  const far = (a: Position, b: Position) => Math.hypot((a[0] - b[0]) * Math.cos(b[1] * rad), a[1] - b[1]);
  const coordinates = coast.coordinates.flatMap((ring) => {
    let land: Polygon = { type: 'Polygon', coordinates: [ring] };
    let area = geoArea(land);
    if (area > 2 * Math.PI) {
      // Wound the other way, d3-geo reads the ring as everything around the island.
      land = { type: 'Polygon', coordinates: [[...ring].reverse()] };
      area = geoArea(land);
    }
    const km2 = area * EARTH_R_KM ** 2;
    const visited = () => {
      // The bounding box first: the exact test on every island and article blocked loading for 2 s.
      const lons = ring.map(([x]) => x);
      const lats = ring.map(([, y]) => y);
      const [w, e, s, n] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)];
      return spots.some(([lat, lon]) => lon >= w && lon <= e && lat >= s && lat <= n && geoContains(land, [lon, lat]));
    };
    if (km2 < 1 || (km2 < MIN_ISLAND_KM2 && !visited())) return [];
    const step = Math.min(COAST_STEP_DEG, Math.sqrt(area) / rad / 3);
    let last = ring[0];
    return [
      ring.filter((p, i) => {
        const keep = i === 0 || i === ring.length - 1 || far(last, p) >= step;
        if (keep) last = p;
        return keep;
      }),
    ];
  });
  return { type: 'MultiLineString', coordinates };
}

export async function loadAtlas(graph: Graph): Promise<Atlas> {
  const topo = await fetch(atlasUrl).then((r) => r.json());
  const fc = feature(topo, topo.objects.countries) as unknown as FeatureCollection<Geometry, { name: string }>;
  const byName = new Map(fc.features.map((f) => [f.properties.name, f]));
  const total = fc.features.reduce((s, f) => s + geoArea(f), 0);
  const byNode = new Map<string, Feature<Geometry, { name: string }>>();
  const landShare = new Map<string, number>();
  for (const n of graph.nodes) {
    if (n.type !== 'Country') continue;
    const f = byName.get(ALIASES[n.key] ?? n.label.en);
    if (!f) {
      console.warn(`atlas: no border for ${n.key}`);
      continue;
    }
    byNode.set(n.key, f);
    landShare.set(n.key, geoArea(f) / total);
  }
  // Arcs used by one country only are coastlines: the continents' contour.
  const coast = mesh(topo, topo.objects.countries, (a: unknown, b: unknown) => a === b) as MultiLineString;
  return { features: fc.features, byNode, landShare, coast: mainCoast(coast, articleSpots(graph)) };
}
