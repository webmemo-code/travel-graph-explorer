import { describe, expect, it } from 'vitest';
import { byFirstSeen, observeReaders, readerIds, readerRowId, type FirstSeen, type ReadingRow } from './derive';
import { nextFollow } from './follow';
import type { LiveBySite, LiveSnapshot } from '../data/live';
import type { SiteKey } from '../data/types';

// Reading list newest observed first (#147).
const row = (id: string, site: SiteKey = 'travelmemo'): ReadingRow => ({ id, kind: 'reader', site, who: id, what: '', pick: null });
const rows = (ids: string[], site: SiteKey = 'travelmemo') => ids.map((id) => row(id, site));
const order = (list: ReadingRow[], seen: FirstSeen) => byFirstSeen(list, seen).map((r) => r.id);

/** Runs polls through observeReaders; each poll lists each blog's ids, or omits a blog. */
const run = (...polls: Partial<Record<SiteKey, string[]>>[]) => polls.reduce<FirstSeen>((seen, ids, i) => observeReaders(seen, ids, i + 1), new Map());

describe('reading list newest observed first (#147)', () => {
  it('lists rows first seen in a later poll on top', () => {
    const seen = run({ travelmemo: ['a', 'b'] }, { travelmemo: ['a', 'b', 'c'] });
    expect(order(rows(['a', 'b', 'c']), seen)).toEqual(['c', 'a', 'b']);
  });

  it('keeps the order when a poll only reverses the same rows', () => {
    const seen = run({ travelmemo: ['a', 'b', 'c'] }, { travelmemo: ['c', 'b', 'a'] });
    expect(order(rows(['c', 'b', 'a']), seen)).toEqual(['a', 'b', 'c']);
  });

  it('keeps the first poll in feed order', () => {
    const seen = run({ travelmemo: ['b', 'a'] });
    expect(order(rows(['b', 'a']), seen)).toEqual(['b', 'a']);
  });

  it('moves a row that leaves and comes back to the top', () => {
    const seen = run({ travelmemo: ['a', 'b'] }, { travelmemo: ['b'] }, { travelmemo: ['a', 'b'] });
    expect(order(rows(['a', 'b']), seen)).toEqual(['a', 'b']);
    expect(seen.get('a')!.poll).toBe(3);
  });

  it('keeps both blogs whatever the filter shows', () => {
    const seen = run({ travelmemo: ['t1'], reisememo: ['r1'] }, { travelmemo: ['t1', 't2'], reisememo: ['r1'] });
    expect(order(rows(['r1'], 'reisememo'), seen)).toEqual(['r1']);
    expect(order([...rows(['t1', 't2']), ...rows(['r1'], 'reisememo')], seen)).toEqual(['t2', 't1', 'r1']);
  });

  it('keeps the combined order when the blogs answer in the other order (Codex on #148)', () => {
    const t = rows(['t1', 't2']);
    const r = rows(['r1', 'r2'], 'reisememo');
    const first = run({ travelmemo: ['t1', 't2'], reisememo: ['r1', 'r2'] });
    expect(order([...t, ...r], first)).toEqual(['t1', 't2', 'r1', 'r2']);
    const second = observeReaders(first, { reisememo: ['r1', 'r2'], travelmemo: ['t1', 't2'] }, 2);
    expect(order([...r, ...t], second)).toEqual(['t1', 't2', 'r1', 'r2']);
  });

  it('keeps a blog whose readers are missing this poll, and clears it on a good empty poll', () => {
    const kept = run({ travelmemo: ['t1'], reisememo: ['r1'] }, { travelmemo: ['t1'] });
    expect(kept.get('r1')).toEqual({ site: 'reisememo', poll: 1, pos: 1 });
    const cleared = observeReaders(kept, { travelmemo: ['t1'], reisememo: [] }, 3);
    expect(cleared.has('r1')).toBe(false);
  });

  it('leaves Follow its feed order: the list sorts a copy', () => {
    const feed = rows(['old', 'new']);
    const seen = run({ travelmemo: ['old'] }, { travelmemo: ['old', 'new'] });
    expect(order(feed, seen)).toEqual(['new', 'old']);
    expect(feed.map((r) => r.id)).toEqual(['old', 'new']);
    const base = new Map([['travelmemo' as SiteKey, new Set(['old'])]]);
    expect(nextFollow(base, feed, [], ['travelmemo']).row?.id).toBe('new');
  });
});

describe('readerIds (#147)', () => {
  const snap = (readers: LiveSnapshot['readers'], readers_status: LiveSnapshot['readers_status'] = 'ok') =>
    ({ generated: '', window_minutes: 30, readers_status, readers, bots: [] }) as LiveSnapshot;
  const r = (post: number | null) => ({ country: 'CH', city: 'Bern', post });

  it('lists resolvable rows of usable blogs and leaves out a blog in error', () => {
    const data: LiveBySite = { travelmemo: snap([r(1), r(null), r(9)]), reisememo: snap([r(2)], 'error') };
    const ids = readerIds(data, (_site, post) => post === 1);
    expect(ids).toEqual({ travelmemo: [readerRowId('travelmemo', r(1))] });
  });
});
