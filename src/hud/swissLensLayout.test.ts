import { describe, expect, it } from 'vitest';
import { LENS_H, MAP_W, MAX_LABELS, MAX_ROWS, ROW_H, arcPath, layoutLens, type Project } from './swissLensLayout';
import { SWISS_NODE, type Read, type SwissLens } from './swissLens';

// A flat test projection: 10 px per degree from 45N 5E.
const project: Project = (lat, lon) => [(lon - 5) * 10, (48 - lat) * 10];

const empty: SwissLens = { eligible: true, origins: [], local: [], abroad: [], unknownOrigin: 0, unmapped: 0 };
const origin = (key: string, lat: number, lon: number, n = 1) => ({ key, city: key, lat, lon, n });
const read = (post: number, from: string | null, country = SWISS_NODE, n = 1, site: Read['site'] = 'travelmemo'): Read => ({
  site,
  post,
  from,
  to: { lat: 46, lon: 8, country },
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
    expect(l.origins).toEqual([{ key: 'bern', city: 'bern', x: 20, y: 10, r: 4.5, label: true }]);
    expect(l.rings).toEqual([{ id: 'travelmemo:1', site: 'travelmemo', post: 1, x: 30, y: 20, r: 7 }]);
  });
  it('draws an arc only from a known origin', () => {
    const l = layoutLens({ ...empty, origins: [origin('bern', 47, 7)], local: [read(1, 'bern'), read(2, null)] }, project);
    expect(l.arcs.map((a) => a.id)).toEqual(['travelmemo:1:bern']);
  });
  it('labels only the busiest origins', () => {
    const origins = Array.from({ length: MAX_LABELS + 2 }, (_, i) => origin(`c${i}`, 46 + i * 0.1, 7, i + 1));
    const l = layoutLens({ ...empty, origins }, project);
    expect(l.origins.filter((o) => o.label).map((o) => o.key)).toEqual(['c2', 'c3', 'c4', 'c5']);
  });
  it('stacks abroad rows centred, with arcs ending at the column', () => {
    const abroad = [
      { country: 'places/norway', reads: [read(2, 'bern', 'places/norway', 2)], n: 2 },
      { country: 'places/japan', reads: [read(3, 'bern', 'places/japan', 1, 'reisememo')], n: 1 },
    ];
    const l = layoutLens({ ...empty, origins: [origin('bern', 47, 7)], abroad }, project);
    const top = (LENS_H - 2 * ROW_H) / 2 + ROW_H / 2;
    expect(l.rows).toEqual([
      { country: 'places/norway', more: 0, y: top, n: { travelmemo: 2, reisememo: 0 } },
      { country: 'places/japan', more: 0, y: top + ROW_H, n: { travelmemo: 0, reisememo: 1 } },
    ]);
    expect(l.arcs.map((a) => a.d.split(' ').at(-1))).toEqual([`${MAP_W + 6},${top}`, `${MAP_W + 6},${top + ROW_H}`]);
  });
  it('merges countries beyond the row cap into one “more” row', () => {
    const abroad = Array.from({ length: MAX_ROWS + 2 }, (_, i) => ({ country: `places/c${i}`, reads: [read(10 + i, null, `places/c${i}`)], n: 1 }));
    const l = layoutLens({ ...empty, abroad }, project);
    expect(l.rows).toHaveLength(MAX_ROWS);
    expect(l.rows.at(-1)).toMatchObject({ country: null, more: 3, n: { travelmemo: 3, reisememo: 0 } });
  });
  it('skips points the projection cannot place', () => {
    const l = layoutLens({ ...empty, origins: [origin('x', 0, 0)], local: [read(1, 'x')] }, () => null);
    expect(l).toEqual({ origins: [], rings: [], arcs: [], rows: [] });
  });
});
