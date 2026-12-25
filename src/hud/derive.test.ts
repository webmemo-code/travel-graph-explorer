import { describe, expect, it } from 'vitest';
import { READING_MAX, breakdownLine, cuedArrivals, observeArrivals, type FeedBaseline, liveStats, readerPlace, NBSP, agentsCount, agentsNote, readingNote, routeLabel, SERVED_GROUPS, servedText, referralShares, shareEstimate, TIER_LABELS, type IsArticle } from './derive';
import type { LiveBySite, LiveSnapshot } from '../data/live';
import { bumpStep } from './useBump';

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
    expect(liveStats(data, 'both').served).toEqual({ HTML: 0, 'JSON-LD': 0, 'Entity page': 1, EntityMap: 2, 'llms.txt': 0, OKF: 0, Other: 0 });
  });
});

describe('bot routes are never HTML (#192)', () => {
  const stats = (...routes: string[]) =>
    liveStats(
      {
        travelmemo: {
          generated: '', window_minutes: 30, readers_status: 'ok', readers: [],
          bots: routes.map((route) => ({ bot: 'gptbot', route, kind: 'index' as const, seconds_ago: 1 })),
        } as LiveSnapshot,
      },
      'both',
    ).served;

  it('counts llms.txt, llms-full.txt and a category llms.txt as llms.txt, with no readers no HTML', () => {
    expect(stats('llms.txt', 'llms-full.txt', 'switzerland/llms.txt')).toMatchObject({ HTML: 0, 'llms.txt': 3, Other: 0 });
  });

  it('counts every OKF route class as OKF: documents, root and directory indexes, aliases, moved paths, sitemap', () => {
    expect(stats('okf', 'okf-index', 'okf-dir', 'okf-flat', 'okf-moved', 'okf-sitemap')).toMatchObject({ HTML: 0, OKF: 6, Other: 0 });
  });

  it('puts an unmapped route under Other', () => {
    expect(stats('0123456789abcdef0123456789abcdef.txt', 'a/b/llms.txt', 'mystery')).toMatchObject({ HTML: 0, 'llms.txt': 0, Other: 3 });
  });

  it('counts only routes the plugin defines, not ones that look like a label (Codex on #208)', () => {
    expect(stats('HTML', 'OKF', 'okf-unknown', 'switzerland/llms-full.txt', 'constructor')).toMatchObject({ HTML: 0, OKF: 0, 'llms.txt': 0, Other: 5 });
  });

  it('counts a jsonld route under Other: JSON-LD is never fetched on its own (Codex on #213)', () => {
    expect(stats('jsonld')).toMatchObject({ 'JSON-LD': 0, Other: 1 });
  });

  it('shows every bot fetch in a visible bot bucket (Codex on #213)', () => {
    const routes = ['jsonld', 'ontology', 'entitymap.json', 'llms.txt', 'okf-dir', 'mystery', 'HTML'];
    const data: LiveBySite = {
      travelmemo: { generated: '', window_minutes: 30, readers_status: 'ok', readers: [], bots: routes.map((route) => ({ bot: 'x', route, kind: 'index' as const, seconds_ago: 1 })) } as LiveSnapshot,
    };
    const s = liveStats(data, 'both');
    const [, botGroup] = SERVED_GROUPS;
    expect(botGroup.keys.reduce((n, k) => n + s.served[k], 0)).toBe(s.bots);
  });

  it('keeps HTML equal to the scoped reader count, whatever the bot routes', () => {
    const r = { country: 'CH', city: 'Bern', post: 1 };
    const data: LiveBySite = {
      travelmemo: { generated: '', window_minutes: 30, readers_status: 'ok', readers: [r, r], bots: [{ bot: 'x', route: 'HTML', kind: 'index', seconds_ago: 1 }] } as LiveSnapshot,
      reisememo: { generated: '', window_minutes: 30, readers_status: 'ok', readers: [r], bots: [{ bot: 'x', route: 'html', kind: 'index', seconds_ago: 1 }] } as LiveSnapshot,
    };
    expect(liveStats(data, 'both').served.HTML).toBe(3);
    expect(liveStats(data, 'travelmemo').served.HTML).toBe(2);
  });

  it('labels the route classes for the agents panel', () => {
    expect(routeLabel('okf-dir')).toBe('OKF');
    expect(routeLabel('llms-full.txt')).toBe('llms.txt');
    expect(routeLabel('reisethema/llms.txt')).toBe('llms.txt');
    expect(routeLabel('mystery')).toBe('mystery');
  });
});

describe('30-day estimate (#122, #192)', () => {
  const share = { pages: 64, ontology: 29, okf: 6, llms: 0.5, entitymap: 0.5 };
  const parts = `Pages${NBSP}64% · Ontology${NBSP}pages${NBSP}29% · OKF${NBSP}6% · llms.txt${NBSP}<1% · EntityMap${NBSP}<1%`;
  it('heads the split with its window and end date, apart from the live counts (#192)', () => {
    expect(shareEstimate({ as_of: '2026-12-03', window_days: 30, retrieval_share: share })).toEqual({ head: '30-day estimate · through Dec 3', parts });
  });
  it('tells identical splits of different dates apart (Codex on #123)', () => {
    expect(shareEstimate({ as_of: '2026-10-01', window_days: 30, retrieval_share: share })?.head).toBe('30-day estimate · through Oct 1');
  });
  it('drops a missing or malformed date, not the block', () => {
    expect(shareEstimate({ as_of: 'soon', window_days: 30, retrieval_share: { pages: 100 } })).toEqual({ head: '30-day estimate', parts: `Pages${NBSP}100%` });
    expect(shareEstimate({ retrieval_share: { pages: 100 } })?.head).toBe('Estimate');
  });
  it('writes a measured zero as 0%, not <1%', () => {
    const e = shareEstimate({ window_days: 7, retrieval_share: { ...share, entitymap: 0 } })!;
    expect(e.head).toBe('7-day estimate');
    expect(e.parts).toMatch(new RegExp(`EntityMap${NBSP}0%$`));
  });
  it('hides when the field or the file is absent', () => {
    expect(shareEstimate({ window_days: 30 })).toBeNull();
    expect(shareEstimate(null)).toBeNull();
    expect(shareEstimate(undefined)).toBeNull();
    expect(shareEstimate({ window_days: 30, retrieval_share: {} })).toBeNull();
  });
});

describe('referralShares (#240)', () => {
  const system = { as_of: '2027-01-06', window_days: 30 };
  it('names the assistants in the exporter’s order and heads the line with its window', () => {
    expect(referralShares({ ...system, ai_referral_share: { chatgpt: 82, perplexity: 11, 'copy.ai': 0.5, others: 7 } })).toEqual({
      head: '30-day AI referrals · through Jan 6',
      parts: `ChatGPT${NBSP}82% · Perplexity${NBSP}11% · copy.ai${NBSP}<1% · Others${NBSP}7%`,
    });
  });
  it('drops a missing window or date, not the line', () => {
    expect(referralShares({ ai_referral_share: { gemini: 100 } })).toEqual({ head: 'AI referrals', parts: `Gemini${NBSP}100%` });
  });
  it('hides until the exporter publishes the field', () => {
    expect(referralShares(system)).toBeNull();
    expect(referralShares({ ...system, ai_referral_share: {} })).toBeNull();
    expect(referralShares(null)).toBeNull();
    expect(referralShares(undefined)).toBeNull();
  });
});

describe('AI agents count (#192)', () => {
  it('says how many of the fetches the list shows', () => {
    expect(agentsCount(5, 12)).toBe('5 of 12 fetches');
    expect(agentsCount(3, 12)).toBe('3 of 12 fetches');
  });
  it('keeps the plain count when the list shows all or none', () => {
    expect(agentsCount(4, 4)).toBe('4 fetches');
    expect(agentsCount(1, 1)).toBe('1 fetch');
    expect(agentsCount(0, 7)).toBe('7 fetches');
    expect(agentsCount(0, 0)).toBe('0 fetches');
  });
});

describe('servedText (#192)', () => {
  it('writes JSON-LD as part of the HTML, never as a zero', () => {
    expect(servedText('JSON-LD', 0)).toBe('in HTML');
    expect(servedText('OKF', 0)).toBe('0');
    expect(servedText('HTML', 12)).toBe('12');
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

describe('observeArrivals (#170)', () => {
  const reader = (post: number) => ({ country: 'CH', city: 'Bern', post });
  const bot = (entity: string) => ({ bot: 'GPTBot', route: 'entity', kind: 'entity', entity, seconds_ago: 3 });
  const snap = (readers: number[], bots: string[] = [], status = 'ok') =>
    ({ readers: readers.map(reader), readers_status: status, bots: bots.map(bot) }) as unknown as LiveSnapshot;
  const run = (polls: LiveBySite[]) => {
    let base: FeedBaseline = new Map();
    return polls.map((p) => {
      const { baseline, fresh } = observeArrivals(base, p);
      base = baseline;
      return [...fresh].sort();
    });
  };
  const r = (site: string, post: number) => `r:${site}:CH:Bern:${post}`;
  it('seeds each stream silently on its first healthy observation', () => {
    expect(run([{ travelmemo: snap([1], ['x']) }, { travelmemo: snap([1, 2], ['x']), reisememo: snap([5]) }])).toEqual([[], [r('travelmemo', 2)]]);
  });
  it('keeps a blog missing from a poll: its rows are not new when it comes back', () => {
    expect(run([{ travelmemo: snap([1]), reisememo: snap([5]) }, { travelmemo: snap([1]) }, { travelmemo: snap([1]), reisememo: snap([5]) }])).toEqual([[], [], []]);
  });
  it('keeps readers through a reader-only error while bots still count', () => {
    const polls = [{ reisememo: snap([5], ['a']) }, { reisememo: snap([], ['a', 'b'], 'error') }, { reisememo: snap([5], ['a', 'b']) }];
    expect(run(polls)).toEqual([[], ['b:reisememo:GPTBot:entity:b'], []]);
  });
  it('counts a row that left a healthy snapshot and came back as new', () => {
    expect(run([{ travelmemo: snap([1, 2]) }, { travelmemo: snap([1]) }, { travelmemo: snap([1, 2]) }])).toEqual([[], [], [r('travelmemo', 2)]]);
  });
});

describe('cuedArrivals (#170)', () => {
  const state = { ids: new Set(['a']), scope: 'both|graph|false' };
  it('cues arrivals in the scope they were observed in', () => {
    expect(cuedArrivals(state, 'both|graph|false').has('a')).toBe(true);
  });
  it('drops them after a filter change or a phone remount inside the cue window', () => {
    expect(cuedArrivals(state, 'travelmemo|graph|false').size).toBe(0);
    expect(cuedArrivals(state, 'both|graph|true').size).toBe(0);
  });
});

describe('bumpStep (#170)', () => {
  const s = { n: 5, scope: 'travelmemo', token: 0 };
  it('bumps on a rise only', () => {
    expect(bumpStep(s, 6, 'travelmemo').token).toBe(1);
    expect(bumpStep(s, 4, 'travelmemo').token).toBe(0);
  });
  it('rebaselines silently on a scope change', () => {
    const both = bumpStep(s, 12, 'both');
    expect(both).toEqual({ n: 12, scope: 'both', token: 0 });
    expect(bumpStep(both, 13, 'both').token).toBe(1);
  });
});

describe('TIER_LABELS (#223)', () => {
  it('names the search tier by what its bots do: index ahead of time', () => {
    expect(TIER_LABELS.search).toBe('indexing');
    expect(TIER_LABELS.user).toBe('for a user');
  });
});
