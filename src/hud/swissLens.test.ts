import { describe, expect, it } from 'vitest';
import { SWISS_LEAVING, SWISS_NODE, swissEligible, swissLens, swissStatus, type Destination, type ResolveDestination } from './swissLens';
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
