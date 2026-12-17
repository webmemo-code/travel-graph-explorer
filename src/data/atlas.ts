// True country borders (Natural Earth via world-atlas, public domain), used as
// a faint ghost layer under the cartogram so the distortion is visible.
import { feature, mesh } from 'topojson-client';
import { geoArea, geoCentroid, geoContains } from 'd3-geo';
import type { Feature, FeatureCollection, GeoJsonProperties, Geometry, MultiLineString } from 'geojson';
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
  /** Coastlines only (borders no other country shares), for continent contours. */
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
  return { features: fc.features, byNode, landShare, coast };
}
