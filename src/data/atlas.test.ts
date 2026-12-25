import { describe, expect, it } from 'vitest';
import type { Feature, GeoJsonProperties, MultiLineString, Polygon, Position } from 'geojson';
import { mesh } from 'topojson-client';
import world from 'world-atlas/countries-50m.json';
import graphText from '../../public/graph.json?raw';
import { UNTAGGED_ISLANDS, articleSpot, articleSpots, mainCoast } from './atlas';
import type { Graph } from './types';

// A 10 x 10 degree square country; d3-geo wants exterior rings clockwise.
const square: Feature<Polygon, GeoJsonProperties> = {
  type: 'Feature',
  properties: {},
  geometry: { type: 'Polygon', coordinates: [[[0, 0], [0, 10], [10, 10], [10, 0], [0, 0]]] },
};

describe('articleSpot', () => {
  it('uses the photo point when it lies in the country', () => {
    expect(articleSpot(square, { lat: 3, lon: 4 })).toEqual([3, 4]);
  });
  it('allows a photo just off the border (coasts, islands)', () => {
    expect(articleSpot(square, { lat: 5, lon: 10.4 })).toEqual([5, 10.4]);
  });
  it('falls back to the centroid for a photo elsewhere or none', () => {
    for (const geo of [{ lat: 40, lon: 100 }, null, undefined]) {
      const [lat, lon] = articleSpot(square, geo);
      expect(lat).toBeCloseTo(5, 0);
      expect(lon).toBeCloseTo(5, 0);
    }
  });
});

describe('mainCoast (#236)', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const topo = world as any;
  const all = mesh(topo, topo.objects.countries, (a: unknown, b: unknown) => a === b) as MultiLineString;
  const graph = JSON.parse(graphText) as Graph;
  const kept = mainCoast(all, articleSpots(graph)).coordinates;
  const bare = mainCoast(all).coordinates;
  /** Is there a coastline of `rings` within `r` degrees of this point? */
  const near = (rings: Position[][], lat: number, lon: number, r = 1) => rings.some((ring) => ring.some(([x, y]) => Math.hypot(x - lon, y - lat) < r));

  it('keeps continents and large islands, whichever way a ring winds', () => {
    expect(near(bare, 38.7, -9.5)).toBe(true); // Portugal
    expect(near(bare, 53, -9.5)).toBe(true); // Ireland
    const reversed = all.coordinates.map((ring) => [...ring].reverse());
    expect(mainCoast({ type: 'MultiLineString', coordinates: reversed }, articleSpots(graph)).coordinates).toHaveLength(kept.length);
  });

  it('keeps a small island only with an article on it', () => {
    const islands: [number, number][] = [
      [39.6, 3], // Mallorca, by its place tag
      [40, 9], // Sardinia
      [37.78, -25.5], // São Miguel, Azores, by photo GPS
      [37.5, 14.2], // Sicily, by name
    ];
    for (const [lat, lon] of islands) {
      expect(near(bare, lat, lon)).toBe(false);
      expect(near(kept, lat, lon)).toBe(true);
    }
  });

  it.each(Object.entries(UNTAGGED_ISLANDS))('finds the named island %s on the map', (_, spot) => {
    expect(mainCoast(all, [spot]).coordinates).toHaveLength(bare.length + 1);
  });

  it('thins the points but keeps every ring closed and with a shape', () => {
    expect(kept.flat().length).toBeLessThan(all.coordinates.flat().length / 10);
    for (const ring of kept) {
      expect(ring[ring.length - 1]).toEqual(ring[0]);
      expect(ring.length).toBeGreaterThan(3);
    }
  });

  it('has no map cut in it: neither the 180° meridian nor the ring around the pole', () => {
    const cuts = kept.flatMap((ring) => ring.slice(1).filter(([x], i) => Math.abs(x) > 179.99 && Math.abs(ring[i][0]) > 179.99));
    expect(cuts).toEqual([]);
    expect(kept.flat().filter(([, y]) => y < -89)).toEqual([]);
  });
});
