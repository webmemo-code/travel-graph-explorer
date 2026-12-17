import { describe, expect, it } from 'vitest';
import type { SiteKey } from '../data/types';
import type { ReadingRow } from './derive';
import { FOLLOW_DWELL_MS, FOLLOW_QUEUE_MAX, enqueue, followSwitch, headListed, mayFly, nextFollow, stillListed, visitorOf, type Baseline } from './follow';

const reader = (site: SiteKey, id: string): ReadingRow => ({ id: `r:${site}:${id}`, kind: 'reader', site, who: id, what: id, pick: id });
const bot = (site: SiteKey, id: string): ReadingRow => ({ id: `b:${site}:${id}`, kind: 'bot', site, who: id, what: id, pick: id });
const BOTH: SiteKey[] = ['travelmemo', 'reisememo'];

describe('nextFollow', () => {
  it('first poll: follows one row only, the freshest bot', () => {
    const { row, baseline } = nextFollow(null, [reader('travelmemo', 'a')], [bot('reisememo', 'x'), bot('travelmemo', 'y')], BOTH);
    expect(row?.id).toBe('b:reisememo:x');
    expect([...baseline.get('travelmemo')!]).toEqual(['r:travelmemo:a', 'b:travelmemo:y']);
  });

  it('first poll without bots: the first reader', () => {
    expect(nextFollow(null, [reader('travelmemo', 'a')], [], BOTH).row?.id).toBe('r:travelmemo:a');
  });

  it('rows already in the previous snapshot never trigger a flight', () => {
    const first = nextFollow(null, [reader('travelmemo', 'a')], [bot('travelmemo', 'x')], BOTH);
    expect(nextFollow(first.baseline, [reader('travelmemo', 'a')], [bot('travelmemo', 'x')], BOTH).row).toBeNull();
  });

  it('prefers a new reader over a fresher new bot', () => {
    const first = nextFollow(null, [], [], BOTH);
    const { row } = nextFollow(first.baseline, [reader('reisememo', 'b')], [bot('travelmemo', 'x')], BOTH);
    expect(row?.id).toBe('r:reisememo:b');
  });

  it('a row that left and came back counts as new again', () => {
    let b: Baseline = nextFollow(null, [reader('travelmemo', 'a')], [], BOTH).baseline;
    b = nextFollow(b, [], [], BOTH).baseline;
    expect(nextFollow(b, [reader('travelmemo', 'a')], [], BOTH).row?.id).toBe('r:travelmemo:a');
  });

  it('a failed fetch keeps that blog baseline, so recovery is no burst', () => {
    const rows = [reader('reisememo', 'a'), reader('reisememo', 'b')];
    const first = nextFollow(null, rows, [], BOTH);
    // reisememo failed: its rows vanish from the lists for one poll
    const failed = nextFollow(first.baseline, [], [], ['travelmemo']);
    expect(failed.row).toBeNull();
    expect(nextFollow(failed.baseline, rows, [], BOTH).row).toBeNull();
  });

  it('a blog seen for the first time counts nothing as new', () => {
    const first = nextFollow(null, [], [], ['travelmemo']);
    expect(nextFollow(first.baseline, [reader('reisememo', 'a')], [], BOTH).row).toBeNull();
  });
});

describe('a row that came in while the camera was busy', () => {
  // Poll 1 brings row a during a drag; poll 2 is unchanged (quiet feed). The
  // baseline already holds a, so only the pending row can still fly (#47 review).
  it('stays retryable after an unchanged poll while it is listed', () => {
    const rows = [reader('travelmemo', 'a')];
    const p1 = nextFollow(nextFollow(null, [], [], BOTH).baseline, rows, [], BOTH);
    expect(p1.row?.id).toBe('r:travelmemo:a');
    const pending = p1.row!.id; // followPair said 'busy'
    const p2 = nextFollow(p1.baseline, rows, [], BOTH);
    expect(p2.row).toBeNull();
    expect(stillListed(pending, rows, [])?.id).toBe('r:travelmemo:a');
  });

  it('is dropped once it leaves the lists', () => {
    expect(stillListed('r:travelmemo:a', [reader('travelmemo', 'b')], [])).toBeNull();
    expect(stillListed(null, [reader('travelmemo', 'b')], [])).toBeNull();
  });
});

describe('visitor light follows the camera row (#107)', () => {
  const prev: Baseline = new Map([['travelmemo', new Set<string>()]]);
  const mixed = (light: 'reader' | 'agent') => nextFollow(prev, [reader('travelmemo', 'a')], [bot('travelmemo', 'x')], ['travelmemo'], light);

  it('in a mixed poll, the kind that differs from the current light wins', () => {
    expect(visitorOf(mixed('reader').row!)).toBe('agent');
    expect(visitorOf(mixed('agent').row!)).toBe('reader');
  });

  it('a mixed poll, then the same agent alone: the agent already had its turn', () => {
    // Orange globe; a reader and an agent are new together: the agent lights the globe.
    const first = mixed('reader');
    expect(visitorOf(first.row!)).toBe('agent');
    // Next poll: only the same agent remains, not new, so nothing changes the light.
    expect(nextFollow(first.baseline, [], [bot('travelmemo', 'x')], ['travelmemo'], 'agent').row).toBeNull();
  });

  it('keeps answering mixed polls by alternating, so neither kind is starved', () => {
    let light: 'reader' | 'agent' = 'reader';
    let base: Baseline = prev;
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      const r = nextFollow(base, [reader('travelmemo', `a${i}`)], [bot('travelmemo', `x${i}`)], ['travelmemo'], light);
      light = visitorOf(r.row!);
      seen.push(light);
      base = r.baseline;
    }
    expect(seen).toEqual(['agent', 'reader', 'agent', 'reader']);
  });

  it('lights jade for an agent row, orange for a reader row', () => {
    expect(visitorOf(bot('travelmemo', 'x'))).toBe('agent');
    expect(visitorOf(reader('travelmemo', 'a'))).toBe('reader');
  });

  it('on the first poll, lights for the row picked: the freshest bot', () => {
    expect(visitorOf(nextFollow(null, [reader('travelmemo', 'a')], [bot('travelmemo', 'x')], ['travelmemo']).row!)).toBe('agent');
  });
});

describe('every new row gets its turn (#138)', () => {
  const prev: Baseline = new Map([['travelmemo', new Set<string>()]]);
  const ids = (rows: ReadingRow[]) => rows.map((r) => r.id);

  it('returns all new rows of a poll, not just the first', () => {
    const { rows } = nextFollow(prev, [reader('travelmemo', 'a'), reader('travelmemo', 'b')], [], ['travelmemo']);
    expect(ids(rows)).toEqual(['r:travelmemo:a', 'r:travelmemo:b']);
  });

  it('mixed kinds take turns, led by the kind that differs from the light', () => {
    const readers = [reader('travelmemo', 'a'), reader('travelmemo', 'b')];
    const bots = [bot('travelmemo', 'x')];
    expect(ids(nextFollow(prev, readers, bots, ['travelmemo'], 'reader').rows)).toEqual(['b:travelmemo:x', 'r:travelmemo:a', 'r:travelmemo:b']);
    expect(ids(nextFollow(prev, readers, bots, ['travelmemo'], 'agent').rows)).toEqual(['r:travelmemo:a', 'b:travelmemo:x', 'r:travelmemo:b']);
  });

  it('the first poll still queues one row only: no burst on load', () => {
    expect(nextFollow(null, [reader('travelmemo', 'a')], [bot('travelmemo', 'x'), bot('travelmemo', 'y')], ['travelmemo']).rows).toHaveLength(1);
  });

  it('enqueues in order without repeats, dropping the oldest past the cap', () => {
    expect(enqueue(['a'], ['b', 'a', 'c'])).toEqual(['a', 'b', 'c']);
    expect(enqueue(['a', 'b', 'c'], ['d', 'e'])).toEqual(['b', 'c', 'd', 'e']);
    // A burst bigger than the cap keeps its own first rows: they lead (the kind that differs from the light).
    expect(enqueue(['a'], ['b', 'c', 'd', 'e', 'f'])).toEqual(['b', 'c', 'd', 'e']);
    expect(FOLLOW_QUEUE_MAX).toBe(4);
  });

  it('drops waiting rows that left the lists before the cap, wherever they wait (Codex on #144)', () => {
    // [A, B, C, D] waiting; C and D left; E and F arrive: A and B keep their places.
    const listed = (id: string) => ['A', 'B', 'E', 'F'].includes(id);
    expect(enqueue(['A', 'B', 'C', 'D'], ['E', 'F'], listed)).toEqual(['A', 'B', 'E', 'F']);
  });

  it('skips queued rows that left the lists', () => {
    const listed = [reader('travelmemo', 'b')];
    const { row, queue } = headListed(['r:travelmemo:a', 'r:travelmemo:b', 'r:travelmemo:c'], listed, []);
    expect(row?.id).toBe('r:travelmemo:b');
    expect(queue).toEqual(['r:travelmemo:b', 'r:travelmemo:c']);
    expect(headListed(['r:travelmemo:a'], listed, [])).toEqual({ row: null, queue: [] });
  });

  it('waits for the last shot to land and dwell before the next flies', () => {
    expect(mayFly(-Infinity, 0)).toBe(true); // nothing followed yet
    expect(mayFly(null, 1e9)).toBe(false); // a follow sequence still runs (a place's dive included)
    expect(mayFly(1000, 1000 + FOLLOW_DWELL_MS - 1)).toBe(false);
    expect(mayFly(1000, 1000 + FOLLOW_DWELL_MS)).toBe(true);
  });
});

describe('followSwitch (#169)', () => {
  it('is checked and Following while the camera follows', () => {
    expect(followSwitch(true, null)).toMatchObject({ checked: true, status: 'Following', shown: null }); // the switch says it
  });
  it('stays checked but reads Held while open details or the tour hold the camera', () => {
    expect(followSwitch(true, 'details')).toMatchObject({ checked: true, status: 'Held', shown: 'Held' });
    expect(followSwitch(true, 'details').note).toContain('close the details');
    expect(followSwitch(true, 'tour').note).toContain('end the tour');
  });
  it('is unchecked and Off when switched off, held or not', () => {
    expect(followSwitch(false, null)).toMatchObject({ checked: false, status: 'Off', shown: 'Off' });
    expect(followSwitch(false, 'details')).toMatchObject({ checked: false, status: 'Off' });
  });
});
