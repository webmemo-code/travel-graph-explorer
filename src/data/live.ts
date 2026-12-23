// Live layer data: who is reading what right now, from each blog's public
// /wp-json/webmemo-schema/v1/live route.
// Presence only: the route never sends counts, and neither does this module.
import { BOT_ICON_FILES } from './botIcons';
import { alpha2ToNumeric } from 'i18n-iso-countries';
import { geoCentroid } from 'd3-geo';
import type { Atlas } from './atlas';
import type { Graph, SiteKey as Site } from './types';

export type BotTier = 'training' | 'search' | 'user' | 'other';

// Crawler tiers: training, search, or fetching on a user's behalf.
const TIERS: Record<string, BotTier> = {
  gptbot: 'training',
  claudebot: 'training',
  ccbot: 'training',
  bytespider: 'training',
  'google-extended': 'training',
  'applebot-extended': 'training',
  'meta-externalagent': 'training',
  'cohere-ai': 'training',
  reflectionbot: 'training',
  'oai-searchbot': 'search',
  'claude-searchbot': 'search',
  perplexitybot: 'search',
  amazonbot: 'search',
  duckassistbot: 'search',
  diffbot: 'search',
  keenablebot: 'search',
  'meta-webindexer': 'search',
  applebot: 'search',
  shapbot: 'search',
  linkupbot: 'search',
  desearchbot: 'search',
  'chatgpt-user': 'user',
  'claude-user': 'user',
  'perplexity-user': 'user',
  'meta-externalfetcher': 'user',
  'mistralai-user': 'user',
  'keenable-user': 'user',
  exauser: 'user',
};
export const tierOf = (bot: string): BotTier => TIERS[bot] ?? 'other';

const BOT_NAMES: Record<string, string> = {
  gptbot: 'GPTBot',
  'chatgpt-user': 'ChatGPT',
  'oai-searchbot': 'OAI-SearchBot',
  claudebot: 'ClaudeBot',
  'claude-user': 'Claude',
  'claude-searchbot': 'Claude-SearchBot',
  perplexitybot: 'PerplexityBot',
  'perplexity-user': 'Perplexity',
  'google-extended': 'Google-Extended',
  'applebot-extended': 'Applebot-Extended',
  'meta-externalagent': 'Meta',
  'meta-externalfetcher': 'Meta',
  ccbot: 'Common Crawl',
  bytespider: 'Bytespider',
  amazonbot: 'Amazonbot',
  duckassistbot: 'DuckAssistBot',
  diffbot: 'Diffbot',
  keenablebot: 'KeenableBot',
  'meta-webindexer': 'Meta-WebIndexer',
  applebot: 'Applebot',
  reflectionbot: 'Reflectionbot',
  shapbot: 'ShapBot',
  linkupbot: 'LinkupBot',
  desearchbot: 'DesearchBot',
  exauser: 'ExaUser',
  'cohere-ai': 'Cohere',
  'mistralai-user': 'Mistral',
  'keenable-user': 'Keenable',
};
export const botName = (bot: string) => BOT_NAMES[bot] ?? bot;
/** Every crawler the live layer names. */
export const KNOWN_BOTS = Object.keys(BOT_NAMES);

export interface Operator {
  name: string;
  /** Headquarters, [lat, lon]. */
  hq: [number, number];
  /** Where its satellites hover instead, when other operators already hold that city. */
  spot?: [number, number];
}

// Who runs each crawler, and where that company is headquartered. Bots whose
// city we cannot state with confidence (Common Crawl, Diffbot, Desearch) are left
// out: they keep orbiting rather than sit over a guessed city.
const OPERATORS: Record<string, Operator> = {
  openai: { name: 'OpenAI', hq: [37.77, -122.42] }, // San Francisco
  anthropic: { name: 'Anthropic', hq: [37.79, -122.4] }, // San Francisco
  perplexity: { name: 'Perplexity', hq: [37.78, -122.39] }, // San Francisco
  google: { name: 'Google', hq: [37.42, -122.08] }, // Mountain View
  apple: { name: 'Apple', hq: [37.33, -122.03] }, // Cupertino
  meta: { name: 'Meta', hq: [37.48, -122.15] }, // Menlo Park
  amazon: { name: 'Amazon', hq: [47.62, -122.34] }, // Seattle
  bytedance: { name: 'ByteDance', hq: [39.98, 116.31] }, // Beijing
  mistral: { name: 'Mistral AI', hq: [48.87, 2.33] }, // Paris
  cohere: { name: 'Cohere', hq: [43.65, -79.38] }, // Toronto
  duckduckgo: { name: 'DuckDuckGo', hq: [40.04, -75.49] }, // Paoli, Pennsylvania
  keenable: { name: 'Keenable', hq: [37.39, -122.11] }, // Los Altos, California (keenable.ai/about)
  // Headquarters not stated with confidence: placed over the centre of the
  // contiguous U.S. (near Lebanon, Kansas) rather than over a guessed city (#219).
  reflection: { name: 'Reflection AI', hq: [39.83, -98.58] },
  // The first AI bot discovery run (#221).
  parallel: { name: 'Parallel', hq: [37.45, -122.16], spot: [31.8, -133.5] }, // Palo Alto (parallel.ai), beside the Bay Area ring
  exa: { name: 'Exa', hq: [37.76, -122.42], spot: [27.8, -122.2] }, // San Francisco (exa.ai/privacy-policy), beside the ring
  linkup: { name: 'Linkup', hq: [48.86, 2.35], spot: [47.2, 4.4] }, // Paris, beside Mistral
};
const BOT_OPERATOR: Record<string, keyof typeof OPERATORS> = {
  gptbot: 'openai',
  'chatgpt-user': 'openai',
  'oai-searchbot': 'openai',
  claudebot: 'anthropic',
  'claude-user': 'anthropic',
  'claude-searchbot': 'anthropic',
  perplexitybot: 'perplexity',
  'perplexity-user': 'perplexity',
  'google-extended': 'google',
  'applebot-extended': 'apple',
  'meta-externalagent': 'meta',
  'meta-externalfetcher': 'meta',
  amazonbot: 'amazon',
  bytespider: 'bytedance',
  'mistralai-user': 'mistral',
  'cohere-ai': 'cohere',
  duckassistbot: 'duckduckgo',
  keenablebot: 'keenable',
  'keenable-user': 'keenable',
  'meta-webindexer': 'meta',
  applebot: 'apple',
  reflectionbot: 'reflection',
  shapbot: 'parallel',
  exauser: 'exa',
  linkupbot: 'linkup',
};
// Whose site icon stands for a crawler (#56): its operator, plus the
// crawlers with no operator record above.
const BOT_BRAND: Record<string, string> = { ccbot: 'commoncrawl', diffbot: 'diffbot', desearchbot: 'desearch' };

/** The crawler's site icon, as a path under public/ (bot-icons/), or null when there is none. */
export function botIcon(bot: string): string | null {
  const brand = BOT_OPERATOR[bot] ?? BOT_BRAND[bot];
  const file = brand ? BOT_ICON_FILES[brand] : undefined;
  return file ? `bot-icons/${file}` : null;
}

// Each operator's most recognisable brand colour, for the country border its
// fetch lights up (#83). Brands whose identity is black or white take their
// best-known accent instead, so the line shows on the dark globe.
const BRAND_COLORS: Record<string, string> = {
  openai: '#10A37F', // ChatGPT green
  anthropic: '#D97757', // Claude orange
  perplexity: '#20808D', // Perplexity turquoise
  google: '#4285F4', // Google blue
  apple: '#A2AAAD', // Apple silver
  meta: '#0081FB', // Meta blue
  amazon: '#FF9900', // Amazon orange
  bytedance: '#3C8CFF', // ByteDance blue
  mistral: '#FA520F', // Mistral orange
  cohere: '#FF7759', // Cohere coral
  duckduckgo: '#DE5833', // DuckDuckGo orange-red
  commoncrawl: '#2A6EBB', // Common Crawl blue
  diffbot: '#3BB273', // Diffbot green
  keenable: '#1E5EFF', // Keenable blue
  reflection: '#6B9A3C', // Reflection's dark green, lightened for the dark globe
  parallel: '#FB631B', // Parallel orange
  exa: '#4F5BFF', // Exa's blue, lightened for the dark globe
  linkup: '#D8DCE6', // Linkup is black and white: a light grey
  desearch: '#4C7DFF', // Desearch's blue, lightened
};

/**
 * Entities the listed agent rows fetch (#82; pass listedFetches): the globe
 * shows these at full detail from outside, like a selection, so a beam never
 * ends at a faded-out node.
 */
export function agentTargets(rows: AgentRow[]): Set<string> {
  const keys = new Set<string>();
  for (const { bot } of rows) if (bot.kind === 'entity' && bot.entity) keys.add(bot.entity);
  return keys;
}

/** The crawler's operator brand colour, or null when there is none. */
export function brandColor(bot: string): string | null {
  const brand = BOT_OPERATOR[bot] ?? BOT_BRAND[bot];
  return (brand && BRAND_COLORS[brand]) || null;
}

/** Operator key and record, or null when unknown. */
export function operatorOf(bot: string): [string, Operator] | null {
  const key = BOT_OPERATOR[bot];
  return key ? [key, OPERATORS[key]] : null;
}

/** Small stable hash in [0, 1), so a key keeps its jitter or offset across polls. */
export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

// Six operators sit within 60 km of each other in the Bay Area; at globe scale
// they would stack into one point, so their satellites spread on a small ring.
// The ring is full: a later one gets a `spot` beside it, so no satellite moves.
const BAY = ['openai', 'anthropic', 'perplexity', 'google', 'apple', 'meta'];
/** Degrees between an operator's own bots, which share its headquarters. */
const SIBLING_R = 2.2;
/** Where a bot with no known operator waits: near the north pole, never over a guessed city. */
const UNKNOWN_LAT = 85;

/** `at` moved by `r` degrees in direction `a` (radians), longitude scaled so the step is even on the sphere. */
function offset([lat, lon]: [number, number], r: number, a: number): [number, number] {
  const la = Math.max(-89, Math.min(89, lat + r * Math.sin(a)));
  return [la, lon + (r * Math.cos(a)) / Math.max(0.3, Math.cos((la * Math.PI) / 180))];
}

/**
 * Where a bot's satellite hovers (#154): over its operator's headquarters,
 * whatever it fetched and wherever the request came from, so a bot is always
 * in one place. Bay Area operators spread on a small ring. An operator's bots
 * spread round its spot by their fixed order in BOT_OPERATOR, never by which
 * bots a poll holds, so a new bot moves no other. A bot with no known
 * operator, listed or not, sits near the north pole at an angle from its id.
 * The tier's orbit height is applied by the scene.
 */
export function agentSpot(bot: string): { at: [number, number]; operator: string | null } {
  const op = operatorOf(bot);
  if (!op) return { at: [UNKNOWN_LAT, hash(bot) * 360 - 180], operator: null };
  const [key, { name, hq, spot }] = op;
  const b = BAY.indexOf(key);
  const ring = (b / BAY.length) * Math.PI * 2;
  const home: [number, number] = b < 0 ? (spot ?? hq) : [37.6 + 6 * Math.sin(ring), -122.2 + 7.5 * Math.cos(ring)];
  const siblings = Object.keys(BOT_OPERATOR).filter((k) => BOT_OPERATOR[k] === key);
  const at = siblings.length < 2 ? home : offset(home, SIBLING_R, (siblings.indexOf(bot) / siblings.length) * Math.PI * 2);
  return { at, operator: name };
}


export interface LiveReader {
  country: string; // ISO 3166-1 alpha-2
  city: string;
  post: number | null;
}

export interface LiveBot {
  bot: string;
  route: string;
  kind: 'post' | 'entity' | 'index';
  post?: number | null;
  entity?: string;
  seconds_ago: number;
  /** ISO alpha-2 of where the request came from, when the blog knows (plugin >= 1.22.0). */
  country?: string;
}

export interface LiveSnapshot {
  generated: string;
  window_minutes: number;
  readers_status: 'ok' | 'not-configured' | 'error';
  readers: LiveReader[];
  bots: LiveBot[];
}

export type LiveBySite = Partial<Record<Site, LiveSnapshot>>;

/** Rows the AI agents panel lists; the scene flashes only these (#83). */
export const AGENT_ROWS = 5;

export interface AgentRow {
  id: string;
  site: Site;
  bot: LiveBot;
}

/**
 * Every agent row the AI agents panel can show, in its order (#83): the blog in
 * view only, newest first, rows whose post or entity `resolves` rejects left
 * out, deduplicated by row id (the newest fetch wins). The panel and the scene
 * both select from this, so a flash never goes to a row the panel lacks.
 */
export function agentRows(data: LiveBySite | null, mode: string, resolves: (site: Site, bot: LiveBot) => boolean): AgentRow[] {
  const seen = new Set<string>();
  const rows: AgentRow[] = [];
  const scoped = (Object.entries(data ?? {}) as [Site, LiveSnapshot | undefined][]).filter(([site]) => mode === 'both' || site === mode);
  const all = scoped.flatMap(([site, snap]) => (snap?.bots ?? []).map((bot) => ({ site, bot })));
  for (const { site, bot } of all.sort((x, y) => x.bot.seconds_ago - y.bot.seconds_ago)) {
    if (!resolves(site, bot)) continue;
    const id = `b:${site}:${bot.bot}:${bot.route}:${bot.post ?? bot.entity}`;
    if (seen.has(id)) continue;
    seen.add(id);
    rows.push({ id, site, bot });
  }
  return rows;
}

/** A row resolves when its post (keyed `post:<site>:<id>`) or its entity is in the graph. */
export const fetchResolver =
  (posts: { has(key: string): boolean }, nodes: { has(key: string): boolean }) =>
  (site: Site, bot: LiveBot): boolean =>
    bot.kind === 'post' ? !!bot.post && posts.has(`post:${site}:${bot.post}`) : bot.kind === 'entity' && !!bot.entity && nodes.has(bot.entity);

/** The agent rows the panel lists: the first AGENT_ROWS of agentRows. */
export function listedFetches(data: LiveBySite | null, mode: string, resolves: (site: Site, bot: LiveBot) => boolean): AgentRow[] {
  return agentRows(data, mode, resolves).slice(0, AGENT_ROWS);
}

const HOSTS: Record<Site, string> = { travelmemo: 'https://travelmemo.com', reisememo: 'https://reisememo.ch' };

/** How often the globe polls the live feed: 5 s above the feed's snapshot life (webmemo-schema 1.23.7, #138). */
export const LIVE_POLL_MS = 20_000;

/**
 * A blog's request, body included, gives up after this: below the poll interval, so one stalled
 * blog cannot hold back the other or the next poll (Codex on #144).
 */
export const LIVE_TIMEOUT_MS = 12_000;

/**
 * Both blogs' snapshots; a blog whose route is missing, down or too slow is simply absent.
 * `signal` aborts both requests (Live switched off).
 */
export async function fetchLive(opts: { signal?: AbortSignal; timeoutMs?: number; fetcher?: typeof fetch } = {}): Promise<LiveBySite> {
  const { signal, timeoutMs = LIVE_TIMEOUT_MS, fetcher = fetch } = opts;
  const out: LiveBySite = {};
  await Promise.all([
    citiesReady(),
    ...(Object.keys(HOSTS) as Site[]).map(async (site) => {
      try {
        const timeout = AbortSignal.timeout(timeoutMs);
        // A new query each poll: Reisememo's nginx cache replays the whole response for up to 50 s,
        // max-age included, but treats a new query as a new key (entity-map#597). PHP's own
        // snapshot still limits GA4 builds to one per SNAPSHOT_TTL.
        const url = `${HOSTS[site]}/wp-json/webmemo-schema/v1/live?t=${Date.now()}`;
        const r = await fetcher(url, { cache: 'no-store', signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
        if (r.ok) out[site] = (await r.json()) as LiveSnapshot;
      } catch {
        // offline or not deployed yet: the layer just shows nothing for this blog
      }
    }),
  ]);
  return out;
}

/** Swiss cities for the Swiss-only demo; '' is a reader GA4 gave no city for. */
const SWISS_DEMO: [string, string][] = [['CH', 'Zurich'], ['CH', 'Bern'], ['CH', 'Basel'], ['CH', 'Lucerne'], ['CH', 'Geneva'], ['CH', 'Lausanne'], ['CH', 'St. Gallen'], ['CH', 'Zurich'], ['CH', '']];

/**
 * The fixed agent fetches of ?live=demo-shots (#135), one per camera case, newest
 * first so live follow takes the topic: a topic on the wheel, an interior entity
 * away from it, a country that starts on the far side of the globe from home,
 * and an entity whose interior shot falls back on a phone. #154 appends three,
 * after the #135 four so its recipe holds: an OKF article fetch too far from its
 * agent to frame both (Travelmemo's Sossusvlei post), a place far below its
 * agent's headquarters, so the outside shot raises a stand-in (#82), and an OKF
 * article fetch whose two ends fit one shot (the San Francisco post). `country` is sent as the blogs send it
 * and ignored by the globe (#154).
 */
export const DEMO_SHOTS: { bot: string; entity?: string; post?: number; country: string }[] = [
  { bot: 'claudebot', entity: 'topics/architecture', country: 'US' },
  { bot: 'gptbot', entity: 'organizations/aman', country: 'US' },
  { bot: 'perplexitybot', entity: 'places/new-zealand', country: 'US' },
  // No interior shot fits on a phone, so it falls back outside there (#135); on desktop it goes inside.
  { bot: 'oai-searchbot', entity: 'organizations/wilderness-safaris', country: 'US' },
  { bot: 'claude-searchbot', post: 17101, country: 'US' },
  { bot: 'amazonbot', entity: 'places/namibia', country: 'US' },
  // An OKF article whose agent and destination fit in one outside shot (Codex on #157).
  { bot: 'chatgpt-user', post: 4448, country: 'US' },
];

/**
 * Made-up but plausible traffic for previews and recordings (?live=demo):
 * readers mostly from the DACH region on reisememo, more spread on travelmemo.
 * `swissOnly` (?live=demo-swiss) keeps every reader in Switzerland, so the Swiss lens is offered (#130).
 * `shots` (?live=demo-shots) swaps the random agents for DEMO_SHOTS; pass a fixed seed with it
 * so every poll and every capture sees the same traffic.
 */
export function demoLive(graph: Graph, seed = Date.now(), swissOnly = false, shots = false): LiveBySite {
  let s = seed % 2147483647 || 1;
  const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  const countries: Record<Site, [string, string][]> = {
    reisememo: [['CH', 'Zurich'], ['CH', 'Bern'], ['CH', 'Basel'], ['DE', 'Munich'], ['DE', 'Berlin'], ['AT', 'Vienna'], ['CH', 'Lucerne']],
    travelmemo: [['US', 'New York'], ['US', 'San Francisco'], ['GB', 'London'], ['CA', 'Toronto'], ['AU', 'Sydney'], ['IN', 'Mumbai'], ['DE', 'Hamburg'], ['SG', 'Singapore']],
  };
  const entities = graph.nodes.filter((n) => n.class === 'places' || n.class === 'topics').map((n) => n.key);
  const out: LiveBySite = {};
  for (const site of ['travelmemo', 'reisememo'] as Site[]) {
    const posts = graph.posts.filter((p) => p.site === site);
    out[site] = {
      generated: new Date().toISOString(),
      window_minutes: 30,
      readers_status: 'ok',
      readers: Array.from({ length: site === 'reisememo' ? 14 : 10 }, () => {
        const [country, city] = pick(swissOnly ? SWISS_DEMO : countries[site]);
        return { country, city, post: rnd() < 0.9 ? pick(posts).id : null };
      }),
      bots: shots
        ? site === 'travelmemo'
          ? DEMO_SHOTS.filter((b) => (b.post ? posts.some((p) => p.id === b.post) : graph.nodes.some((n) => n.key === b.entity))).map((b, i) =>
              b.post
                ? { ...b, route: 'okf', kind: 'post' as const, seconds_ago: 60 + i * 120 }
                : { ...b, route: 'ontology', kind: 'entity' as const, seconds_ago: 60 + i * 120 },
            )
          : []
        : Array.from({ length: 4 }, () => {
            const bot = pick(Object.keys(TIERS));
            const entity = rnd() < 0.3;
            // Crawlers mostly run in US cloud regions, some in Europe and Asia.
            const country = pick(['US', 'US', 'US', 'IE', 'DE', 'SG', 'NL']);
            return entity
              ? { bot, route: 'ontology', kind: 'entity' as const, entity: pick(entities), seconds_ago: Math.floor(rnd() * 1800), country }
              : { bot, route: 'okf', kind: 'post' as const, post: pick(posts).id, seconds_ago: Math.floor(rnd() * 1800), country };
          })
    };
  }
  return out;
}

// Cities GA4 names (only where granular location is allowed: Switzerland), from
// public/cities.json (scripts/build-cities.mjs, GeoNames CC BY 4.0). Loaded once.
let cities: Record<string, Record<string, [number, number]>> | null = null;
let citiesLoading: Promise<void> | null = null;

/**
 * Load the city table once; a missing file just leaves readers at their country.
 * A stalled request is aborted after 10 s and forgotten, so the next poll retries.
 */
export function loadCities(): Promise<void> {
  citiesLoading ??= fetch('cities.json', { signal: AbortSignal.timeout(10_000) })
    .then((r) => (r.ok ? r.json() : {}))
    .then((c) => void (cities = c))
    .catch(() => {
      citiesLoading = null;
    });
  return citiesLoading;
}

/**
 * Wait for the city table at most `ms`: it is optional, so a slow file must
 * never hold back the snapshots. Readers fall back to their country meanwhile
 * and move to their city on a later poll.
 */
export function citiesReady(ms = 3000): Promise<void> {
  return Promise.race([loadCities(), new Promise<void>((done) => setTimeout(done, ms))]);
}

/** Lower case, no accents, single spaces: how GA4 and GeoNames spellings meet. */
/** City names as the lookup compares them: no accents, lower case, single spaces. Also the reader-dot key. */
export const foldCity = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** [lat, lon] of a city GA4 named, or null when unknown (or the table is not loaded). */
export function cityCentre(alpha2: string, city: string): [number, number] | null {
  return (city && cities?.[alpha2]?.[foldCity(city)]) || null;
}

/** [lat, lon] of a country's centroid, by ISO alpha-2 code; null when the atlas lacks it. */
export function countryCentre(atlas: Atlas, alpha2: string): [number, number] | null {
  const numeric = alpha2ToNumeric(alpha2);
  const f = numeric ? atlas.features.find((x) => String(x.id) === numeric) : undefined;
  if (!f) return null;
  const [lon, lat] = geoCentroid(f);
  return [lat, lon];
}
