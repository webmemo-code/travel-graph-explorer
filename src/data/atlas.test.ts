import { describe, expect, it } from 'vitest';
import type { Feature, GeoJsonProperties, Polygon } from 'geojson';
import { articleSpot } from './atlas';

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
