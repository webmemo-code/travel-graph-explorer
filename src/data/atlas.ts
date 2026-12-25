// True country borders (Natural Earth via world-atlas, public domain), used as
// a faint ghost layer under the cartogram so the distortion is visible.
import { feature, mesh } from 'topojson-client';
import { geoArea, geoCentroid, geoContains, geoDistance } from 'd3-geo';
import type { Feature, FeatureCollection, GeoJsonProperties, Geometry, MultiLineString, Position } from 'geojson';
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
  /** Coastlines only (borders no other country shares), without small islands, for continent contours. */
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

/** Islands below this area (km²) are left out of the contours: Ireland and Sri Lanka stay, Sicily and Taiwan do not. */
export const MIN_ISLAND_KM2 = 50000;
const EARTH_R_KM = 6371;
/** Coast points closer than this to the last one kept (degrees) are skipped: a rough shape to recognise, not a map. */
export const COAST_STEP_DEG = 1;

/**
 * The coastlines that outline continents and large islands. Every coastline is a closed ring, so
 * its area decides. This also drops the map cuts, which are no coast: the 180° meridian through
 * Fiji's small islands and the zero-area ring around the South Pole. What stays is thinned to
 * COAST_STEP_DEG: a calmer line, and cheap to draw on phones.
 */
export function mainCoast(coast: MultiLineString): MultiLineString {
  const km2 = (ring: Position[]) => {
    const a = geoArea({ type: 'Polygon', coordinates: [ring] });
    return Math.min(a, 4 * Math.PI - a) * EARTH_R_KM ** 2; // whichever way the ring winds
  };
  const step = (COAST_STEP_DEG * Math.PI) / 180;
  const thin = (ring: Position[]) => {
    let last = ring[0];
    return ring.filter((p, i) => {
      const keep = i === 0 || i === ring.length - 1 || geoDistance(last as [number, number], p as [number, number]) >= step;
      if (keep) last = p;
      return keep;
    });
  };
  return { type: 'MultiLineString', coordinates: coast.coordinates.filter((ring) => km2(ring) >= MIN_ISLAND_KM2).map(thin) };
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
  return { features: fc.features, byNode, landShare, coast: mainCoast(coast) };
}
