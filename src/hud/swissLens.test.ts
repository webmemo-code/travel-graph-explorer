import { describe, expect, it } from 'vitest';
import { SWISS_LEAVING, SWISS_NODE, destinationPlace, destinationResolver, swissEligible, swissLens, swissStatus, type Destination, type ResolveDestination } from './swissLens';
import type { LiveBySite, LiveReader, LiveSnapshot } from '../data/live';

const snap = (readers: LiveReader[], readers_status: LiveSnapshot['readers_status'] = 'ok'): LiveSnapshot => ({
  generated: '',
  window_minutes: 30,
  readers_status,
  readers,
  bots: [],
});
const ch = (city: string, post: number | null): LiveReader => ({ country: 'CH', city, post });

const CITIES: Record<string, [number, number]> = { bern: [46.95, 7.45], zurich: [47.37, 8.54] };
const cityAt = (c: string) => CITIES[c.toLowerCase().replace('ü', 'u')] ?? null;

const LUCERNE: Destination = { lat: 47.05, lon: 8.31, country: SWISS_NODE };
const OSLO: Destination = { lat: 59.9, lon: 10.75, country: 'places/norway' };
const TOKYO: Destination = { lat: 35.7, lon: 139.7, country: 'places/japan' };
const resolve: ResolveDestination = (_site, post) => ({ 1: LUCERNE, 2: OSLO, 3: TOKYO })[post] ?? null;

describe('swissEligible (#130)', () => {
  const both = (en: LiveReader[], de: LiveReader[]): LiveBySite => ({ travelmemo: snap(en), reisememo: snap(de) });

  it('offers the lens when every row of both blogs is Swiss', () => {
    expect(swissEligible(both([ch('Bern', 1)], [ch('', null)]), 'both')).toBe(true);
  });
  it('counts unmatched and non-article rows: one foreign homepage view blocks it', () => {
    expect(swissEligible(both([ch('Bern', 1)], [{ country: 'DE', city: '', post: null }]), 'both')).toBe(false);
  });
  it('blocks unknown-country rows', () => {
    expect(swissEligible(both([ch('Bern', 1)], [{ country: 'ZZ', city: '', post: 1 }]), 'both')).toBe(false);
  });
  it('needs at least one reader row', () => {
    expect(swissEligible(both([], []), 'both')).toBe(false);
  });
  it('needs every blog in scope to deliver reader data', () => {
    expect(swissEligible({ travelmemo: snap([ch('Bern', 1)]) }, 'both')).toBe(false);
    expect(swissEligible({ travelmemo: snap([ch('Bern', 1)]), reisememo: snap([], 'error') }, 'both')).toBe(false);
    expect(swissEligible(null, 'both')).toBe(false);
  });
  it('follows the blog filter', () => {
    const data = both([ch('Bern', 1)], [{ country: 'US', city: 'Austin', post: 2 }]);
    expect(swissEligible(data, 'travelmemo')).toBe(true);
    expect(swissEligible(data, 'reisememo')).toBe(false);
    expect(swissEligible({ travelmemo: snap([ch('Bern', 1)]), reisememo: snap([], 'error') }, 'travelmemo')).toBe(true);
  });
  it('ignores AI agents from abroad', () => {
    const s = { ...snap([ch('Bern', 1)]), bots: [{ bot: 'gptbot', route: 'okf', kind: 'post' as const, seconds_ago: 5, country: 'US' }] };
    expect(swissEligible({ travelmemo: s }, 'travelmemo')).toBe(true);
  });
});

describe('swissStatus: why the lens applies or not (Codex on #131)', () => {
  const one = (readers: LiveReader[], status: LiveSnapshot['readers_status'] = 'ok'): LiveBySite => ({ travelmemo: snap(readers, status) });
  it('says swiss only when every row is CH', () => {
    expect(swissStatus(one([ch('Bern', 1), ch('', null)]), 'travelmemo')).toBe('swiss');
  });
  it('names a missing or failed feed', () => {
    expect(swissStatus(null, 'both')).toBe('no-feed');
    expect(swissStatus({}, 'travelmemo')).toBe('no-feed');
    expect(swissStatus(one([ch('Bern', 1)], 'error'), 'travelmemo')).toBe('no-feed');
    expect(swissStatus(one([ch('Bern', 1)]), 'both')).toBe('no-feed'); // the other blog is missing
  });
  it('names an empty window, also after switching to an empty blog', () => {
    expect(swissStatus(one([]), 'travelmemo')).toBe('empty');
    expect(swissStatus({ travelmemo: snap([ch('Bern', 1)]), reisememo: snap([]) }, 'reisememo')).toBe('empty');
  });
  it('names an unknown country instead of claiming foreign readers', () => {
    expect(swissStatus(one([ch('Bern', 1), { country: 'ZZ', city: '', post: 1 }]), 'travelmemo')).toBe('unknown');
    expect(swissStatus(one([ch('Bern', 1), { country: '', city: '', post: 1 }]), 'travelmemo')).toBe('unknown');
  });
  it('prefers foreign over unknown when both are present', () => {
    expect(swissStatus(one([{ country: 'ZZ', city: '', post: 1 }, { country: 'de', city: '', post: 1 }]), 'travelmemo')).toBe('foreign');
  });
  it('has a message for every reason the lens can close', () => {
    for (const k of ['foreign', 'unknown', 'empty', 'no-feed'] as const) expect(SWISS_LEAVING[k]).toBeTruthy();
    expect(SWISS_LEAVING.empty).not.toMatch(/outside/);
  });
});

describe('swissLens (#130)', () => {
  it('splits local and abroad reads, grouping abroad by country', () => {
    const data: LiveBySite = {
      travelmemo: snap([ch('Bern', 1), ch('Zürich', 2), ch('Bern', 2)]),
      reisememo: snap([ch('Zurich', 3)]),
    };
    const lens = swissLens(data, 'both', resolve, cityAt);
    expect(lens.eligible).toBe(true);
    expect(lens.local).toEqual([{ site: 'travelmemo', post: 1, from: 'bern', to: LUCERNE, n: 1 }]);
    expect(lens.abroad.map((g) => [g.country, g.n])).toEqual([
      ['places/norway', 2],
      ['places/japan', 1],
    ]);
    expect(lens.unknownOrigin).toBe(0);
    expect(lens.unmapped).toBe(0);
  });
  it('folds Zürich and Zurich into one origin and counts its rows', () => {
    const lens = swissLens({ travelmemo: snap([ch('Zürich', 1)]), reisememo: snap([ch('Zurich', 1)]) }, 'both', resolve, cityAt);
    expect(lens.origins).toEqual([{ key: 'zurich', city: 'Zürich', lat: 47.37, lon: 8.54, n: 2 }]);
  });
  it('merges rows of one origin and article into one weighted arc', () => {
    const lens = swissLens({ travelmemo: snap([ch('Bern', 1), ch('Bern', 1)]) }, 'travelmemo', resolve, cityAt);
    expect(lens.local).toHaveLength(1);
    expect(lens.local[0].n).toBe(2);
  });
  it('counts unknown cities instead of guessing a point, keeping their read', () => {
    const lens = swissLens({ travelmemo: snap([ch('', 1), ch('Atlantis', 2)]) }, 'travelmemo', resolve, cityAt);
    expect(lens.origins).toEqual([]);
    expect(lens.unknownOrigin).toBe(2);
    expect(lens.local[0].from).toBeNull();
    expect(lens.abroad[0].reads[0].from).toBeNull();
  });
  it('counts homepage, archive and unplaceable rows as unmapped, keeping their origin', () => {
    const lens = swissLens({ travelmemo: snap([ch('Bern', null), ch('Bern', 99)]) }, 'travelmemo', resolve, cityAt);
    expect(lens.unmapped).toBe(2);
    expect(lens.origins[0].n).toBe(2);
    expect(lens.local).toEqual([]);
  });
  it('is not eligible on a mixed feed and leaves the foreign rows out', () => {
    const lens = swissLens({ travelmemo: snap([ch('Bern', 1), { country: 'DE', city: 'Hamburg', post: 2 }]) }, 'travelmemo', resolve, cityAt);
    expect(lens.eligible).toBe(false);
    expect(lens.abroad).toEqual([]);
    expect(lens.origins.map((o) => o.key)).toEqual(['bern']);
  });
  it('reads only the blog in scope', () => {
    const data: LiveBySite = { travelmemo: snap([ch('Bern', 1)]), reisememo: snap([ch('Zurich', 3)]) };
    const lens = swissLens(data, 'reisememo', resolve, cityAt);
    expect(lens.local).toEqual([]);
    expect(lens.abroad.map((g) => g.country)).toEqual(['places/japan']);
  });
});

describe('destinationPlace (#186)', () => {
  const node = (key: string, type: string, depth: number, en: string, de: string, geo?: { lat: number; lon: number }) =>
    ({ key, id: key, class: 'places', type, label: { en, de }, depth, geo, sites: {} }) as unknown as import('../data/types').GraphNode;
  const nodes = new Map(
    [
      node('places/switzerland', 'Country', 1, 'Switzerland', 'Schweiz'),
      node('places/alps', 'TouristDestination', 1, 'Alps', 'Alpen'),
      node('places/wallis', 'AdministrativeArea', 2, 'Valais', 'Wallis'),
      node('places/zermatt', 'TouristDestination', 3, 'Zermatt', 'Zermatt', { lat: 46.02, lon: 7.75 }),
      node('places/matterhorn', 'Mountain', 3, 'Matterhorn', 'Matterhorn', { lat: 45.98, lon: 7.66 }),
      node('places/norway', 'Country', 1, 'Norway', 'Norwegen'),
      node('places/bern', 'AdministrativeArea', 2, 'Bern', 'Bern'),
      node('places/gstaad', 'TouristDestination', 4, 'Gstaad', 'Gstaad', { lat: 46.5, lon: 7.3 }),
      node('places/emmental', 'TouristDestination', 3, 'Emmental', 'Emmental'),
    ].map((n) => [n.key, n]),
  );
  const tree = {
    parent: new Map([
      ['places/wallis', 'places/switzerland'],
      ['places/zermatt', 'places/wallis'],
      ['places/matterhorn', 'places/wallis'],
      ['places/bern', 'places/switzerland'],
      ['places/gstaad', 'places/bern'],
      ['places/emmental', 'places/bern'],
    ]),
  } as unknown as import('../data/model').PlaceTree;
  const post = (site: 'travelmemo' | 'reisememo', entities: string[]) => ({ site, id: 1, url: '', entities, cluster: '', perf: 'none' }) as unknown as import('../data/types').GraphPost;

  it('takes the deepest place, the nearest one on a tie (Fluhalp: Zermatt, not the Matterhorn)', () => {
    const p = post('reisememo', ['places/alps', 'places/matterhorn', 'places/switzerland', 'places/wallis', 'places/zermatt']);
    expect(destinationPlace(p, nodes, tree, 'places/switzerland', [46.01, 7.81])?.name).toBe('Zermatt');
  });
  it('speaks the article’s language', () => {
    expect(destinationPlace(post('reisememo', ['places/wallis']), nodes, tree, 'places/switzerland', [46, 7.5])).toEqual({ key: 'places/wallis', name: 'Wallis', geo: null });
    expect(destinationPlace(post('travelmemo', ['places/wallis']), nodes, tree, 'places/switzerland', [46, 7.5])?.name).toBe('Valais');
  });
  describe('destinationResolver: the ring sits where its name says (Codex on #188)', () => {
    // Switzerland as a box, clockwise as d3-geo wants an exterior ring.
    const ch = { type: 'Feature', properties: { name: 'Switzerland' }, geometry: { type: 'Polygon', coordinates: [[[5.9, 45.8], [5.9, 47.8], [10.5, 47.8], [10.5, 45.8], [5.9, 45.8]]] } };
    const atlas = { features: [ch], byNode: new Map([['places/switzerland', ch]]), landShare: new Map(), coast: null } as unknown as import('../data/atlas').Atlas;
    const arnensee = (site: 'travelmemo' | 'reisememo', id: number, geo: { lat: number; lon: number } | null, entities: string[]) =>
      ({ ...post(site, entities), id, geo }) as unknown as import('../data/types').GraphPost;
    const posts = new Map(
      [
        arnensee('travelmemo', 13292, null, ['places/alps', 'places/bern', 'places/gstaad', 'places/switzerland']),
        arnensee('reisememo', 16503, { lat: 46.44, lon: 7.24 }, ['places/bern', 'places/gstaad', 'places/switzerland']),
        arnensee('travelmemo', 7, null, ['places/bern', 'places/emmental', 'places/switzerland']),
        arnensee('travelmemo', 8, null, ['places/switzerland']),
      ].map((p) => [`post:${p.site}:${p.id}`, p]),
    );
    const resolve = destinationResolver(posts, nodes, tree, atlas);

    it('keeps the photo point when the article has one (Reisememo Arnensee)', () => {
      expect(resolve('reisememo', 16503)).toEqual({ lat: 46.44, lon: 7.24, country: SWISS_NODE, place: { key: 'places/gstaad', name: 'Gstaad' } });
    });
    it('goes to the named place without a photo point (Travelmemo Arnensee), not the country centre', () => {
      expect(resolve('travelmemo', 13292)).toEqual({ lat: 46.5, lon: 7.3, country: SWISS_NODE, place: { key: 'places/gstaad', name: 'Gstaad' } });
    });
    it('sits at the country centre unnamed when neither has coordinates', () => {
      for (const id of [7, 8]) {
        const d = resolve('travelmemo', id)!;
        expect(d.place).toBeNull();
        expect(d.lat).toBeCloseTo(46.8, 0);
      }
    });
  });

  it('is null when nothing finer than the country lies inside it', () => {
    expect(destinationPlace(post('travelmemo', ['places/alps', 'places/switzerland', 'places/norway']), nodes, tree, 'places/switzerland', [46, 8])).toBeNull();
  });
});
