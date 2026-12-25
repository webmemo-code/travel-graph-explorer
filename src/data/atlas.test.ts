import { describe, expect, it } from 'vitest';
import type { Feature, GeoJsonProperties, MultiLineString, Polygon } from 'geojson';
import { mesh } from 'topojson-client';
import world from 'world-atlas/countries-50m.json';
import { articleSpot, mainCoast } from './atlas';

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
  const kept = mainCoast(all).coordinates;
  /** Is there a kept coastline within a degree of this point? */
  const near = (lon: number, lat: number) => kept.some((ring) => ring.some(([x, y]) => Math.hypot(x - lon, y - lat) < 1));

  it('keeps continents and large islands, whichever way a ring winds', () => {
    expect(near(-9.5, 38.7)).toBe(true); // Portugal
    expect(near(-9.5, 53)).toBe(true); // Ireland
    const reversed = all.coordinates.map((ring) => [...ring].reverse());
    expect(mainCoast({ type: 'MultiLineString', coordinates: reversed }).coordinates).toHaveLength(kept.length);
  });

  it('leaves out small islands', () => {
    expect(near(3, 39.6)).toBe(false); // Mallorca
    expect(near(24, 35.4)).toBe(false); // Crete
    expect(kept.length).toBeLessThan(all.coordinates.length / 10);
  });

  it('thins the points but keeps every ring closed', () => {
    expect(kept.flat().length).toBeLessThan(all.coordinates.flat().length / 10);
    for (const ring of kept) expect(ring[ring.length - 1]).toEqual(ring[0]);
  });

  it('has no map cut in it: neither the 180° meridian nor the ring around the pole', () => {
    const cuts = kept.flatMap((ring) => ring.slice(1).filter(([x], i) => Math.abs(x) > 179.99 && Math.abs(ring[i][0]) > 179.99));
    expect(cuts).toEqual([]);
    expect(kept.flat().filter(([, y]) => y < -89)).toEqual([]);
  });
});
