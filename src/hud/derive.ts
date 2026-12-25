import { LIVE_POLL_MS, agentRows, type BotTier, type LiveBySite, type LiveSnapshot } from '../data/live';
import type { SiteKey, SiteMode } from '../data/types';

export type ReadingRow = {
  id: string; kind: 'reader' | 'bot'; site: SiteKey; who: string; what: string; pick: string | null;
  tier?: BotTier; route?: string;
  /** The crawler's key (e.g. 'gptbot'), for its icon; bot rows only. */
  bot?: string;
};
const REGION_NAMES = (() => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' });
  } catch {
    return null; // very old browsers: codes stay
  }
})();

/**
 * Where a reader is, for the Now reading rows (#49): the country's English
 * name ("Germany", "Hamburg · Germany"). Swiss rows keep the short code
 * ("Bern · CH"): nearly all of them carry a city, and CH reads at a glance.
 */
export function readerPlace(country: string, city: string): string {
  const cc = country.toUpperCase();
  let name = cc;
  if (cc !== 'CH') {
    try {
      const full = REGION_NAMES?.of(cc);
      // ZZ is the code for "unknown region": the code says as much, and is shorter.
      if (full && cc !== 'ZZ') name = full;
    } catch {
      name = cc; // not a valid region code
    }
  }
  // City-states read once: "Singapore", not "Singapore · Singapore".
  return city && city.toLowerCase() !== name.toLowerCase() ? `${city} · ${name}` : name;
}

export const TIER_LABELS: Record<BotTier, string> = { training: 'training', search: 'indexing', user: 'for a user', other: 'other' };
/** `Other` holds bot fetches of a route the plugin does not define, such as an IndexNow key file (#192). */
export const SERVED_KEYS = ['HTML', 'JSON-LD', 'Entity page', 'EntityMap', 'llms.txt', 'OKF', 'Other'] as const;
export type Served = Record<(typeof SERVED_KEYS)[number], number>;
/**
 * What a bot fetch counts as (#192): any output but HTML, which counts GA4 page views only,
 * and JSON-LD, which ships inside the HTML and is never fetched on its own.
 */
export type BotServed = Exclude<(typeof SERVED_KEYS)[number], 'HTML' | 'JSON-LD'>;

/**
 * Live feed route → output (#122, #192), the route keys the plugin logs. `ontology` is a fetch of an
 * entity page (/ontology/places/…); "EntityMap" is only the EntityMap file itself (entitymap.json/.html).
 * The OKF classes: `okf` (a document), `okf-index` (the root index), `okf-dir` (a directory index),
 * `okf-flat` (a flat alias), `okf-moved` (a former path, redirected or gone) and `okf-sitemap`.
 */
const BOT_ROUTES: Record<string, BotServed> = {
  ontology: 'Entity page',
  'entitymap.json': 'EntityMap',
  'entitymap.html': 'EntityMap',
  llms: 'llms.txt',
  'llms.txt': 'llms.txt',
  'llms-full.txt': 'llms.txt',
  okf: 'OKF',
  'okf-index': 'OKF',
  'okf-dir': 'OKF',
  'okf-flat': 'OKF',
  'okf-moved': 'OKF',
  'okf-sitemap': 'OKF',
};
/** A category's llms.txt (`switzerland/llms.txt`), as the plugin's route_to_key accepts it. */
const CATEGORY_LLMS = /^[a-z0-9-]+\/llms\.txt$/;

/** The output a bot fetch counts as; a route the plugin does not define is Other, never HTML (Codex on #208). */
export function botServed(route?: string): BotServed {
  if (!route) return 'Other';
  if (Object.prototype.hasOwnProperty.call(BOT_ROUTES, route)) return BOT_ROUTES[route];
  return CATEGORY_LLMS.test(route) ? 'llms.txt' : 'Other';
}

/** A route's label for the agents panel: its output, or the raw name when unmapped. */
export function routeLabel(route?: string): string {
  if (!route) return '';
  const out = botServed(route);
  return out === 'Other' ? route : out;
}

export interface LiveStats {
  /** Page views per blog: GA4 Realtime presence rows, each a distinct country, city and page title (#119). */
  readers: Record<SiteKey, number>;
  total: number;
  /** Of `total`, the views on an article the graph knows, and the rest: both count feed rows, as `total` does (#119). */
  articles: number;
  other: number;
  bots: number;
  served: Served;
}
/** Reader count per mode, one point of the sparkline. */
export type Sample = Record<SiteMode, number>;

const scoped = (data: LiveBySite, mode: SiteMode) =>
  (Object.entries(data) as [SiteKey, LiveSnapshot][]).filter(([site]) => mode === 'both' || site === mode);

/** Whether a reader row's post is an article the explorer can show; the default trusts any post ID. */
export type IsArticle = (site: SiteKey, post: number | null) => boolean;
const anyPost: IsArticle = (_site, post) => post != null;

/**
 * Counts of page views (a country, city and page title, not a person) and bot fetches in scope.
 * `isArticle` must be the test the Now reading rows use, so the breakdown and the list agree (#119).
 */
export function liveStats(data: LiveBySite, mode: SiteMode, isArticle: IsArticle = anyPost): LiveStats {
  const readers: Record<SiteKey, number> = { travelmemo: 0, reisememo: 0 };
  let articles = 0;
  const served = Object.fromEntries(SERVED_KEYS.map((k) => [k, 0])) as Served;
  let bots = 0;
  for (const [site, snap] of scoped(data, mode)) {
    readers[site] = snap.readers.length;
    // Every page view is HTML served, an article or not (homepage, archives): the strip counts them all (#119).
    served.HTML += snap.readers.length;
    // Count every matched row, not the deduplicated list entries: two GA4 titles of one post are two views of an article.
    for (const r of snap.readers) if (isArticle(site, r.post)) articles++;
    for (const b of snap.bots) {
      bots++;
      // A bot fetch is never an HTML page view: the page cache serves articles without logging them,
      // so an unmapped route goes to Other, not HTML (#192).
      served[botServed(b.route)]++;
    }
  }
  const total = readers.travelmemo + readers.reisememo;
  return { readers, total, articles, other: total - articles, bots, served };
}

/** A no-break space: keeps a share label and its value together when the Served strip wraps. */
export const NBSP = String.fromCharCode(160);

/** system.json's retrieval_share buckets, in the order the share line names them (entity-map#563). */
const SHARE_BUCKETS: [string, string][] = [
  ['pages', 'Pages'],
  ['ontology', 'Ontology pages'],
  ['okf', 'OKF'],
  ['llms', 'llms.txt'],
  ['entitymap', 'EntityMap'],
];

/** What the 30-day estimate counts and leaves out (#192): it answers a different question than the live counts. */
export const ESTIMATE_SCOPE =
  'Successful AI-crawler requests to both blogs, cache-served pages included, images excluded. Not counted: challenged or blocked requests, days without data, and people who arrive from AI tools.';

/** The 30-day estimate under Served: a heading naming its window, and each bucket's share. */
export type ShareEstimate = { head: string; parts: string };

/**
 * The 30-day block under Served (#122, #192): each bucket's share of AI-crawler requests,
 * cache-served pages included, images excluded. The exporter writes whole percents
 * and 0.5 for a positive share below one, so 0.5 reads "<1%" and a measured zero "0%".
 * The heading names the window and its end (`as_of`), so identical splits of different
 * dates read apart and the block can't pass for part of the live counts (Codex on #123).
 * Null when the field is absent (older file, offline) or holds no bucket.
 */
export function shareEstimate(system?: { as_of?: string; window_days?: number; retrieval_share?: Record<string, number> } | null): ShareEstimate | null {
  const share = system?.retrieval_share;
  if (!share) return null;
  const parts = SHARE_BUCKETS.filter(([k]) => typeof share[k] === 'number').map(([k, label]) => sharePart(label, share[k]));
  if (parts.length === 0) return null;
  return { head: shareHead(system?.window_days ? `${system.window_days}-day estimate` : 'Estimate', system?.as_of), parts: parts.join(' · ') };
}

/** "OKF 6%", kept on one line; the exporter's 0.5 marks a positive share below one percent. */
const sharePart = (label: string, n: number) => `${label.split(' ').join(NBSP)}${NBSP}${n > 0 && n < 1 ? '<1' : Math.round(n)}%`;

/** A share line's heading: what it is, and the day its window ends. */
function shareHead(name: string, asOf?: string): string {
  const end = asOfDay(asOf);
  return end ? `${name} · through ${end}` : name;
}

/** Assistants whose exporter label is not just their name in lower case. */
const ASSISTANT_NAMES: Record<string, string> = { chatgpt: 'ChatGPT', deepseek: 'DeepSeek', notebooklm: 'NotebookLM', meta: 'Meta AI', you: 'You.com' };

/** "gemini" → "Gemini"; a label that is a host ("copy.ai") stays as it is. */
const assistantName = (key: string) => ASSISTANT_NAMES[key] ?? (key.includes('.') ? key : key.charAt(0).toUpperCase() + key.slice(1));

/** What the AI referral line counts (#240). Requests, not people. */
export const REFERRAL_SCOPE =
  'Article requests that arrived with an AI assistant’s link tag or referrer, on days with enough log coverage. These are requests, not people: reloads and browser prefetches can count. Clicks without a recognized link tag or referrer are missed. Assistants with few requests are grouped under Others.';

/**
 * Each assistant's share of observed AI-referred article requests (#240, entity-map#572), in the
 * exporter's order: largest first, Others last. Null until the exporter publishes the field,
 * which it does only once enough days and requests were counted.
 */
export function referralShares(system?: { as_of?: string; window_days?: number; ai_referral_share?: Record<string, number> } | null): ShareEstimate | null {
  const parts = Object.entries(system?.ai_referral_share ?? {})
    .filter(([, n]) => typeof n === 'number' && n > 0)
    .map(([k, n]) => sharePart(assistantName(k), n));
  if (parts.length === 0) return null;
  return { head: shareHead(system?.window_days ? `${system.window_days}-day AI referrals` : 'AI referrals', system?.as_of), parts: parts.join(' · ') };
}

/** "Dec 3" from system.json's "2026-12-03"; empty when absent or not a date. */
function asOfDay(asOf?: string): string {
  if (!asOf || !/^\d{4}-\d{2}-\d{2}$/.test(asOf)) return '';
  const d = new Date(`${asOf}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/**
 * The AI agents panel's note when its list is empty (Codex on #123): with fetches
 * counted but none pointing at an article or entity (EntityMap or llms.txt files),
 * say so rather than claim nothing was seen. Null when the list has rows.
 */
export function agentsNote(rows: number, fetches: number): string | null {
  if (rows > 0) return null;
  return fetches > 0 ? 'No live fetches with a map target' : 'No live fetches seen in the last 30 min';
}

/** The AI agents panel's count (#192): "5 of 12 fetches" when the list shows fewer rows than were counted. */
export function agentsCount(shown: number, fetches: number): string {
  const noun = fetches === 1 ? 'fetch' : 'fetches';
  return shown > 0 && shown < fetches ? `${shown} of ${fetches} ${noun}` : `${fetches} ${noun}`;
}

/**
 * A Served count as the strip and hub label write it (#192): JSON-LD ships inside the
 * HTML and is never fetched on its own, so it reads "in HTML" rather than a zero.
 */
export function servedText(key: (typeof SERVED_KEYS)[number], n: number): string {
  return key === 'JSON-LD' ? 'in HTML' : String(n);
}

/** The Served groups (#192): GA4 page views apart from the bot fetches the live feed saw. */
export const SERVED_GROUPS = [
  { label: 'Page views (GA4)', keys: ['HTML', 'JSON-LD'] },
  { label: 'Bot fetches seen', keys: ['Entity page', 'EntityMap', 'llms.txt', 'OKF', 'Other'] },
] as const satisfies readonly { label: string; keys: readonly (typeof SERVED_KEYS)[number][] }[];

/** A Now reading row's id: one per blog, place and article. */
export const readerRowId = (site: SiteKey, r: { country: string; city: string; post: number | null }) => `r:${site}:${r.country}:${r.city}:${r.post}`;

/**
 * When this viewer first observed each reader row (#147): the poll, and the row's
 * place in that poll's response. The feed has no arrival time, so this is the
 * only "newest" there is. `site` lets a blog without readers this poll keep its rows.
 */
export type FirstSeen = Map<string, { site: SiteKey; poll: number; pos: number }>;

/**
 * Each blog's resolvable reader row ids in feed order, for blogs whose readers
 * came back usable (`readers_status` ok). A blog missing or in error is left
 * out, so observeReaders keeps its rows. Both blogs count, whatever the filter.
 */
export function readerIds(data: LiveBySite, resolves: (site: SiteKey, post: number) => boolean): Partial<Record<SiteKey, string[]>> {
  const out: Partial<Record<SiteKey, string[]>> = {};
  for (const [site, snap] of Object.entries(data) as [SiteKey, LiveSnapshot | undefined][])
    if (snap?.readers_status === 'ok') out[site] = snap.readers.filter((r) => r.post !== null && resolves(site, r.post)).map((r) => readerRowId(site, r));
  return out;
}

/**
 * First-seen state after a poll (#147). A blog in `ids` replaces its rows: rows
 * already seen keep their entry, new ones get `poll` and their place in the whole
 * batch (both blogs, in the order given), gone ones leave (so a row that returns later counts as new). A blog not
 * in `ids` keeps its rows as they were.
 */
export function observeReaders(prev: FirstSeen, ids: Partial<Record<SiteKey, string[]>>, poll: number): FirstSeen {
  const next: FirstSeen = new Map();
  for (const [id, seen] of prev) if (!(seen.site in ids)) next.set(id, seen);
  // One position across the whole batch (Codex on #148): rows of both blogs first seen in
  // the same poll never tie, so the blogs answering in another order cannot swap them.
  let pos = 0;
  for (const [site, list] of Object.entries(ids) as [SiteKey, string[]][])
    for (const id of list) {
      if (!next.has(id)) next.set(id, prev.get(id) ?? { site, poll, pos });
      pos++;
    }
  return next;
}

/**
 * Reader rows newest observed first (#147): later poll first, then the place
 * the row had in the poll it was first seen in, so a feed that only reorders
 * rows leaves the list as it was. Rows without an entry lead, in given order.
 */
export function byFirstSeen(rows: ReadingRow[], seen: FirstSeen): ReadingRow[] {
  const key = (r: ReadingRow) => seen.get(r.id) ?? { poll: Infinity, pos: 0 };
  return [...rows].sort((a, b) => key(b).poll - key(a).poll || key(a).pos - key(b).pos);
}

/**
 * Every row id the live feed holds, both blogs, resolvable or not (#170): what "already
 * observed" means for arrivals, so a blog filter or the graph loading late never makes
 * an old row look new. Same ids as the panels' rows.
 */
export function feedRowIds(data: LiveBySite): string[] {
  const readers = (Object.entries(data) as [SiteKey, LiveSnapshot | undefined][]).flatMap(([site, snap]) => (snap?.readers ?? []).map((r) => readerRowId(site, r)));
  return [...readers, ...agentRows(data, 'both', () => true).map((r) => r.id)];
}

/** How long a newly observed row keeps its arrival cue (#170): the 1 s flicker plus a beat. */
export const ARRIVE_MS = 1400;

/** Shared empty set: no row is arriving. */
export const NONE: ReadonlySet<string> = new Set();

/**
 * The row ids of each healthy feed stream (#170): `<site>:readers` when that blog's readers
 * came back ok, `<site>:bots` whenever its snapshot came back. Every row, resolvable or not,
 * so the graph loading late never makes an old row look new. Same ids as the panels' rows.
 */
export function feedStreams(data: LiveBySite): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [site, snap] of Object.entries(data) as [SiteKey, LiveSnapshot | undefined][]) {
    if (!snap) continue;
    if (snap.readers_status === 'ok') out.set(`${site}:readers`, snap.readers.map((r) => readerRowId(site, r)));
    out.set(`${site}:bots`, agentRows({ [site]: snap }, site, () => true).map((r) => r.id));
  }
  return out;
}

/** The last healthy observation of each stream, for arrivals (#170). */
export type FeedBaseline = ReadonlyMap<string, ReadonlySet<string>>;

/**
 * Rows newly observed in this poll (#170), per stream. A stream seen for the first time is
 * seeded silently (everything was already there when we looked). A stream missing or in
 * error this poll keeps its last healthy baseline, so rows coming back after an outage are
 * not new; a row that left a healthy snapshot and returns later is.
 */
export function observeArrivals(prev: FeedBaseline, data: LiveBySite): { baseline: FeedBaseline; fresh: Set<string> } {
  const baseline = new Map(prev);
  const fresh = new Set<string>();
  for (const [stream, ids] of feedStreams(data)) {
    const before = prev.get(stream);
    if (before) for (const id of ids) if (!before.has(id)) fresh.add(id);
    baseline.set(stream, new Set(ids));
  }
  return { baseline, fresh };
}

/**
 * The arrivals to cue in what is on screen now (#170): only in the scope (blog filter, view,
 * phone cards) they were observed in, so a filter change or a remount inside the cue window
 * never replays the animation on rows that were already there.
 */
export function cuedArrivals(state: { ids: ReadonlySet<string>; scope: string }, scope: string): ReadonlySet<string> {
  return state.scope === scope ? state.ids : NONE;
}

/** Rows Now reading shows at most. */
export const READING_MAX = 5;

/**
 * The note under the Now reading rows (#119): how many rows the five-row cap hides
 * (a row is a place and an article, so one article read in six cities is six rows),
 * or why the list is empty while the counter is not. Null when the list says it all.
 */
export function readingNote(rows: number, pageViews: number): string | null {
  if (rows > READING_MAX) return `Showing ${READING_MAX} of ${rows}`;
  if (rows === 0 && pageViews === 0) return 'Nothing in the last 30 min';
  // The explorer only knows that no view matched an article, not that none was on one.
  if (rows === 0) return `${pageViews} page ${pageViews === 1 ? 'view' : 'views'}, none matched to an article`;
  return null;
}

/** "3 article views · 21 other page views" under the counter (#119): one article read in three places is three views (#170). */
export function breakdownLine(articles: number, other: number): string {
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  return `${n(articles, 'article view', 'article views')} · ${n(other, 'other page view', 'other page views')}`;
}

export function sampleOf(data: LiveBySite): Sample {
  const n = (mode: SiteMode) => liveStats(data, mode).total;
  return { both: n('both'), travelmemo: n('travelmemo'), reisememo: n('reisememo') };
}

/** Sparkline bars: one per poll, 13 minutes of them whatever the poll interval (39 at 20 s; 26 at 30 s before #138). */
export const SPARK_BARS = Math.round((13 * 60_000) / LIVE_POLL_MS);

/** A full sparkline's worth of deterministic points before the first sample, so ?live=demo previews look alive. */
export function demoHistory(first: Sample): Sample[] {
  const wobble = (i: number) => 1 + 0.22 * Math.sin(i * 1.9 + 0.7) + 0.12 * Math.sin(i * 4.3 + 2.1);
  return Array.from({ length: SPARK_BARS - 1 }, (_, i) => ({
    both: Math.max(1, Math.round(first.both * wobble(i))),
    travelmemo: Math.max(1, Math.round(first.travelmemo * wobble(i + 3))),
    reisememo: Math.max(1, Math.round(first.reisememo * wobble(i + 7))),
  }));
}

/** Rounded percentages that always sum to 100. */
export const shareOf = (part: number, total: number): [number, number] => {
  const a = Math.round((100 * part) / total);
  return [a, 100 - a];
};
