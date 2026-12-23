import { describe, expect, it } from 'vitest';
// ?raw, not node:fs: the app's tsconfig has no Node types, and CI has none to fall back on.
import graphText from '../../public/graph.json?raw';
import { AGENT_ROWS, DEMO_SHOTS, KNOWN_BOTS, agentSpot, agentTargets, demoLive, fetchLive, botIcon, botName, brandColor, fetchResolver, listedFetches, tierOf, type LiveBot, type LiveBySite } from './live';

describe('listedFetches (#83)', () => {
  const bot = (entity: string, seconds_ago: number, route = 'ontology'): LiveBot =>
    ({ bot: 'gptbot', route, kind: 'entity', entity, seconds_ago, country: 'US' }) as LiveBot;
  const snap = (bots: LiveBot[]) => ({ readers: [], bots }) as unknown as NonNullable<LiveBySite[keyof LiveBySite]>;
  const all = () => true;

  it('lists the newest AGENT_ROWS across blogs, so no older fetch gets a flash', () => {
    const data: LiveBySite = {
      travelmemo: snap(Array.from({ length: 4 }, (_, i) => bot(`places/a${i}`, i * 10 + 5))),
      reisememo: snap(Array.from({ length: 4 }, (_, i) => bot(`places/b${i}`, i * 10 + 7))),
    };
    const rows = listedFetches(data, 'both', all);
    expect(rows).toHaveLength(AGENT_ROWS);
    expect(rows.map((r) => r.bot.seconds_ago)).toEqual([5, 7, 15, 17, 25]);
  });

  it('scopes to the blog in view before the cutoff, as the panel does', () => {
    // Five newer Travelmemo fetches must not push the one Reisememo fetch out of the Reisememo panel.
    const data: LiveBySite = {
      travelmemo: snap(Array.from({ length: 5 }, (_, i) => bot(`places/a${i}`, i + 1))),
      reisememo: snap([bot('places/schwyz', 50)]),
    };
    expect(listedFetches(data, 'reisememo', all).map((r) => r.bot.entity)).toEqual(['places/schwyz']);
    expect(listedFetches(data, 'both', all).map((r) => r.bot.entity)).not.toContain('places/schwyz');
  });

  it('skips unresolvable rows before the cutoff, so they take no slot', () => {
    const nodes = new Set(['places/a', 'places/b', 'places/c', 'places/d', 'places/e']);
    const data: LiveBySite = {
      travelmemo: snap([bot('places/gone', 1), ...[...nodes].map((e, i) => bot(e, i + 2))]),
    };
    const rows = listedFetches(data, 'both', fetchResolver(new Set<string>(), nodes));
    expect(rows.map((r) => r.bot.entity)).toEqual([...nodes]);
  });

  it('resolves posts by their post key and entities by node key', () => {
    const resolves = fetchResolver(new Set(['post:travelmemo:7']), new Set(['places/x']));
    expect(resolves('travelmemo', { kind: 'post', post: 7 } as LiveBot)).toBe(true);
    expect(resolves('reisememo', { kind: 'post', post: 7 } as LiveBot)).toBe(false);
    expect(resolves('travelmemo', { kind: 'entity', entity: 'places/x' } as LiveBot)).toBe(true);
    expect(resolves('travelmemo', { kind: 'entity', entity: 'places/y' } as LiveBot)).toBe(false);
  });

  it('counts a repeated row once, as the panel does', () => {
    const data: LiveBySite = { travelmemo: snap([bot('places/x', 5), bot('places/x', 9), bot('places/y', 12)]) };
    expect(listedFetches(data, 'both', all).map((r) => r.bot.entity)).toEqual(['places/x', 'places/y']);
  });

  it('is empty without data', () => {
    expect(listedFetches(null, 'both', all)).toEqual([]);
  });
});

describe('agentTargets (#82)', () => {
  const bot = (entity: string | undefined, seconds_ago: number, kind: 'entity' | 'post' = 'entity'): LiveBot =>
    ({ bot: 'meta-externalagent', route: 'ontology', kind, entity, post: kind === 'post' ? 7 : undefined, seconds_ago, country: 'US' }) as LiveBot;
  const snap = (bots: LiveBot[]) => ({ readers: [], bots }) as unknown as NonNullable<LiveBySite[keyof LiveBySite]>;
  const data: LiveBySite = {
    travelmemo: snap([bot('organizations/small-luxury-hotels', 5), bot(undefined, 6, 'post')]),
    reisememo: snap([bot('places/schwyz', 8)]),
  };

  const listed = (mode: string) => listedFetches(data, mode, () => true);

  it('keeps the entities of listed rows, not posts', () => {
    expect([...agentTargets(listed('both'))].sort()).toEqual(['organizations/small-luxury-hotels', 'places/schwyz']);
  });

  it('keeps only the blog in view', () => {
    expect([...agentTargets(listed('reisememo'))]).toEqual(['places/schwyz']);
  });
});

describe('botIcon', () => {
  // #56: every crawler the live layer names has its site icon.
  it('resolves an icon for every known crawler', () => {
    for (const bot of KNOWN_BOTS) expect(botIcon(bot), bot).toMatch(/^bot-icons\/[a-z]+\.(png|svg|ico|jpg|webp)$/);
  });
  it('has none for an unknown crawler', () => {
    expect(botIcon('somebot')).toBeNull();
  });
});

describe('brandColor (#83)', () => {
  it('gives every known crawler a hex brand colour', () => {
    for (const bot of KNOWN_BOTS) expect(brandColor(bot), bot).toMatch(/^#[0-9A-F]{6}$/);
  });
  it('shares one colour per operator and has none for an unknown crawler', () => {
    expect(brandColor('gptbot')).toBe(brandColor('chatgpt-user'));
    expect(brandColor('keenablebot')).toBe(brandColor('keenable-user'));
    expect(brandColor('somebot')).toBeNull();
  });
});

describe('demoLive shots (#135)', () => {
  const graph = JSON.parse(graphText);
  const run = () => demoLive(graph, 135, false, true);

  it('names entities and Travelmemo posts that exist in the snapshot', () => {
    const keys = new Set(graph.nodes.map((n: { key: string }) => n.key));
    const posts = new Set(graph.posts.filter((p: { site: string }) => p.site === 'travelmemo').map((p: { id: number }) => p.id));
    for (const s of DEMO_SHOTS) expect(s.post ? posts.has(s.post) : keys.has(s.entity!), s.entity ?? String(s.post)).toBe(true);
  });

  it('serves the fixed agent fetches, newest first, and the same traffic on every call', () => {
    const a = run();
    expect(a.travelmemo!.bots.map((b) => b.entity ?? b.post)).toEqual(DEMO_SHOTS.map((s) => s.entity ?? s.post));
    expect(a.travelmemo!.bots.find((b) => b.post)).toMatchObject({ kind: 'post', route: 'okf' });
    expect(a.reisememo!.bots).toEqual([]);
    const ages = a.travelmemo!.bots.map((b) => b.seconds_ago);
    expect([...ages].sort((x, y) => x - y)).toEqual(ages);
    const b = run();
    expect(b.travelmemo!.readers).toEqual(a.travelmemo!.readers);
    expect(b.reisememo!.readers).toEqual(a.reisememo!.readers);
  });
});

describe('fetchLive: one stalled blog (Codex on #144)', () => {
  // A request that never answers until its signal aborts it, as a hung server would.
  const stalled = (_url: string | URL | Request, init?: RequestInit) =>
    new Promise<Response>((_, fail) => init?.signal?.addEventListener('abort', () => fail(new DOMException('aborted', 'AbortError'))));
  const ok = (body: object) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  const fetcher = ((url: string | URL | Request, init?: RequestInit) =>
    String(url).includes('travelmemo') ? stalled(url, init) : ok({ generated: 'x', readers: [], bots: [] })) as typeof fetch;

  it('gives up on the stalled blog and keeps the other', async () => {
    const t0 = Date.now();
    const data = await fetchLive({ fetcher, timeoutMs: 50 });
    expect(Object.keys(data)).toEqual(['reisememo']);
    expect(Date.now() - t0).toBeLessThan(5000);
  });

  it('asks each blog with a new query, past a cache that replays whole responses (entity-map#597)', async () => {
    const urls: string[] = [];
    const spy = ((url: string | URL | Request) => (urls.push(String(url)), ok({ generated: 'x', readers: [], bots: [] }))) as typeof fetch;
    await fetchLive({ fetcher: spy });
    expect(urls).toHaveLength(2);
    for (const u of urls) expect(u).toMatch(/\/wp-json\/webmemo-schema\/v1\/live\?t=\d+$/);
  });

  it('ends at once when Live is switched off', async () => {
    const abort = new AbortController();
    const done = fetchLive({ fetcher, timeoutMs: 60_000, signal: abort.signal });
    abort.abort();
    expect(Object.keys(await done)).toEqual(['reisememo']);
  });
});

describe('agentSpot: one place per bot (#154)', () => {
  const near = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  it('puts a known bot near its operator, named', () => {
    const { at, operator } = agentSpot('amazonbot');
    expect(operator).toBe('Amazon');
    expect(near(at, [47.62, -122.34])).toBeLessThan(0.01); // its only bot: exactly at headquarters
    expect(agentSpot('mistralai-user').operator).toBe('Mistral AI');
    for (const bot of ['keenablebot', 'keenable-user']) expect(agentSpot(bot).operator, bot).toBe('Keenable');
    expect(botIcon('keenable-user')).toBe(botIcon('keenablebot'));
  });

  it('places the #219 bots with their operators', () => {
    expect(agentSpot('meta-webindexer').operator).toBe('Meta');
    expect(botIcon('meta-webindexer')).toBe(botIcon('meta-externalagent'));
    expect(agentSpot('applebot').operator).toBe('Apple');
    expect(tierOf('applebot')).toBe('search');
    const { at, operator } = agentSpot('reflectionbot');
    expect(operator).toBe('Reflection AI');
    expect(near(at, [39.83, -98.58])).toBeLessThan(0.01); // over the U.S., not the north pole
    expect(tierOf('reflectionbot')).toBe('training');
    expect(botIcon('reflectionbot')).toBe('bot-icons/reflection.png');
    expect(brandColor('reflectionbot')).toBe('#6B9A3C');
  });

  it('places the #221 bots, and leaves the one without a known city near the pole', () => {
    // Slugs as entity-map's classify_ua returns them for the UAs in its tests/test_crawler_hits.py.
    const expected: [string, string, string, string | null, string][] = [
      ['shapbot', 'ShapBot', 'search', 'Parallel', 'parallel.png'],
      ['linkupbot', 'LinkupBot', 'search', 'Linkup', 'linkup.png'],
      ['desearchbot', 'DesearchBot', 'search', null, 'desearch.png'],
      ['exauser', 'ExaUser', 'user', 'Exa', 'exa.png'],
    ];
    for (const [bot, name, tier, operator, icon] of expected) {
      expect(botName(bot), bot).toBe(name);
      expect(tierOf(bot), bot).toBe(tier);
      expect(agentSpot(bot).operator, bot).toBe(operator);
      expect(botIcon(bot), bot).toBe(`bot-icons/${icon}`);
      expect(brandColor(bot), bot).toMatch(/^#[0-9A-F]{6}$/);
    }
    expect(agentSpot('desearchbot').at[0]).toBeGreaterThan(80);
    expect(near(agentSpot('linkupbot').at, agentSpot('mistralai-user').at)).toBeGreaterThan(2);
  });

  it("spreads an operator's bots apart, the same on every call", () => {
    const openai = ['gptbot', 'chatgpt-user', 'oai-searchbot'].map((b) => agentSpot(b).at);
    for (let i = 0; i < openai.length; i++) for (let j = i + 1; j < openai.length; j++) expect(near(openai[i], openai[j])).toBeGreaterThan(1);
    expect(agentSpot('gptbot')).toEqual(agentSpot('gptbot'));
  });

  it('keeps every known bot at its own spot', () => {
    const spots = KNOWN_BOTS.map((b) => agentSpot(b).at);
    for (let i = 0; i < spots.length; i++)
      for (let j = i + 1; j < spots.length; j++) expect(near(spots[i], spots[j]), `${KNOWN_BOTS[i]} / ${KNOWN_BOTS[j]}`).toBeGreaterThan(0.5);
  });

  it('parks a bot with no operator, listed or not, near the north pole at a repeatable spot', () => {
    for (const bot of ['ccbot', 'diffbot', 'newbot-x']) {
      const { at, operator } = agentSpot(bot);
      expect(operator, bot).toBeNull();
      expect(at[0], bot).toBeGreaterThan(80);
      expect(agentSpot(bot).at, bot).toEqual(at);
    }
  });
});
