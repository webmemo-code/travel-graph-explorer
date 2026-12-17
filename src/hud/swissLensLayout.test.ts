import { describe, expect, it } from 'vitest';
import { CITY_FONT, MAX_ABROAD, MAX_LABELS, MIN_GAP_DEG, RING_FRAME, CLOSE_FRAME, LABEL_GAP, LENS_H, LENS_W, lensFrame, arcPath, layoutLens, mapBearing, pressesRing, ringText, ringsAt, spreadAngles, textBox, type Project } from './swissLensLayout';
import { SWISS_NODE, type Read, type SwissLens } from './swissLens';

// A flat test projection: 10 px per degree from 45N 5E.
const project: Project = (lat, lon) => [(lon - 5) * 10, (48 - lat) * 10];

const empty: SwissLens = { eligible: true, origins: [], local: [], abroad: [], unknownOrigin: 0, unmapped: 0 };
const origin = (key: string, lat: number, lon: number, n = 1) => ({ key, city: key, lat, lon, n });
const read = (post: number, from: string | null, country = SWISS_NODE, n = 1, site: Read['site'] = 'travelmemo', lat = 46, lon = 8, place?: string): Read => ({
  site,
  post,
  from,
  to: { lat, lon, country, place: place ? { key: `places/${place.toLowerCase()}`, name: place } : null },
  n,
});

describe('destination names (#186)', () => {
  const spot: Project = (lat) => (lat > 46.5 ? [300, 100] : [300, 200]);
  it('names a ring right of it when there is room', () => {
    const l = layoutLens({ ...empty, local: [read(1, null, SWISS_NODE, 1, 'reisememo', 46, 7.8, 'Zermatt')] }, spot);
    const [z] = l.rings;
    expect(z.place).toBe('Zermatt');
    expect(z.anchor).toBe('start');
    expect(z.lx).toBeGreaterThan(z.x);
  });
  it('leaves a ring without a place unnamed', () => {
    expect(layoutLens({ ...empty, local: [read(1, null)] }, spot).rings[0].place).toBeNull();
  });
  it('moves the name off a city label it would cover', () => {
    // A city dot just left of the ring: its label runs right, across the ring's right slot.
    const at: Project = (lat) => (lat > 46.5 ? [270, 222] : [300, 200]);
    const l = layoutLens({ ...empty, origins: [origin('Interlaken', 47, 7)], local: [read(1, null, SWISS_NODE, 1, 'reisememo', 46, 7, 'Gstaad')] }, at);
    const [o] = l.origins;
    const [g] = l.rings;
    expect(g.place).toBe('Gstaad');
    const city = textBox(o.lx, o.ly, o.city, 'start');
    const name = textBox(g.lx, g.ly, g.place!, g.anchor);
    expect(city[0] < name[2] && name[0] < city[2] && city[1] < name[3] && name[1] < city[3]).toBe(false);
  });
  it('names a place once, at its busiest ring, and keeps names inside the inset', () => {
    const edge: Project = (lat) => (lat > 46.5 ? [LENS_W - 10, 150] : [LENS_W - 10, 250]);
    const l = layoutLens(
      { ...empty, local: [read(1, null, SWISS_NODE, 1, 'reisememo', 46, 7, 'Zermatt'), read(2, null, SWISS_NODE, 3, 'reisememo', 47, 7, 'Zermatt')] },
      edge,
    );
    const named = l.rings.filter((r) => r.place);
    expect(named.map((r) => r.post)).toEqual([2]);
    const b = textBox(named[0].lx, named[0].ly, 'Zermatt', named[0].anchor);
    expect(b[2]).toBeLessThanOrEqual(LENS_W);
  });
});

describe('destination names: duplicates (#186)', () => {
  it('leaves a place unnamed when a labelled reader city already says it (Zurich read in Zürich)', () => {
    const at: Project = (lat) => (lat > 46.5 ? [300, 100] : [400, 200]);
    const l = layoutLens({ ...empty, origins: [origin('Zürich', 47, 8.5)], local: [read(1, 'Zürich', SWISS_NODE, 1, 'travelmemo', 46, 8.5, 'Zurich')] }, at);
    expect(l.rings[0].place).toBeNull();
  });
  it('keeps names clear of the country labels on the ring', () => {
    const abroad = [{ country: 'places/philippines', reads: [read(2, null, 'places/philippines', 1, 'travelmemo', 13, 122)], n: 1 }];
    const base = layoutLens({ ...empty, abroad }, project);
    const [m] = base.abroad;
    // A Swiss ring just inside the Philippines mark: its right slot would run into the label.
    const at: Project = (lat) => (lat > 40 ? [m.x - 30, m.ly - 4] : project(lat, 0));
    const l = layoutLens({ ...empty, abroad, local: [read(1, null, SWISS_NODE, 1, 'travelmemo', 46, 8, 'Lucerne')] }, at);
    const [r] = l.rings;
    const label = textBox(m.lx, m.ly, 'philippines', m.anchor);
    if (r.place) {
      const b = textBox(r.lx, r.ly, r.place, r.anchor);
      expect(label[0] < b[2] && b[0] < label[2] && label[1] < b[3] && b[1] < label[3]).toBe(false);
    }
  });
});

describe('unnamed rings stay reachable (#189)', () => {
  it('keeps the place name on a ring past the label cap', () => {
    // MAX_LABELS + 1 places far apart: the quietest goes unlabelled but keeps its name.
    const places = Array.from({ length: MAX_LABELS + 1 }, (_, i) => `P${i}`);
    const at: Project = (lat) => [60 + (lat - 46) * 1000, 150];
    const local = places.map((p, i) => read(i + 1, null, SWISS_NODE, MAX_LABELS + 1 - i, 'reisememo', 46 + i * 0.1, 7, p));
    const l = layoutLens({ ...empty, local }, at);
    const last = l.rings.find((r) => r.post === MAX_LABELS + 1)!;
    expect(last.place).toBeNull();
    expect(last.name).toBe(`P${MAX_LABELS}`);
    expect(l.rings.every((r) => r.name)).toBe(true);
  });
  it('reads place and title together, or what is known', () => {
    expect(ringText('Gstaad', 'Arnensee hike')).toBe('Gstaad · Arnensee hike');
    expect(ringText(null, 'Arnensee hike')).toBe('Arnensee hike');
    expect(ringText('Gstaad', null)).toBe('Gstaad · Article');
  });
});

describe('rings on one spot and keys (Codex on #190)', () => {
  it('lists both language versions of an article on one spot, whichever ring was tapped', () => {
    // Travelmemo 12370 and Reisememo 15242 (Fluhalp) resolve to the same point.
    const at: Project = () => [300, 200];
    const l = layoutLens(
      { ...empty, local: [read(12370, null, SWISS_NODE, 1, 'travelmemo', 46, 7.8, 'Zermatt'), read(15242, null, SWISS_NODE, 1, 'reisememo', 46, 7.8, 'Zermatt')] },
      at,
    );
    for (const r of l.rings) expect(ringsAt(l.rings, r.id).map((x) => x.post).sort()).toEqual([12370, 15242]);
    expect(ringsAt(l.rings, l.rings[1].id)[0].id).toBe(l.rings[1].id); // the picked one first
  });
  it('keeps rings apart that are not on one spot, and nothing for no pick', () => {
    const rings = [
      { id: 'a', x: 0, y: 0 },
      { id: 'b', x: 30, y: 0 },
    ];
    expect(ringsAt(rings, 'a').map((r) => r.id)).toEqual(['a']);
    expect(ringsAt(rings, null)).toEqual([]);
  });
  it('presses on Enter and Space only', () => {
    expect(['Enter', ' ', 'Tab', 'Escape', 'a'].map(pressesRing)).toEqual([true, true, false, false, false]);
  });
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
    expect(l.rings).toEqual([{ id: 'travelmemo:1', site: 'travelmemo', post: 1, x: 30, y: 20, r: 7, name: null, place: null, lx: 0, ly: 0, anchor: 'start' }]);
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
