import { describe, expect, it } from 'vitest';
import { CITY_FONT, MAX_ABROAD, MAX_LABELS, MIN_GAP_DEG, RING_FRAME, CLOSE_FRAME, LABEL_GAP, LENS_H, LENS_W, lensFrame, arcPath, layoutLens, mapBearing, spreadAngles, type Project } from './swissLensLayout';
import { SWISS_NODE, type Read, type SwissLens } from './swissLens';

// A flat test projection: 10 px per degree from 45N 5E.
const project: Project = (lat, lon) => [(lon - 5) * 10, (48 - lat) * 10];

const empty: SwissLens = { eligible: true, origins: [], local: [], abroad: [], unknownOrigin: 0, unmapped: 0 };
const origin = (key: string, lat: number, lon: number, n = 1) => ({ key, city: key, lat, lon, n });
const read = (post: number, from: string | null, country = SWISS_NODE, n = 1, site: Read['site'] = 'travelmemo', lat = 46, lon = 8): Read => ({
  site,
  post,
  from,
  to: { lat, lon, country },
  n,
});

describe('arcPath', () => {
  it('bows a quadratic curve between two points', () => {
    expect(arcPath([0, 0], [100, 0])).toBe('M0,0 Q50,-18 100,0');
  });
  it('draws nothing for a read in the reader’s own spot', () => {
    expect(arcPath([10, 10], [11, 11])).toBeNull();
  });
});

describe('layoutLens (#130)', () => {
  it('places origins and rings through the projection, growing with activity', () => {
    const l = layoutLens({ ...empty, origins: [origin('bern', 47, 7, 3)], local: [read(1, 'bern'), read(1, null, SWISS_NODE, 2)] }, project);
    expect(l.origins).toEqual([{ key: 'bern', city: 'bern', x: 20, y: 10, r: 4.5, label: true, lx: 27.5, ly: 33.5 }]);
    expect(l.rings).toEqual([{ id: 'travelmemo:1', site: 'travelmemo', post: 1, x: 30, y: 20, r: 7 }]);
  });
  it('draws an arc only from a known origin', () => {
    const l = layoutLens({ ...empty, origins: [origin('bern', 47, 7)], local: [read(1, 'bern'), read(2, null)] }, project);
    expect(l.arcs.map((a) => a.id)).toEqual(['travelmemo:1:bern']);
  });
  it('puts a city label below its dot when above it would cross the top edge (#178)', () => {
    // Thayngen in the Swiss-only frame projects to about y=17.6; Bern sits well below the edge.
    const at: Project = (lat) => (lat > 47.7 ? [300, 17.6] : [250, 120]);
    const l = layoutLens({ ...empty, origins: [origin('thayngen', 47.75, 8.7, 5), origin('bern', 46.95, 7.45, 5)] }, at);
    const [north, bern] = l.origins;
    expect(north.ly - CITY_FONT).toBeGreaterThanOrEqual(0); // the whole label is inside
    expect(north.ly).toBeGreaterThan(north.y); // below the dot
    expect(bern.ly).toBeLessThan(bern.y); // above, as always
  });
  it('labels only the busiest origins', () => {
    const origins = Array.from({ length: MAX_LABELS + 2 }, (_, i) => origin(`c${i}`, 46 + i * 0.1, 7, i + 1));
    const l = layoutLens({ ...empty, origins }, project);
    expect(l.origins.filter((o) => o.label).map((o) => o.key)).toEqual(['c2', 'c3', 'c4', 'c5']);
  });
  it('puts each country abroad on the ring in its map direction, arcs ending there', () => {
    const abroad = [
      { country: 'places/norway', reads: [read(2, 'bern', 'places/norway', 2, 'travelmemo', 60, 10)], n: 2 },
      { country: 'places/japan', reads: [read(3, 'bern', 'places/japan', 1, 'reisememo', 36, 139)], n: 1 },
    ];
    const l = layoutLens({ ...empty, origins: [origin('bern', 47, 7)], abroad }, project);
    const [norway, japan] = l.abroad;
    expect(norway.y).toBeLessThan(RING_FRAME.rim.cy - RING_FRAME.rim.ry * 0.9); // north: top of the ring
    expect(norway.anchor).toBe('middle');
    expect(japan.x).toBeGreaterThan(RING_FRAME.rim.cx + RING_FRAME.rim.rx * 0.9); // east: right of the ring
    expect(japan.anchor).toBe('start');
    expect(l.arcs.map((a) => a.b)).toEqual([
      [norway.x, norway.y],
      [japan.x, japan.y],
    ]);
  });
  it('keeps the busiest countries on the ring and counts the rest', () => {
    const abroad = Array.from({ length: MAX_ABROAD + 3 }, (_, i) => ({ country: `places/c${i}`, reads: [read(10 + i, null, `places/c${i}`, 1, 'travelmemo', 0, i * 30)], n: 1 }));
    const l = layoutLens({ ...empty, abroad }, project);
    expect(l.abroad).toHaveLength(MAX_ABROAD);
    expect(l.more).toBe(3);
  });
  it('skips points the projection cannot place', () => {
    const l = layoutLens({ ...empty, origins: [origin('x', 0, 0)], local: [read(1, 'x')] }, () => null);
    expect(l).toEqual({ origins: [], rings: [], arcs: [], abroad: [], more: 0 });
  });
});

describe('mapBearing', () => {
  it('reads directions as on a flat world map', () => {
    expect(mapBearing(60, 8.2)).toBeCloseTo(0, 5); // due north
    expect(mapBearing(40, 8.2)).toBeCloseTo(180, 5); // due south
    expect(mapBearing(35.7, 139.7)).toBeGreaterThan(80); // Tokyo: east, a little south
    expect(mapBearing(35.7, 139.7)).toBeLessThan(100);
    expect(mapBearing(40.7, -74)).toBeGreaterThan(260); // New York: west
    expect(mapBearing(40.7, -74)).toBeLessThan(280);
  });
  it('takes the short way round', () => {
    expect(mapBearing(-41, 174.8)).toBeLessThan(180); // Wellington: east, not west
  });
});

describe('spreadAngles', () => {
  const gaps = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    return s.map((a, i) => (i === s.length - 1 ? s[0] + 360 - a : s[i + 1] - a));
  };
  it('leaves well-spaced angles alone', () => {
    expect(spreadAngles([0, 90, 200])).toEqual([0, 90, 200]);
  });
  it('pushes crowded neighbours apart symmetrically, keeping their order', () => {
    const [a, b] = spreadAngles([100, 104]);
    expect(b - a).toBeCloseTo(MIN_GAP_DEG, 3);
    expect((a + b) / 2).toBeCloseTo(102, 3);
  });
  it('works across north (0/360)', () => {
    const out = spreadAngles([355, 3]);
    expect(Math.min(...gaps(out))).toBeCloseTo(MIN_GAP_DEG, 3);
  });
  it('separates a full ring of countries pointing the same way', () => {
    const out = spreadAngles(Array.from({ length: MAX_ABROAD }, () => 90));
    expect(Math.min(...gaps(out))).toBeGreaterThan(MIN_GAP_DEG - 0.1);
  });
});

describe('lensFrame (#167)', () => {
  const area = ([[l, t], [r, b]]: [[number, number], [number, number]]) => (r - l) * (b - t);
  it('fills the inset with the map when no country abroad is shown', () => {
    expect(lensFrame({ abroad: [] })).toBe(CLOSE_FRAME);
    expect(area(CLOSE_FRAME.map)).toBeGreaterThan(2.5 * area(RING_FRAME.map));
    const [[l, t], [r, b]] = CLOSE_FRAME.map;
    expect(l).toBeGreaterThanOrEqual(0);
    expect(t).toBeGreaterThanOrEqual(0);
    expect(r).toBeLessThanOrEqual(LENS_W);
    expect(b).toBeLessThanOrEqual(LENS_H);
  });
  it('keeps the map inside the ring, with room for labels beside and below it', () => {
    expect(lensFrame({ abroad: [{} as never] })).toBe(RING_FRAME);
    const { map, rim } = RING_FRAME;
    // Edge midpoints of the map box lie inside the ring.
    for (const [x, y] of [[map[0][0], rim.cy], [map[1][0], rim.cy], [rim.cx, map[0][1]], [rim.cx, map[1][1]]])
      expect(((x - rim.cx) / rim.rx) ** 2 + ((y - rim.cy) / rim.ry) ** 2).toBeLessThan(1);
    // An east or west label as long as "United Arab Emirates" (about 125 units) and one
    // hanging below still fit the viewBox.
    expect(rim.cx + rim.rx + LABEL_GAP + 4 + 125).toBeLessThanOrEqual(LENS_W);
    expect(rim.cy + rim.ry + LABEL_GAP + 4 + 10).toBeLessThanOrEqual(LENS_H);
  });
});
