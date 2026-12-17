import { describe, expect, it } from 'vitest';
import { READING_MAX, arrivals, breakdownLine, feedRowIds, liveStats, readerPlace, NBSP, agentsNote, readingNote, routeLabel, shareLine, type IsArticle } from './derive';
import type { LiveBySite, LiveSnapshot } from '../data/live';

describe('readerPlace', () => {
  it('writes the country name for readers outside Switzerland', () => {
    expect(readerPlace('DE', '')).toBe('Germany');
    expect(readerPlace('SG', '')).toBe('Singapore');
    expect(readerPlace('us', 'New York')).toBe('New York · United States');
  });
  it('names a city-state once', () => {
    expect(readerPlace('SG', 'Singapore')).toBe('Singapore');
  });
  it('keeps Swiss rows as they are', () => {
    expect(readerPlace('CH', 'Bern')).toBe('Bern · CH');
    expect(readerPlace('CH', '')).toBe('CH');
  });
  it('falls back to the code when it is not a country', () => {
    expect(readerPlace('ZZ', '')).toBe('ZZ');
    expect(readerPlace('', '')).toBe('');
  });
});

describe('page view breakdown (#119)', () => {
  const snap = (readers: { country: string; city: string; post: number | null }[]) =>
    ({ generated: '', window_minutes: 30, readers_status: 'ok', readers, bots: [] }) as LiveSnapshot;
  const data: LiveBySite = {
    travelmemo: snap([
      { country: 'US', city: 'Austin', post: 1 },
      { country: 'US', city: 'Austin', post: null }, // homepage or an unmatched title
      { country: 'DE', city: 'Hamburg', post: 99 }, // a post the graph does not know
    ]),
    reisememo: snap([
      { country: 'CH', city: 'Bern', post: 7 },
      { country: 'CH', city: 'Zurich', post: null },
    ]),
  };
  const known = new Set(['travelmemo:1', 'reisememo:7']);
  const isArticle: IsArticle = (site, post) => post != null && known.has(`${site}:${post}`);

  it('adds up to the total for each blog alone and for both', () => {
    for (const mode of ['both', 'travelmemo', 'reisememo'] as const) {
      const s = liveStats(data, mode, isArticle);
      expect(s.articles + s.other).toBe(s.total);
    }
    expect(liveStats(data, 'both', isArticle)).toMatchObject({ total: 5, articles: 2, other: 3 });
    expect(liveStats(data, 'travelmemo', isArticle)).toMatchObject({ total: 3, articles: 1, other: 2 });
    expect(liveStats(data, 'reisememo', isArticle)).toMatchObject({ total: 2, articles: 1, other: 1 });
  });

  it('counts a missing post ID or an unknown post as other, and every view as HTML served', () => {
    const s = liveStats(data, 'travelmemo', isArticle);
    expect(s.other).toBe(2);
    expect(s.served.HTML).toBe(3);
  });

  it('trusts any post ID without a resolver (older callers)', () => {
    expect(liveStats(data, 'travelmemo')).toMatchObject({ articles: 2, other: 1 });
  });

  it('counts every matched row as an article view, even two of one post in one city', () => {
    const twice: LiveBySite = {
      travelmemo: snap([
        { country: 'US', city: 'Austin', post: 1 },
        { country: 'US', city: 'Austin', post: 1 }, // a second GA4 title that resolves to the same post
      ]),
    };
    expect(liveStats(twice, 'both', isArticle)).toMatchObject({ total: 2, articles: 2, other: 0 });
  });

  it('notes the five-row cap in rows and explains an empty list', () => {
    expect(readingNote(6, 24)).toBe(`Showing ${READING_MAX} of 6`); // one article read in six cities is six rows
    expect(readingNote(READING_MAX, 24)).toBeNull();
    expect(readingNote(0, 21)).toBe('21 page views, none matched to an article');
    expect(readingNote(0, 1)).toBe('1 page view, none matched to an article');
    expect(readingNote(0, 0)).toBe('Nothing in the last 30 min');
  });

  it('writes the breakdown line in words', () => {
    expect(breakdownLine(3, 21)).toBe('3 article views · 21 other page views');
    expect(breakdownLine(1, 1)).toBe('1 article view · 1 other page view');
  });
});

describe('route labels and Served (#122)', () => {
  it('calls an ontology fetch an entity page and keeps EntityMap for the EntityMap files', () => {
    expect(routeLabel('ontology')).toBe('Entity page');
    expect(routeLabel('entitymap.json')).toBe('EntityMap');
    expect(routeLabel('entitymap.html')).toBe('EntityMap');
    expect(routeLabel('okf')).toBe('OKF');
    expect(routeLabel()).toBe('');
  });

  it('counts both EntityMap formats as EntityMap and an entity page as Entity page, not HTML', () => {
    const bot = (route: string, kind: 'entity' | 'index') => ({ bot: 'gptbot', route, kind, seconds_ago: 1 });
    const data: LiveBySite = {
      travelmemo: {
        generated: '', window_minutes: 30, readers_status: 'ok', readers: [],
        bots: [bot('entitymap.json', 'index'), bot('entitymap.html', 'index'), { ...bot('ontology', 'entity'), entity: 'places/zermatt' }],
      } as LiveSnapshot,
    };
    expect(liveStats(data, 'both').served).toEqual({ HTML: 0, 'JSON-LD': 0, 'Entity page': 1, EntityMap: 2, 'llms.txt': 0, OKF: 0 });
  });
});

describe('30-day share line (#122)', () => {
  const share = { pages: 64, ontology: 29, okf: 6, llms: 0.5, entitymap: 0.5 };
  it('names the buckets in order, labels the window, its end, both blogs and the image exclusion', () => {
    expect(shareLine({ as_of: '2026-12-03', window_days: 30, retrieval_share: share })).toBe(
      `AI crawler breakdown · both blogs · 30 days through Dec 3 · images excluded: Pages${NBSP}64% · Ontology${NBSP}pages${NBSP}29% · OKF${NBSP}6% · llms.txt${NBSP}<1% · EntityMap${NBSP}<1%`,
    );
  });
  it('tells identical splits of different dates apart (Codex on #123)', () => {
    const oct = shareLine({ as_of: '2026-10-01', window_days: 30, retrieval_share: share });
    expect(oct).toContain('30 days through Oct 1 ·');
    expect(oct).not.toBe(shareLine({ as_of: '2026-12-03', window_days: 30, retrieval_share: share }));
  });
  it('drops a missing or malformed date, not the line', () => {
    expect(shareLine({ as_of: 'soon', window_days: 30, retrieval_share: { pages: 100 } })).toBe(`AI crawler breakdown · both blogs · 30 days · images excluded: Pages${NBSP}100%`);
  });
  it('writes a measured zero as 0%, not <1%', () => {
    expect(shareLine({ window_days: 7, retrieval_share: { ...share, entitymap: 0 } })).toContain('· 7 days ·');
    expect(shareLine({ window_days: 7, retrieval_share: { ...share, entitymap: 0 } })).toMatch(new RegExp(`EntityMap${NBSP}0%$`));
  });
  it('hides when the field or the file is absent', () => {
    expect(shareLine({ window_days: 30 })).toBeNull();
    expect(shareLine(null)).toBeNull();
    expect(shareLine(undefined)).toBeNull();
    expect(shareLine({ window_days: 30, retrieval_share: {} })).toBeNull();
  });
  it('skips a bucket the file lacks', () => {
    expect(shareLine({ window_days: 30, retrieval_share: { pages: 100 } })).toBe(`AI crawler breakdown · both blogs · 30 days · images excluded: Pages${NBSP}100%`);
  });
});

describe('AI agents empty note (Codex on #123)', () => {
  it('says the fetches had no map target when only index files were fetched', () => {
    expect(agentsNote(0, 1)).toBe('No live fetches with a map target');
  });
  it('keeps the no-activity note for a zero count, and none when rows show', () => {
    expect(agentsNote(0, 0)).toBe('No live fetches seen in the last 30 min');
    expect(agentsNote(2, 5)).toBeNull();
  });
});

describe('arrivals (#170)', () => {
  it('has none on the first observation', () => {
    expect(arrivals(null, ['a', 'b']).size).toBe(0);
  });
  it('lists only ids missing from the previous poll', () => {
    expect([...arrivals(new Set(['a', 'b']), ['b', 'c', 'a', 'd'])]).toEqual(['c', 'd']);
  });
  it('counts a row that left and came back as new', () => {
    const second = new Set(['b']);
    expect([...arrivals(second, ['a', 'b'])]).toEqual(['a']);
  });
});

describe('feedRowIds (#170)', () => {
  const reader = (post: number) => ({ country: 'Switzerland', city: 'Bern', post });
  const snap = (readers: ReturnType<typeof reader>[], bots: Record<string, unknown>[] = []) =>
    ({ readers, readers_status: 'ok', bots }) as unknown as LiveSnapshot;
  it('takes reader and agent rows of both blogs, resolvable or not', () => {
    const ids = feedRowIds({
      travelmemo: snap([reader(1)], [{ bot: 'GPTBot', route: 'entity', kind: 'entity', entity: 'places/x', seconds_ago: 3 }]),
      reisememo: snap([reader(2)]),
    });
    expect(ids).toEqual(['r:travelmemo:Switzerland:Bern:1', 'r:reisememo:Switzerland:Bern:2', 'b:travelmemo:GPTBot:entity:places/x']);
  });
});
