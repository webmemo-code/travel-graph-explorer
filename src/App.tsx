import { liveStatus } from './hud/liveStatus';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { GraphScene, type CameraKeyframe, type View } from './three/GraphScene';
import { Lens } from './Lens';
import { SYSTEM_INFO } from './systemInfo';
import { TOUR, stopFor, tourLayout, type TourLayout } from './tour';
import { postKey } from './data/globe';
import { readSelect, withParam, withSelect } from './hud/deeplink';
import { CoveragePanel } from './hud/CoveragePanel';
import { SIDES, defaultOrder, filterShows, gapViewFor, isCoverageFilter, isGapScope, unlinkedPosts, type CoverageFilter, type CoverageOrder, type GapScope, type GapView, type Side } from './data/coverage';
import { loadAtlas, type Atlas } from './data/atlas';
import { agentRows, botName, citiesReady, demoLive, fetchLive, fetchResolver, LIVE_POLL_MS, tierOf, type LiveBySite, type LiveSnapshot } from './data/live';
import { AgentsPanel } from './hud/AgentsPanel';
import { ReadersPanel, ReadersStrip, ReadingPanel } from './hud/ReadersPanel';
import { ServedStrip } from './hud/ServedStrip';
import { CardDots } from './hud/CardDots';
import { TopBar } from './hud/TopBar';
import { ARRIVE_MS, NONE, SPARK_BARS, byFirstSeen, cuedArrivals, observeArrivals, type FeedBaseline, demoHistory, liveStats, observeReaders, readerIds, readerPlace, readerRowId, sampleOf, referralShares, shareEstimate, shareOf, type FirstSeen, type IsArticle, type ReadingRow, type Sample } from './hud/derive';
import { useMedia } from './hud/useMedia';
import { SwissLensPanel } from './hud/SwissLensPanel';
import { SWISS_LEAVING, destinationResolver, swissLens, swissStatus } from './hud/swissLens';
import { LEAVE_MS, initialSwiss, rememberDismissed, swissPhase } from './hud/swissPhase';
import { articleView, type ArticleDetail } from './hud/articleDetail';
import { TRACE_NOTE, TRACE_STATUS, traceRows } from './hud/articleTrace';
import { enqueue, headListed, mayFly, nextFollow, visitorOf, type Baseline, type CameraHold } from './hud/follow';
import { READER_COLOR, TIER_COLORS } from './three/live';
import { installSound, sound } from './sound';
import { CLASS_COLORS, CLASS_NAMES, PERF_RANK, cooccurring, descendants, labelFor, needKey, needOf, placeTree, postsFor, postsForNeed, slugTitle, statsFor } from './data/model';
import type { Changes, Graph, GraphNode, GraphPost, Perf, SiteKey, SiteMode, SystemNumbers } from './data/types';

const PERF_TEXT: Record<Perf, string> = {
  top10: 'Top 10% in search',
  top25: 'Top 25% in search',
  active: 'Gets clicks',
  seen: 'Shown, not yet clicked',
  none: 'No search data',
};
const STATUS_TEXT: Record<string, string> = {
  hub: 'Hub: 5+ articles in its branch',
  covered: 'Covered',
  thin: 'Thin: 1-2 articles',
  orphan: 'Orphan: no article yet',
};
const MODES: { key: SiteMode; label: string }[] = [
  { key: 'both', label: 'Both' },
  { key: 'travelmemo', label: 'travelmemo.com EN' },
  { key: 'reisememo', label: 'reisememo.ch DE' },
];
const VIEWS: { key: View; label: string }[] = [
  { key: 'graph', label: '◍ Globe' },
  { key: 'system', label: '⬡ How it works' },
];
type Insets = { top: number; right: number; bottom: number; left: number };

const SITE_NAME = { travelmemo: 'Travelmemo', reisememo: 'Reisememo' };

interface Credit {
  image: string;
  kind?: string;
  file: string;
  license: string;
  artist: string | null;
  source: string;
}

export default function App() {
  const [graph, setGraph] = useState<Graph | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    // system.json is optional: without it "How it works" falls back to even sizes.
    const system = fetch('system.json')
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    fetch('graph.json')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`graph.json: HTTP ${r.status}`))))
      .then(async (g: Graph) => setGraph({ ...g, system: await system }))
      .catch((e: Error) => setError(e.message));
  }, []);
  if (error) return <div className="splash">Could not load the graph: {error}</div>;
  if (!graph) return <div className="splash">Loading the ontology…</div>;
  return <Viewer graph={graph} />;
}

// Article titles, H2 outlines and (#149) excerpt, update date and Markdown link
// (public/headings.json), loaded the first time an article or a search needs them;
// until then titles come from the URL slug.
let DETAILS: Record<string, ArticleDetail> = {};
let detailsRequested = false;
const detailOf = (p: GraphPost): ArticleDetail | undefined => DETAILS[`${p.site}:${p.id}`];
const titleOf = (p: GraphPost) => detailOf(p)?.title || slugTitle(p.url);
/** The tab's sessionStorage; null where reading it throws (blocked storage). */
const sessionStore = (): Storage | null => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};

function Viewer({ graph }: { graph: Graph }) {
  const host = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<GraphScene | null>(null);
  const [mode, setMode] = useState<SiteMode>('both');
  // ?select=<key> opens with that node or article selected (an unknown key is ignored).
  const [selected, setSelected] = useState<string | null>(() =>
    readSelect(location.search, (k) => Object.prototype.hasOwnProperty.call(SYSTEM_INFO, k) || graph.nodes.some((n) => n.key === k) || graph.posts.some((p) => postKey(p) === k || (p.cluster !== '_unclustered' && needKey(p.cluster) === k))),
  );
  const [hover, setHover] = useState<{ key: string; x: number; y: number } | null>(null);
  // ?coverage[=<filter>] opens the Coverage list (#192); an unknown filter shows all.
  const [coverage, setCoverage] = useState<CoverageFilter | null>(() => {
    const q = new URLSearchParams(location.search);
    if (!q.has('coverage')) return null;
    const f = q.get('coverage');
    return isCoverageFilter(f) ? f : 'all';
  });
  useEffect(() => {
    window.history.replaceState(window.history.state, '', withParam(location.href, 'coverage', coverage));
  }, [coverage]);
  // The list's sort lives here, not in the panel: a phone unmounts the panel while the details
  // sheet is open, and the review must resume where it was (Codex on #211).
  const [coverageSort, setCoverageSort] = useState<CoverageOrder>(() => defaultOrder(coverage ?? 'all'));
  const pickFilter = (f: CoverageFilter) => {
    // The unlinked and changed filters show other numbers in the blog columns, so each opens with its own order.
    if (filterShows(f) !== 'stats' || (coverage && filterShows(coverage) !== 'stats') || coverageSort.by === 'total') setCoverageSort(defaultOrder(f));
    setCoverage(f);
  };
  // What changed since an earlier snapshot (#231), written by the build and read when Coverage first
  // opens: undefined while loading, null when it cannot be read (the dev server has no such file).
  const changesRequested = useRef(false);
  const [changes, setChanges] = useState<Changes | null | undefined>(undefined);
  const coverageOpen = coverage !== null;
  useEffect(() => {
    if (!coverageOpen || changesRequested.current) return;
    changesRequested.current = true;
    fetch('changes.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((c: Changes | null) => setChanges(c?.schema === 'ontology-cube/changes@1' ? c : null))
      .catch(() => setChanges(null));
  }, [coverageOpen]);
  // ?unlinked=en|de|both with ?select=<entity>: the details list that blog's unlinked articles (#230),
  // whatever blog the globe shows. It belongs to one entity and ends with its selection.
  const [gapView, setGapView] = useState<GapView | null>(() => {
    const scope = new URLSearchParams(location.search).get('unlinked');
    return selected && isGapScope(scope) && graph.nodes.some((n) => n.key === selected) ? { key: selected, scope } : null;
  });
  const gapHere = gapViewFor(gapView, selected);
  const gapScope = gapHere?.scope ?? null;
  useEffect(() => {
    setGapView((v) => gapViewFor(v, selected));
  }, [selected]);
  useEffect(() => {
    window.history.replaceState(window.history.state, '', withParam(location.href, 'unlinked', gapScope));
  }, [gapScope]);
  // The entity whose row opened the details: Close details puts focus back on that row. Apart from
  // returnRowRef, which also steers the camera and light for live rows.
  const coverageReturnRef = useRef<{ key: string; scope?: GapScope } | null>(null);
  const [query, setQuery] = useState('');
  const [, setDetailsLoaded] = useState(false);
  const [tourStep, setTourStep] = useState<number | null>(null);
  // The stop whose shot the camera has reached: caption and highlight follow it, not the button press.
  const [shownStep, setShownStep] = useState<number | null>(null);
  // A system-card deeplink (?select=sys:jsonld) opens in the system scene, where that card lives.
  const [view, setView] = useState<View>(() =>
    selected && Object.prototype.hasOwnProperty.call(SYSTEM_INFO, selected) ? 'system' : 'graph',
  );
  // Read by the tour effect without re-running it when the stop itself changes the view.
  const viewRef = useRef(view);
  viewRef.current = view;
  const byKey = useMemo(() => new Map(graph.nodes.map((n) => [n.key, n])), [graph]);
  const posts = useMemo(() => new Map(graph.posts.map((p) => [postKey(p), p])), [graph]);
  // Cylinder heights show AI fetches only when the snapshot carries them (GraphScene falls back to height = width).
  const hasAi = useMemo(() => graph.nodes.some((n) => Object.values(n.sites).some((s) => s?.ai !== undefined)), [graph]);
  const [atlas, setAtlas] = useState<Atlas | null>(null);
  const [photoSrc, setPhotoSrc] = useState<Record<string, string>>({});
  const [credits, setCredits] = useState<Record<string, Credit>>({});
  const [closeups, setCloseups] = useState<Set<string>>(new Set());
  const [showCredits, setShowCredits] = useState(false);
  // Sound (#170): on by default, the viewer's mute remembered; clicks inside the app give one cue each.
  const muted = useSyncExternalStore(sound.subscribe, () => sound.muted);
  useEffect(() => installSound(document.getElementById('root') ?? document.body), []);
  // ?live turns the layer on at load; ?live=demo feeds it made-up traffic (previews, recordings);
  // ?live=demo-shots is the same traffic every load, with fixed agent fetches for camera captures (#135).
  const liveParam = new URLSearchParams(location.search).get('live');
  const [live, setLive] = useState(liveParam !== null);
  const [liveState, setLiveState] = useState<LiveBySite | null>(null);
  // Reader count per poll this session, for the sparkline (last 26).
  const [history, setHistory] = useState<Sample[]>([]);
  // When this viewer first saw each reader row, both blogs (#147): orders the reading list only.
  const [firstSeen, setFirstSeen] = useState<FirstSeen>(() => new Map());
  // Rows newly observed in the latest poll, both blogs (#170): they flicker in, then the set clears.
  // Each arrival is tied to the display scope it was observed in (cuedArrivals), so a filter change or a
  // phone card coming back inside the cue window doesn't replay it (Codex on #173).
  const [fresh, setFresh] = useState<{ ids: ReadonlySet<string>; scope: string }>({ ids: NONE, scope: '' });
  const arrivalBaseRef = useRef<FeedBaseline>(new Map());
  const scopeRef = useRef('');
  useEffect(() => {
    if (!liveState) {
      arrivalBaseRef.current = new Map();
      setFresh({ ids: NONE, scope: '' });
      return;
    }
    const { baseline, fresh: ids } = observeArrivals(arrivalBaseRef.current, liveState);
    arrivalBaseRef.current = baseline;
    if (!ids.size) return;
    setFresh({ ids, scope: scopeRef.current });
    const t = setTimeout(() => setFresh({ ids: NONE, scope: '' }), ARRIVE_MS);
    return () => clearTimeout(t);
  }, [liveState]);
  useEffect(() => {
    fetch('atlas/articles.json')
      .then((r) => r.json())
      .then((a) => setPhotoSrc(a.src ?? {}))
      .catch(() => {});
    fetch('identity/credits.json')
      .then((r) => r.json())
      .then(setCredits)
      .catch(() => {});
    fetch('closeups/index.json')
      .then((r) => r.json())
      .then((a: string[]) => setCloseups(new Set(a)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const scene = new GraphScene(host.current!, graph, {
      onHover: (key, x, y) => setHover(key ? { key, x, y } : null),
      onSelect: (key) => {
        setTourStep(null);
        setSelected(key);
      },
      onCue: (cue) => sound.play(cue),
    });
    sceneRef.current = scene;
    // Dev only: camera captures read the scene's shot report (#135, docs/screens/135).
    if (import.meta.env.DEV) (window as unknown as { __scene?: GraphScene }).__scene = scene;
    // Borders are a 750 KB asset: the globe works without them, so load after.
    loadAtlas(graph)
      .then((a) => {
        setAtlas(a);
        scene.setAtlas(a);
      })
      .catch((e) => console.warn('atlas:', e));
    if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { cube: scene, pick: setSelected });
    return () => scene.dispose();
  }, [graph]);

  useEffect(() => {
    sceneRef.current?.setMode(mode);
  }, [mode]);
  useEffect(() => {
    if (!live) {
      sceneRef.current?.setLive(null);
      setLiveState(null);
      setFirstSeen(new Map());
      return;
    }
    let stop = false;
    const abort = new AbortController(); // Live off: drop the requests in flight
    let polls = 0;
    let busy = false; // one poll at a time: a slow one is never overtaken, so older data never lands last (#138)
    const load = async () => {
      if (busy) return;
      busy = true;
      try {
        await poll();
      } finally {
        busy = false;
      }
    };
    const poll = async () => {
      let data: LiveBySite;
      if (liveParam === 'demo' || liveParam === 'demo-swiss' || liveParam === 'demo-shots') {
        await citiesReady();
        const shots = liveParam === 'demo-shots';
        data = demoLive(graph, shots ? 135 : Date.now(), liveParam === 'demo-swiss', shots);
      } else {
        data = await fetchLive({ signal: abort.signal });
      }
      if (stop) return;
      setLiveState(data);
      const ids = readerIds(data, (site, post) => posts.has(`post:${site}:${post}`));
      const n = ++polls;
      setFirstSeen((prev) => observeReaders(prev, ids, n));
      if (Object.keys(data).length) {
        const now = sampleOf(data);
        setHistory((h) => [...(h.length || !liveParam?.startsWith('demo') ? h : demoHistory(now)), now].slice(-SPARK_BARS));
      }
      sceneRef.current?.setLive(data);
    };
    load();
    // 20 s, 5 s above the feed's own snapshot life (webmemo-schema 1.23.7, #138): each poll finds a fresh one.
    const id = setInterval(load, LIVE_POLL_MS);
    return () => {
      stop = true;
      abort.abort();
      clearInterval(id);
    };
  }, [live, graph, posts, liveParam]);
  useEffect(() => {
    sceneRef.current?.setView(view);
  }, [view]);
  // A live row picked in the reading lists: which origin -> destination curve to frame.
  const pairRef = useRef<string | null>(null);
  // The live row that opened the details sheet, for focus on Close details (#170).
  const returnRowRef = useRef<string | null>(null);
  // The control that opened the sheet (a row, a search field, a chip), for focus on Close details (#170).
  const openerRef = useRef<HTMLElement | null>(null);
  // What the tour last selected: closing the tour on it keeps the shot instead of flying to it.
  const tourSelRef = useRef<string | null | undefined>(undefined);
  // Close details (#170): deselect without flying home, so the camera stays on what was shown.
  const keepShotRef = useRef(false);
  useEffect(() => {
    if (tourStep !== null) return;
    const quiet = keepShotRef.current || (tourSelRef.current !== undefined && selected === tourSelRef.current);
    keepShotRef.current = false;
    tourSelRef.current = undefined;
    sceneRef.current?.select(selected, !quiet, { pair: pairRef.current ?? undefined });
    pairRef.current = null;
    // The address bar follows the selection, so the view can be shared; replace, not push, so Back leaves the app.
    window.history.replaceState(window.history.state, '', withSelect(location.href, selected));
  }, [selected, tourStep]);
  useEffect(() => {
    // A need lists articles too (#152): a ?select=need: deeplink opens with real titles, not slugs.
    // So does a list of unlinked articles (#230), which an editor reads by title.
    if (detailsRequested || (!query && !live && !gapScope && !(selected && (posts.has(selected) || needOf(selected))))) return;
    detailsRequested = true;
    fetch('headings.json')
      .then((r) => r.json())
      .then((d: { posts: Record<string, ArticleDetail> }) => {
        DETAILS = d.posts ?? {};
        setDetailsLoaded(true);
        if (sceneRef.current) {
          sceneRef.current.titleOf = titleOf;
          sceneRef.current.refreshLiveNames();
        }
      })
      .catch(() => {
        detailsRequested = false; // offline or missing: slug titles stay
      });
  }, [query, selected, posts, live, gapScope]);

  // Reader rows (feed order; the reading list re-sorts its copy, #147) and AI agent rows (newest first); each row flies to what is
  // being read. Only page views on an article the graph knows become rows; the
  // counter shows the rest as other pages (#119). A row is a place and page, not a person.
  const reading = useMemo(() => {
    const readers: ReadingRow[] = [];
    const bots: ReadingRow[] = [];
    if (!liveState) return { readers, bots };
    const seen = new Set<string>();
    const push = (list: ReadingRow[], row: ReadingRow) => {
      if (seen.has(row.id)) return;
      seen.add(row.id);
      list.push(row);
    };
    const scoped = Object.entries(liveState).filter(([site]) => mode === 'both' || site === mode) as [SiteKey, LiveSnapshot][];
    for (const [site, snap] of scoped)
      for (const r of snap.readers) {
        const p = r.post ? posts.get(`post:${site}:${r.post}`) : undefined;
        if (p) push(readers, { id: readerRowId(site, r), kind: 'reader', site, who: readerPlace(r.country, r.city), what: titleOf(p), pick: postKey(p) });
      }
    // One selector with the scene (agentRows): blog scope, resolvable rows, dedup, order (#83).
    for (const { id, site, bot: b } of agentRows(liveState, mode, fetchResolver(posts, byKey))) {
      const p = b.kind === 'post' ? posts.get(`post:${site}:${b.post}`) : undefined;
      const n = b.kind === 'entity' ? byKey.get(b.entity!) : undefined;
      push(bots, {
        id,
        kind: 'bot',
        site,
        who: botName(b.bot),
        bot: b.bot,
        tier: tierOf(b.bot),
        route: b.route,
        what: p ? titleOf(p) : labelFor(n!, site),
        pick: p ? postKey(p) : n!.key,
      });
    }
    return { readers, bots };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveState, mode, posts, byKey, DETAILS]);

  // Swiss lens (#130): offered while every reader in scope is in Switzerland and the
  // inset can render (atlas loaded, no tour: Codex on #131); it says why and fades out
  // when that stops (swissPhase). Never moves the camera.
  const swissWhy = swissStatus(liveState, mode);
  const swissOk = live && view === 'graph' && atlas !== null && tourStep === null && swissWhy === 'swiss';
  /** Why the inset is closing, from the feed itself (Codex on #131); read at fade time for the announcement. */
  const swissReason = swissWhy === 'swiss' ? 'Swiss-only activity can no longer be confirmed' : SWISS_LEAVING[swissWhy];
  const swissReasonRef = useRef(swissReason);
  swissReasonRef.current = swissReason;
  const [swissState, swissDispatch] = useReducer(swissPhase, null, () => initialSwiss(sessionStore()));
  const [swissNote, setSwissNote] = useState('');
  // Announce an automatic opening only; focus and camera stay where they are.
  const swissWasClosed = useRef(true);
  useEffect(() => {
    if (swissState.phase === 'open' && swissWasClosed.current && swissState.auto)
      setSwissNote('Swiss lens opened. All reported reader activity in the current view is from Switzerland.');
    swissWasClosed.current = swissState.phase === 'closed';
  }, [swissState.phase, swissState.auto]);
  // Live off, another view or the tour: the lens has nothing to show there, so it closes outright.
  const touring = tourStep !== null;
  useEffect(() => {
    if (!live || view !== 'graph' || touring) {
      swissDispatch({ type: 'close' });
      // Clear the opening announcement, so the next automatic opening is a new text to announce (Codex on #159).
      setSwissNote('');
    }
  }, [live, view, touring]);
  useEffect(() => {
    if (swissState.phase === 'leaving' && !swissState.expired) {
      const id = setTimeout(() => swissDispatch({ type: 'expire' }), LEAVE_MS);
      return () => clearTimeout(id);
    }
    // The fade's animationend never comes while the inset is hidden (tour): end it anyway.
    if (swissState.phase === 'fading') {
      const id = setTimeout(() => swissDispatch({ type: 'faded' }), 1500);
      return () => clearTimeout(id);
    }
  }, [swissState.phase, swissState.expired]);
  useEffect(() => {
    // ?debug: inject a feed by hand, e.g. to watch the Swiss lens fade on mixed traffic.
    if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { setLiveState });
  }, []);
  /**
   * Focus after the inset goes. Closed by hand: its button, still offered. Faded: the
   * Live pill (the button leaves with eligibility, a frame later), and only when focus
   * was lost, never pulled away from where the reader went.
   */
  const focusAfterSwiss = useCallback((faded: boolean) => {
    requestAnimationFrame(() => {
      const lost = !document.activeElement || document.activeElement === document.body;
      if (faded && !lost) return;
      const btn = faded ? null : document.getElementById('swiss-lens-btn');
      (btn ?? document.querySelector<HTMLElement>('.live-pill'))?.focus();
    });
  }, []);
  /** Closed by the reader (✕, Escape on the inset or its button, the button): no automatic opening this session. */
  const closeSwiss = useCallback(() => {
    swissDispatch({ type: 'dismiss' });
    rememberDismissed(sessionStore());
    focusAfterSwiss(false);
  }, [focusAfterSwiss]);
  const swissFaded = useCallback(() => {
    swissDispatch({ type: 'faded' });
    setSwissNote(`Swiss lens closed: ${swissReasonRef.current.charAt(0).toLowerCase()}${swissReasonRef.current.slice(1)}.`);
    focusAfterSwiss(true);
  }, [focusAfterSwiss]);
  const swissHold = useCallback((held: boolean) => swissDispatch({ type: 'hold', held }), []);
  const swissOpen = swissState.phase !== 'closed';
  const swiss = useMemo(() => {
    if (!atlas || !liveState) return null;
    return swissLens(liveState, mode, destinationResolver(posts, byKey, placeTree(graph), atlas));
  }, [atlas, liveState, mode, posts, byKey, graph]);
  /** The inset is actually on screen: the button is pressed only then (Codex on #131). */
  const swissShown = tourStep === null && swissOpen && swiss !== null && atlas !== null;

  // Live follow (#44): after each poll, fly to the newest observed row's pair.
  // The followed row is not a selection: selecting would pause following.
  const [follow, setFollow] = useState(true);
  const [followed, setFollowed] = useState<string | null>(null);
  const baselineRef = useRef<Baseline | null>(null);
  const followedRef = useRef<string | null>(null);
  followedRef.current = followed;
  // New rows waiting for their shot (#138), oldest first: each flies once the camera is free and
  // the last followed shot has been on screen for FOLLOW_DWELL_MS; rows that left the lists drop.
  const queueRef = useRef<string[]>([]);
  const readingRef = useRef(reading);
  readingRef.current = reading;
  /** The globe's light for a listed row (#107): orange for a reader, jade for an agent. */
  const lightFor = (id: string) => {
    const { readers, bots } = readingRef.current;
    const row = readers.find((r) => r.id === id) ?? bots.find((r) => r.id === id);
    if (row) sceneRef.current?.showVisitor(visitorOf(row));
  };
  /** Fly to the first queued row still listed, if the last shot has dwelt long enough; it leaves the queue unless the camera is busy. */
  const followNext = () => {
    const scene = sceneRef.current;
    const { row, queue } = headListed(queueRef.current, readingRef.current.readers, readingRef.current.bots);
    queueRef.current = queue;
    if (!scene || !row || !mayFly(scene.followSettledAt, performance.now())) return;
    const r = scene.followPair(row.id);
    if (r === 'busy') return; // retried by the loop below
    queueRef.current = queue.slice(1);
    if (r === 'started') {
      setFollowed(row.id);
      lightFor(row.id); // a flight that waited shows its visitor's light when it starts
    }
  };
  useEffect(() => {
    // A new blog filter or live switched off: start over, and leave a followed pair for home.
    baselineRef.current = null;
    queueRef.current = [];
    if (followedRef.current) sceneRef.current?.resetView();
    setFollowed(null);
  }, [mode, live]);
  useEffect(() => {
    if (!liveState) return;
    const light = sceneRef.current?.visitorLight ?? 'reader';
    const { row, rows, baseline } = nextFollow(baselineRef.current, reading.readers, reading.bots, Object.keys(liveState) as SiteKey[], light);
    baselineRef.current = baseline;
    // Two lights (#107): while the camera follows, the light changes as each queued shot starts
    // (followNext), so it stays with the visitor framed (Codex on #144). With Follow off, or paused by a
    // selection or the tour, the newest visitor's light at once. In a poll with both kinds new, the kind
    // that differs from the current light leads.
    const following = follow && tourStep === null && !selected;
    if (row && !following) sceneRef.current?.showVisitor(visitorOf(row));
    // Every new row waits its turn (#138), not just the first of the poll; rows that left the lists make room.
    const listed = (id: string) => reading.readers.some((r) => r.id === id) || reading.bots.some((r) => r.id === id);
    queueRef.current = enqueue(queueRef.current, rows.map((r) => r.id), listed);
    if (!following) return;
    followNext();
    // Only a new snapshot triggers a flight; the other values are read as they are then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveState]);
  // Check the queue once a second, so the next row flies as soon as the camera is free and the
  // last shot has dwelt, between polls too.
  useEffect(() => {
    if (!follow || tourStep !== null || selected) return;
    const id = setInterval(followNext, 1000);
    return () => clearInterval(id);
    // followNext (and lightFor) read refs only; the interval restarts when following becomes possible again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [follow, tourStep, selected]);

  // Search: every query word must start a word of the name ("zer" finds Zermatt,
  // not SwitZERland; "park weggis" finds the Park Weggis article). Entities rank
  // a name that starts with the query first, then more articles.
  const q = query.trim().toLowerCase();
  const terms = q.split(/\s+/).filter(Boolean);
  const matches = (text: string) => {
    const words = text.toLowerCase().split(/[\s\-'(/&.,:]+/);
    return terms.length > 0 && terms.every((t) => words.some((w) => w.startsWith(t)));
  };
  const hits = useMemo(() => {
    if (!terms.length) return [];
    const starts = (n: GraphNode) => [n.label.en, n.label.de, n.id].some((t) => t.toLowerCase().startsWith(q));
    return graph.nodes
      .filter((n) => matches(`${n.label.en} ${n.label.de} ${n.id}`))
      .sort((a, b) => +starts(b) - +starts(a) || (statsFor(b, mode)?.posts ?? 0) - (statsFor(a, mode)?.posts ?? 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, graph, mode]);
  // Articles by their title (the permalink slug), best search performers first.
  const postHits = useMemo(() => {
    if (!terms.length) return [];
    return postsFor(graph, mode)
      .filter((p) => matches(`${titleOf(p)} ${titleOf(p)}`))
      .sort((a, b) => PERF_RANK[b.perf] - PERF_RANK[a.perf]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, graph, mode, DETAILS]);
  // Up to 4 entities and 4 articles; whichever kind is missing gives its room to the other.
  const shownHits = hits.slice(0, postHits.length ? 4 : 8);
  const shownPosts = postHits.slice(0, 8 - shownHits.length);
  // One list in screen order for the combobox (#170): entities, then articles.
  const hitKeys = [...shownHits.map((n) => n.key), ...shownPosts.map(postKey)];
  const [activeHit, setActiveHit] = useState(0);
  useEffect(() => setActiveHit(0), [q, mode]);
  useEffect(() => {
    sceneRef.current?.setFilter(q ? new Set(hits.map((n) => n.key)) : null, hits[0]?.key ?? null);
  }, [hits, q]);
  const pickHit = (key: string, row?: string) => {
    setFollowed(null);
    returnRowRef.current = row ?? null; // Close details puts focus back on this row (#170)
    const el = document.activeElement;
    openerRef.current = el instanceof HTMLElement && el !== document.body ? el : null;
    if (row) lightFor(row); // a clicked reader turns the globe orange, a clicked agent jade (#107)
    pairRef.current = row ?? null;
    // Another row with the same destination: selected stays put, so frame it here.
    if (row && key === selected && tourStep === null) {
      sceneRef.current?.select(key, true, { pair: row });
      pairRef.current = null;
    }
    setTourStep(null);
    setQuery('');
    setSelected(key);
  };

  // Guided tour (#45): one cancellable transition per step. Each stop has a
  // canonical shot, worked out once in order, so Back lands where Next did.
  const landscape = useMedia('(orientation: landscape) and (max-height: 520px)');
  const mobile = useMedia('(max-width: 767px)') || landscape;
  const layout = tourLayout(mobile, landscape);
  // The caption and highlight switch when the shot is reached; a stale or
  // cancelled transition never runs on, and Close keeps the current shot.
  // Shots are fixed per layout, so Back lands where Next did; turning the phone
  // mid-tour recomputes them and reframes the current stop (#106).
  const tourShotsRef = useRef<{ layout: TourLayout; shots: CameraKeyframe[] } | null>(null);
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (tourStep === null) {
      scene.setTour(false);
      setShownStep(null);
      tourShotsRef.current = null;
      return;
    }
    scene.setTour(true);
    queueRef.current = []; // live follow resumes with the next new visitor, not an old one
    if (!tourShotsRef.current) tourSelRef.current = selected;
    if (tourShotsRef.current?.layout !== layout) {
      const shots: CameraKeyframe[] = [];
      for (const stop of TOUR) shots.push(scene.tourShot(stopFor(stop, layout), shots[shots.length - 1]));
      tourShotsRef.current = { layout, shots };
    }
    const shots = tourShotsRef.current.shots;
    const step = tourStep;
    const stop = TOUR[step];
    const stopView = stop.view ?? 'graph';
    setView(stopView);
    let current = true;
    void scene.tourFly(stopView, shots[step]).then((r) => {
      // Another step or Close took over; or the shot never started, so it was not reached.
      if (!current || r === 'refused') return;
      scene.select(stop.select ?? null, false);
      tourSelRef.current = stop.select ?? null;
      setSelected(stop.select ?? null);
      setShownStep(step);
      // Cancelled by a drag: show the stop, but leave the camera to the user.
      if (r === 'done') scene.tourDrift(shots[step + 1]);
    });
    return () => {
      current = false;
    };
    // selected is read only to remember what to return to; the step and the layout drive the tour.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tourStep, layout]);

  const totals = useMemo(() => {
    const nodes = graph.nodes.filter((n) => statsFor(n, mode));
    return {
      entities: nodes.length,
      posts: postsFor(graph, mode).length,
      hubs: nodes.filter((n) => statsFor(n, mode)!.status === 'hub').length,
      orphans: nodes.filter((n) => statsFor(n, mode)!.status === 'orphan').length,
    };
  }, [graph, mode]);

  const node = selected ? byKey.get(selected) ?? null : null;
  const post = selected ? posts.get(selected) ?? null : null;
  const info = selected ? SYSTEM_INFO[selected] : undefined;
  const need = needOf(selected);
  const hoverNode = hover ? byKey.get(hover.key) : undefined;
  const hoverPost = hover ? posts.get(hover.key) : undefined;
  const hoverInfo = hover ? SYSTEM_INFO[hover.key] : undefined;

  const noTour = tourStep === null;
  const showLive = view === 'graph' && live;
  const sheetOpen = noTour && !!(node || post || info || need);
  // Swiss lens auto-open (#156) never covers a panel the reader selected (Codex on #156, #159):
  // the place Lens (the inset replaces it) or, on a phone, the details sheet. An inset that
  // opened by itself yields to one, then opens again once it is gone, if still eligible.
  const swissCovers = (node?.class === 'places' && view === 'graph') || (mobile && sheetOpen);
  const swissAutoOk = swissOk && !swissCovers;
  useEffect(() => swissDispatch({ type: 'eligible', eligible: swissOk, autoOpen: swissAutoOk }), [swissOk, swissAutoOk]);
  useEffect(() => {
    if (!swissCovers) return;
    swissDispatch({ type: 'yield' });
    setSwissNote('');
  }, [swissCovers]);
  const cardsShown = mobile && noTour && !sheetOpen;
  // Panels in the phone's swipe row, named for the tabs under them (#170); the peek and tabs only when there is more than one.
  const coverageShown = coverage !== null && view === 'graph' && noTour;
  // Between phone and wide desktop the list and a right-hand panel leave the globe no room
  // (Codex on #211): Coverage hides the AI agents panel, and steps aside while details are open.
  const narrow = useMedia('(max-width: 1099px)') && !mobile;
  const coverageLeft = coverageShown && !(narrow && sheetOpen);
  const cardLabels = [...(coverageShown ? ['Coverage'] : []), ...(showLive ? ['Reading', 'AI agents', 'Served', 'Legend'] : ['Legend'])];
  const cardCount = cardLabels.length;
  // What is on screen, for arrival cues (#170): the blog filter, the view and whether the phone cards are up.
  const displayScope = `${mode}|${view}|${cardsShown}`;
  scopeRef.current = displayScope;
  const cued = cuedArrivals(fresh, displayScope);
  const servedShown = showLive && noTour && !mobile;
  // The same test as the Now reading rows: an article the graph knows (#119).
  const isArticle = useCallback<IsArticle>((site, post) => post != null && posts.has(`post:${site}:${post}`), [posts]);
  const stats = useMemo(() => liveStats(liveState ?? {}, mode, isArticle), [liveState, mode, isArticle]);
  const series = useMemo(() => history.map((s) => s[mode]), [history, mode]);
  // The projection hub at the wheel's centre shows what was served while Live is on (#88).
  useEffect(() => {
    sceneRef.current?.setServed(live && liveState ? stats.served : null, mode);
  }, [live, liveState, stats, mode]);
  const split = mode === 'both' && stats.total > 0 ? shareOf(stats.readers.travelmemo, stats.total) : null;

  // The Lens pops up over the globe's lower part without changing the HUD insets: interior shots keep clear of it (#135).
  const setLensCover = useCallback((top: number | null) => sceneRef.current?.setCover(top), []);

  // Tell the camera how much of the viewport the HUD covers, and publish the bar/strip sizes to CSS.
  const appRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLElement>(null);
  const leftRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const servedRef = useRef<HTMLElement>(null);
  const stripRef = useRef<HTMLElement>(null);
  const cardsRef = useRef<HTMLDivElement>(null);
  // The swipe card in view: kept here, as the cards unmount while a details sheet is open (#170).
  const [cardIdx, setCardIdx] = useState(0);
  const refocusRef = useRef(false);
  const closeDetails = () => {
    sceneRef.current?.holdCamera();
    keepShotRef.current = true;
    refocusRef.current = true;
    setSelected(null);
  };
  // Focus never falls to the page (#170). A sheet that opened while its opener unmounted (a phone
  // row) takes focus on Close details. After closing: the row that opened it, else the opener if it
  // is still there, else the card tab in view, the search field or the phone search button.
  useEffect(() => {
    if (sheetOpen) {
      const el = document.activeElement;
      // Not on load from a shared link (?select=), only after the reader opened something.
      const opened = openerRef.current || returnRowRef.current;
      if (opened && (!el || el === document.body || !el.isConnected)) document.querySelector<HTMLElement>('.sheet-close')?.focus();
      return;
    }
    if (!refocusRef.current) return;
    refocusRef.current = false;
    const id = returnRowRef.current;
    const cov = coverageReturnRef.current;
    coverageReturnRef.current = null;
    const covTr = cov ? document.querySelector<HTMLElement>(`[data-cov="${CSS.escape(cov.key)}"]`) : null;
    const covRow = covTr?.querySelector<HTMLElement>(`button[data-side="${cov?.scope}"]`) ?? covTr?.querySelector<HTMLElement>('button') ?? null;
    covRow?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const row = covRow ?? (id ? document.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"] button`) : null);
    const opener = openerRef.current?.isConnected ? openerRef.current : null;
    const fallback = ['.card-dots button.on', 'input.search', '.topbar button[aria-label="Search"]'].map((q) => document.querySelector<HTMLElement>(q)).find(Boolean);
    (row ?? opener ?? fallback)?.focus();
  }, [sheetOpen, selected]);
  useEffect(() => {
    const app = appRef.current;
    if (!app) return;
    const sheet = app.querySelector<HTMLElement>(':scope > .details');
    const els = [barRef.current, leftRef.current, rightRef.current, servedRef.current, stripRef.current, cardsRef.current, sheet];
    const rect = (el: HTMLElement | null) => el?.getBoundingClientRect() ?? null;
    let last = '';
    const measure = () => {
      const bar = rect(barRef.current);
      const strip = rect(stripRef.current);
      app.style.setProperty('--bar-bottom', `${bar?.bottom ?? 68}px`);
      app.style.setProperty('--served-h', `${rect(servedRef.current)?.height ?? 40}px`);
      app.style.setProperty('--strip-bottom', `${strip?.bottom ?? bar?.bottom ?? 68}px`);
      const tops = [servedRef.current, cardsRef.current, sheet].flatMap((el) => rect(el)?.top ?? []);
      const lc = leftRef.current?.childElementCount ? rect(leftRef.current) : null;
      const rc = rightRef.current?.childElementCount ? rect(rightRef.current) : null;
      // On its side a phone keeps every panel in the left half: the globe gets the right half.
      const side = matchMedia('(orientation: landscape) and (max-height: 520px)').matches;
      const halfEdge = Math.max(0, ...[bar, strip, rect(cardsRef.current), rect(sheet)].flatMap((r) => (r ? [r.right] : [])));
      const insets: Insets = side ? { top: 8, bottom: 8, left: halfEdge + 8, right: 0 } : {
        top: Math.max(bar?.bottom ?? 0, strip?.bottom ?? 0) + 8,
        bottom: tops.length ? Math.max(0, innerHeight - Math.min(...tops)) : 0,
        left: lc ? lc.right : 0,
        right: rc ? Math.max(0, innerWidth - rc.left) : 0,
      };
      const sig = JSON.stringify(insets);
      if (sig === last) return;
      last = sig;
      (sceneRef.current as (GraphScene & { setSafeArea?: (i: Insets) => void }) | null)?.setSafeArea?.(insets);
    };
    const ro = new ResizeObserver(measure);
    for (const el of els) if (el) ro.observe(el);
    addEventListener('resize', measure);
    measure();
    return () => {
      ro.disconnect();
      removeEventListener('resize', measure);
    };
  }, [graph, mobile, landscape, showLive, sheetOpen, noTour]);

  // Search as an autocomplete combobox (#170, WAI-ARIA APG): arrows move the highlight,
  // Enter picks the highlighted result, Escape clears (and on a phone closes the search).
  const hitsOpen = !!query.trim();
  const optId = (i: number) => `search-opt-${i}`;
  const option = (key: string, i: number, body: ReactNode) => (
    <li
      key={key}
      id={optId(i)}
      role="option"
      aria-selected={i === activeHit}
      className={i === activeHit ? 'active' : ''}
      onMouseDown={(e) => e.preventDefault()} // keep focus in the input
      onMouseEnter={() => setActiveHit(i)}
      onClick={() => pickHit(key)}
    >
      {body}
    </li>
  );
  const searchEl = (
    <div className="search-box">
      <input
        className="search"
        placeholder="Search: Zermatt, hiking, an article…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          const n = hitKeys.length;
          if (e.key === 'ArrowDown' && n) {
            e.preventDefault();
            setActiveHit((activeHit + 1) % n);
          } else if (e.key === 'ArrowUp' && n) {
            e.preventDefault();
            setActiveHit((activeHit - 1 + n) % n);
          } else if (e.key === 'Enter' && hitKeys[activeHit]) {
            sound.play('click'); // Enter picks without a click event: the same one cue (#170)
            pickHit(hitKeys[activeHit]);
          }
          else if (e.key === 'Escape' && query) {
            e.stopPropagation(); // the first Escape clears; the next one closes the phone search
            setQuery('');
          }
        }}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={hitsOpen}
        aria-controls="search-hits"
        aria-activedescendant={hitsOpen && hitKeys.length ? optId(activeHit) : undefined}
        aria-label="Search places, topics and articles"
      />
      {hitsOpen && (
        <ul className="search-hits" id="search-hits" role="listbox" aria-label="Search results">
          {shownHits.map((n, i) =>
            option(
              n.key,
              i,
              <>
                <span className="dot" style={{ background: CLASS_COLORS[n.class] }} />
                {labelFor(n, mode)}
                <small>{CLASS_NAMES[n.class]}</small>
              </>,
            ),
          )}
          {shownPosts.map((p, j) =>
            option(
              postKey(p),
              shownHits.length + j,
              <>
                <span className="dot article" />
                {titleOf(p)}
                <small>{p.site === 'travelmemo' ? 'Article EN' : 'Article DE'}</small>
              </>,
            ),
          )}
          {!hitKeys.length && (
            <li className="none" role="presentation">
              No match
            </li>
          )}
        </ul>
      )}
    </div>
  );

  // Every details sheet starts with an explicit close that keeps the camera where it is (#170).
  // Open details or the tour hold the camera; the switch's status then reads "Held" (#169).
  const hold: CameraHold = tourStep !== null ? 'tour' : selected ? 'details' : null;
  // Live follow waits behind the hold: Close details and the tour say they resume it.
  const resumes = live && follow;
  const closeEl = (
    <button className="sheet-close" onClick={closeDetails}>
      <span aria-hidden>✕</span> Close details
      {/* What closing does to the held camera, said where phones can see it too (#169). */}
      {resumes && <span className="resume"> · camera follows again</span>}
    </button>
  );
  const detailsEl = noTour && (
    <>
      {node && <Details node={node} gapScope={gapScope} onGapScope={coverage === 'unlinked' || gapHere ? (scope) => setGapView({ key: node.key, scope }) : undefined} graph={graph} mode={mode} byKey={byKey} onPick={setSelected} atlas={atlas} close={closeEl} />}
      {post && <Article post={post} pair={post.pair ? posts.get(`post:${post.pair}`) : undefined} byKey={byKey} onPick={setSelected} photo={photoSrc[selected!]} close={closeEl} />}
      {need && <Need cluster={need} graph={graph} mode={mode} onPick={setSelected} close={closeEl} />}
      {info && (
        <aside className="hud details">
          {closeEl}
          <small style={{ color: '#FF8F00' }}>System layer</small>
          <h2>{info.title}</h2>
          <p className="lead">{info.text}</p>
          {selected === 'sys:google' && <p>Counted: {searchSplit(graph.system)}</p>}
          {info.links?.map((l) => (
            <p key={l.url}>
              <a className="ext" href={l.url} target="_blank" rel="noreferrer">
                {l.label} ↗
              </a>
            </p>
          ))}
        </aside>
      )}
    </>
  );

  const toggleFollow = () => {
    // Off means still: stop a follow flight or drift where it is. A hold stays as it is.
    if (follow && !hold) sceneRef.current?.stopFollow();
    queueRef.current = [];
    setFollow(!follow);
    setFollowed(null);
  };
  // Newest observed first for display only; Follow keeps reading.readers as the feed gives it (#147).
  const readingRows = useMemo(() => byFirstSeen(reading.readers, firstSeen), [reading.readers, firstSeen]);
  const readingPanel = <ReadingPanel rows={readingRows} pageViews={stats.total} onPick={pickHit} active={followed} follow={follow} hold={hold} onFollow={toggleFollow} fresh={cued} />;
  const retrievalShare = shareEstimate(graph.system);
  const referrals = referralShares(graph.system);
  const agentsPanel = <AgentsPanel rows={reading.bots} count={stats.bots} onPick={pickHit} active={followed} fresh={cued} scope={mode} />;

  const coverageEl = coverage !== null && (
    <CoveragePanel
      graph={graph}
      changes={changes}
      compact={mobile}
      mode={mode}
      filter={coverage}
      onFilter={pickFilter}
      sort={coverageSort}
      onSort={setCoverageSort}
      selected={selected}
      onPick={(key, scope) => {
        pickHit(key);
        setGapView(scope ? { key, scope } : null);
        coverageReturnRef.current = { key, scope };
      }}
      onClose={() => setCoverage(null)}
    />
  );
  const legendEl = (
      <details className={`hud legend${mobile ? "" : " bottom-left"}`} open>
        <summary>Legend</summary>
        <>
            {/* "How it works" shows no entity boxes, so their colour key would explain nothing there. */}
            {view !== 'system' &&
              Object.entries(CLASS_NAMES).map(([k, name]) => (
                <div key={k}>
                  <i style={{ background: CLASS_COLORS[k] }} /> {name}
                </div>
              ))}
            {view === 'graph' && live && (
              <div className="live-legend">
                <div>
                  <span>
                    <i style={{ background: READER_COLOR, borderRadius: '50%', color: READER_COLOR }} /> Reader now, one dot per reader city (at the city where GA4 names it, Switzerland; spread around the country centre elsewhere), with a line to where the article is set; a short hop when it stays nearby
                  </span>
                  <span>
                    <i className="line" /> Travelmemo read: solid line
                  </span>
                  <span>
                    <i className="line dashed" /> Reisememo read: dashed line
                  </span>
                </div>
                <div>
                  {(
                    [
                      ['training', 'AI training'],
                      ['search', 'Indexing for AI search'],
                      ['user', "AI on a user's behalf"],
                    ] as const
                  ).map(([tier, text]) => (
                    <span key={tier}>
                      <i className="diamond" style={{ borderColor: TIER_COLORS[tier] }} /> {text}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {view === 'graph' ? (
              // The colour keys stay in view; the prose folds away to save height.
              <details className="explain">
                <summary>How to read the map</summary>
                {live && (
                  <p>
                    A page view is a distinct country, city and page title in GA4 Realtime over the last 30 minutes, not a person.
                    Only views recorded while analytics is allowed count: a page opened before the visitor accepts analytics may be missing.
                    Under the count, page views split into articles and other pages: the homepage, archives, or titles the feed could
                    not match to an article. Now reading lists the article views, one row per place and article, five at a time.
                  </p>
                )}
                {live && (
                  <p>
                    Each satellite is an AI bot, placed near its operator's headquarters (approximate). Nearby satellites are spread
                    out for readability. One marked “location unknown”, near the north pole, means we don't have a confirmed city.
                    Positions don't show where requests came from. A ring on the skin is an article being read or fetched, where the
                    article is set; an entity an agent fetches lights up its own outline in the agent's colour.
                  </p>
                )}
                <p>
                Each dot is an article (<b style={{ color: '#FF9000' }}>EN</b> / <b style={{ color: '#989898' }}>DE</b>), at the place it is about.
                Every country carries two bars, orange for Travelmemo and grey for Reisememo, as tall as its article count on a log scale.
                A selected country is outlined. Places hang inside. Topics sit on a wheel in the middle, grouped by family;
                the more specific a topic, the further out. Companies sit over their headquarters. Each entity is a cylinder: width = our articles on it,
                {hasAi ? 'height = how often AI agents fetched it (a flat disc: not yet).' : 'height = width until AI fetch data arrives.'} Halo = top search performer · outline = no article yet.{' '}
                Select a place to open its lens and browse what is inside it.
                </p>
              </details>
            ) : (
              <p>Blog box volume = articles · Output height = items served, width = AI retrievals · AI readers are satellites, travelers dots, both sized by monthly readers (relative) · dashed beams run down to what they read · output heights, widths and reader sizes on a log scale</p>
            )}
        </>
        <button className="linkish credits-link" onClick={() => setShowCredits(!showCredits)}>
          Image credits
        </button>
      </details>
  );

  return (
    <div ref={appRef} className={`app${servedShown ? ' has-served' : ''}`}>
      <div ref={host} className="stage" />
      <p className="sr-only" role="status" aria-live="polite">
        {swissNote}
      </p>
      {/* Fog over the scene (#88): a tinted vignette per light, drifting cloud and grain; GraphScene sets --visitor. */}
      <div className="fog" aria-hidden="true">
        <i className="f-o" />
        <i className="f-b" />
        <i className="f-g" />
      </div>

      <TopBar
        ref={barRef}
        soundOn={!muted}
        onSound={() => sound.setMuted(!muted)}
        mobile={mobile}
        views={VIEWS}
        view={view}
        onView={setView}
        modes={MODES}
        mode={mode}
        onMode={setMode}
        live={live}
        onLive={() => setLive(!live)}
        liveStatus={liveStatus(liveState)}
        swiss={{
          shown: swissOk || swissShown,
          open: swissShown,
          onToggle: () => {
            if (swissShown) closeSwiss();
            else {
              swissDispatch({ type: 'open', eligible: swissOk });
              setSwissNote('');
            }
          },
        }}
        search={searchEl}
        onTour={() => setTourStep(0)}
        onReset={() => {
          setTourStep(null);
          setSelected(null);
          setQuery('');
          sceneRef.current?.resetView();
        }}
        totals={totals}
        coverage={{ open: coverage !== null, onToggle: () => (coverage === null ? pickFilter('all') : setCoverage(null)) }}
      />

      {!mobile && (
        <>
          <div ref={leftRef} className="left-col">
            {coverageLeft && coverageEl}
            {!coverageShown && showLive && <ReadersPanel scope={mode} total={stats.total} articles={stats.articles} other={stats.other} split={split} history={series} />}
            {!coverageShown && showLive && readingPanel}
            {!coverageShown && legendEl}
          </div>
          <div ref={rightRef} className="right-col">
            {showLive && !(narrow && coverageShown) && agentsPanel}
            {detailsEl}
          </div>
          {servedShown && (
            <div className="served-wrap">
              <ServedStrip scope={mode} ref={servedRef} served={stats.served} share={retrievalShare} referrals={referrals} />
            </div>
          )}
        </>
      )}

      {mobile && showLive && <ReadersStrip scope={mode} ref={stripRef} total={stats.total} articles={stats.articles} split={split} />}
      {mobile && detailsEl}
      {cardsShown && (
        <div ref={cardsRef} className={`hud-cards${cardCount > 1 ? ' multi' : ''}`}>
          {coverageShown && coverageEl}
          {showLive && readingPanel}
          {showLive && agentsPanel}
          {showLive && <ServedStrip scope={mode} served={stats.served} share={retrievalShare} referrals={referrals} list />}
          {legendEl}
        </div>
      )}
      {cardsShown && <CardDots cards={cardsRef} labels={cardLabels} active={cardIdx} onActive={setCardIdx} />}

      {showCredits && (
        <aside className="hud credits">
          <div className="row">
            <h2>Image credits</h2>
            <button onClick={() => setShowCredits(false)} aria-label="Close credits">
              ✕
            </button>
          </div>
          <p>
            Article photos: from the articles on travelmemo.com and reisememo.ch. Flags, coats of arms and logos: Wikimedia Commons via each
            entity's Wikidata record. Reader city positions: GeoNames (geonames.org, CC BY 4.0).
          </p>
          <ul>
            {Object.entries(credits)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([key, c]) => (
                <li key={key}>
                  <img src={c.image} alt="" />
                  <span>
                    <b>{byKey.get(key) ? labelFor(byKey.get(key)!, 'travelmemo') : key}</b>{' '}
                    <a href={c.source} target="_blank" rel="noreferrer">
                      {c.file}
                    </a>
                    {' · '}
                    {c.license}
                    {c.artist ? ` · ${c.artist}` : ''}
                  </span>
                </li>
              ))}
          </ul>
        </aside>
      )}

      {swissShown && swiss && atlas && (
        <SwissLensPanel
          lens={swiss}
          atlas={atlas}
          titleOf={(site, id) => {
            const p = posts.get(`post:${site}:${id}`);
            return p ? titleOf(p) : null;
          }}
          countryName={(key) => {
            const n = byKey.get(key);
            return n ? labelFor(n, mode) : key;
          }}
          onClose={closeSwiss}
          notice={swissState.phase === 'leaving' || swissState.phase === 'fading' ? swissReason : null}
          fading={swissState.phase === 'fading'}
          onHold={swissHold}
          onFaded={swissFaded}
          onCover={setLensCover}
        />
      )}

      {tourStep === null && view === 'graph' && node && node.class === 'places' && !swissShown && (
        <Lens
          node={node}
          graph={graph}
          mode={mode}
          byKey={byKey}
          onPick={setSelected}
          titleOf={titleOf}
          closeups={closeups}
          anchor={() => sceneRef.current?.screenPoint(node.key) ?? null}
          onCover={setLensCover}
        />
      )}

      {tourStep !== null && (
        <div className="hud tour">
          <small>
            {tourStep + 1} / {TOUR.length}
          </small>
          {/* The caption of the stop on screen; it dims while the camera travels to the next. */}
          <div className={shownStep === tourStep ? 'tour-text' : 'tour-text moving'} aria-live="polite">
            <h2>{TOUR[shownStep ?? tourStep].title}</h2>
            <p>{TOUR[shownStep ?? tourStep].text}</p>
          </div>
          <div className="row">
            <button disabled={tourStep === 0} onClick={() => setTourStep(tourStep - 1)}>
              ← Back
            </button>
            {tourStep < TOUR.length - 1 ? (
              <button className="primary" onClick={() => setTourStep(tourStep + 1)}>
                Next →
              </button>
            ) : (
              <button className="primary" onClick={() => setTourStep(null)}>
                Explore yourself
              </button>
            )}
            <button onClick={() => setTourStep(null)} aria-label="Close tour">
              ✕
            </button>
          </div>
          {resumes && <p className="tour-follow">Camera follow is held during the tour and resumes after it.</p>}
        </div>
      )}

      {hover && (hoverNode || hoverPost || hoverInfo) && (
        <div className="tip" style={{ left: hover.x + 14, top: hover.y + 14 }}>
          {hoverNode && (
            <>
              <b>{labelFor(hoverNode, mode)}</b>
              <span>
                {hoverNode.type} · {statsFor(hoverNode, mode)?.posts ?? 0} articles
              </span>
            </>
          )}
          {hoverPost && (
            <>
              <b>{titleOf(hoverPost)}</b>
              <span>
                {SITE_NAME[hoverPost.site]} · {PERF_TEXT[hoverPost.perf]}
              </span>
            </>
          )}
          {hoverInfo && <b>{hoverInfo.title}</b>}
        </div>
      )}
    </div>
  );
}

/** Which blogs answered; the counts live in the panels. */
function chipFor(n: GraphNode, label: string, onPick: (key: string) => void) {
  return (
    <button key={n.key} className="chip" style={{ borderColor: CLASS_COLORS[n.class] }} onClick={() => onPick(n.key)}>
      {label}
    </button>
  );
}

function Article({ post, pair, byKey, onPick, photo, close }: { post: GraphPost; pair?: GraphPost; byKey: Map<string, GraphNode>; onPick: (key: string) => void; photo?: string; close?: ReactNode }) {
  const entities = post.entities.map((k) => byKey.get(k)).filter(Boolean) as GraphNode[];
  const view = articleView(detailOf(post), post.url);
  const trace = traceRows(post, detailOf(post), pair, pair && titleOf(pair));
  return (
    <aside className="hud details">
      {close}
      {photo && <img className="hero" src={photo} alt="" loading="lazy" />}
      <small style={{ color: post.site === 'reisememo' ? '#989898' : '#FF9000' }}>Article · {SITE_NAME[post.site]}</small>
      <h2>{titleOf(post)}</h2>
      <div className="badges">
        <span className={`perf ${post.perf}`}>{PERF_TEXT[post.perf]}</span>
        {post.cluster !== '_unclustered' && (
          <button className="need" onClick={() => onPick(needKey(post.cluster))} title="All articles with this need">
            need: {post.cluster}
          </button>
        )}
        {view.updated && <span>{view.updated}</span>}
      </div>
      <p className="links">
        <a className="ext" href={post.url} target="_blank" rel="noreferrer">
          Read the article ↗
        </a>
        {view.markdown && (
          <a className="ext" href={view.markdown} target="_blank" rel="noreferrer" title="Open the article’s curated OKF document in Markdown">
            Read in Markdown ↗
          </a>
        )}
      </p>
      <section>
        <h3>Tagged with ({entities.length})</h3>
        {entities.map((n) => chipFor(n, labelFor(n, post.site), onPick))}
      </section>
      {view.inThisArticle && (
        <section>
          <h3>In this article</h3>
          {view.excerpt && <p className="excerpt">{view.excerpt}</p>}
          {view.outline.length > 0 && (
            <ol className="outline">
              {view.outline.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ol>
          )}
        </section>
      )}
      {/* What the snapshot shows about how this article is delivered (#192): text first, the mark repeats it. */}
      <section>
        <h3>Delivery trace</h3>
        <p className="trace-note">{TRACE_NOTE}</p>
        <ul className="trace">
          {trace.map((r) => (
            <li key={r.label} className={`trace-${r.status}`}>
              <span className="trace-mark" aria-hidden="true">
                {TRACE_STATUS[r.status].mark}
              </span>
              <span className="trace-label">{r.label}</span>
              <span className="trace-status">{TRACE_STATUS[r.status].text}</span>
              <span className="trace-detail">
                {r.href ? (
                  <a className="ext" href={r.href} target="_blank" rel="noreferrer">
                    {r.detail} ↗
                  </a>
                ) : r.pick ? (
                  <button className="linklike" onClick={() => onPick(r.pick!)}>
                    {r.detail}
                  </button>
                ) : (
                  r.detail
                )}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </aside>
  );
}

function Details({
  node,
  gapScope,
  onGapScope,
  graph,
  mode,
  byKey,
  onPick,
  atlas,
  close,
}: {
  node: GraphNode;
  /** List unlinked articles instead of all (#230); null lists all articles of the globe's blogs. */
  gapScope: GapScope | null;
  /** Absent for readers who did not come for the unlinked articles. */
  onGapScope?: (scope: GapScope | null) => void;
  graph: Graph;
  mode: SiteMode;
  byKey: Map<string, GraphNode>;
  onPick: (key: string) => void;
  atlas: Atlas | null;
  close?: ReactNode;
}) {
  // Land vs article share is an editorial-skew metric for us, not a story for readers: internal (?debug) only.
  const land = new URLSearchParams(location.search).has('debug') ? atlas?.landShare.get(node.key) : undefined;
  const under = descendants(placeTree(graph), node.key);
  const all = postsFor(graph, mode);
  const share = all.length ? all.filter((p) => p.entities.some((e) => under.has(e))).length / all.length : 0;
  const pct = (x: number) => (x >= 0.1 ? `${Math.round(x * 100)}%` : x >= 0.001 ? `${(x * 100).toFixed(1)}%` : `${(x * 100).toFixed(2)}%`);
  const scoped = postsFor(graph, mode).filter((p) => p.entities.includes(node.key));
  const parents = graph.edges.filter((e) => e.from === node.key && e.rel === 'parent').map((e) => byKey.get(e.to)!);
  const route = (node.route ?? []).map((k) => byKey.get(k)!).filter(Boolean);
  const children = graph.edges.filter((e) => e.to === node.key && e.rel === 'parent').map((e) => byKey.get(e.from)!);
  const co = cooccurring(postsFor(graph, mode), node.key, 8);
  const chip = (n: GraphNode) => chipFor(n, labelFor(n, mode), onPick);

  return (
    <aside className="hud details">
      {close}
      <small style={{ color: CLASS_COLORS[node.class] }}>
        {CLASS_NAMES[node.class] ?? node.class} · {node.type}
      </small>
      <h2>{labelFor(node, mode)}</h2>
      {node.label.de !== node.label.en && <p className="alt">{mode === 'reisememo' ? node.label.en : node.label.de}</p>}
      <div className="badges">
        {node.wikidata && (
          <a href={`https://www.wikidata.org/wiki/${node.wikidata}`} target="_blank" rel="noreferrer">
            Wikidata {node.wikidata}
          </a>
        )}
        <span>source: ontology/{node.source}/</span>
      </div>

      {onGapScope && <UnlinkedArticles key={node.key} graph={graph} entity={node.key} scope={gapScope} onScope={onGapScope} onPick={onPick} />}

      {land !== undefined && (
        <div className="ratio">
          <div>
            <b>{pct(land)}</b>
            <span>of the world's land</span>
          </div>
          <div>
            <b>{pct(share)}</b>
            <span>of our articles</span>
          </div>
        </div>
      )}

      <table>
        <tbody>
          {graph.sites.map((s) => {
            const st = node.sites[s.key];
            return (
              <tr key={s.key}>
                <th>{s.name}</th>
                <td>{st ? `${st.posts} articles` : 'n/a'}</td>
                <td>{st ? STATUS_TEXT[st.status] : ''}</td>
                <td>{st ? PERF_TEXT[st.perf] : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {parents.length > 0 && (
        <section>
          <h3>Part of</h3>
          {parents.map(chip)}
        </section>
      )}
      {route.length > 0 && (
        <section>
          <h3>Route</h3>
          {route.map(chip)}
        </section>
      )}
      {children.length > 0 && (
        <section>
          <h3>Contains ({children.length})</h3>
          {children.slice(0, 24).map(chip)}
        </section>
      )}
      {co.length > 0 && (
        <section>
          <h3>Often written about together</h3>
          {co.map(([k]) => chip(byKey.get(k)!))}
        </section>
      )}
      {!gapScope && <ArticleList posts={scoped} onPick={onPick} />}
    </aside>
  );
}

/**
 * An entity's articles without a linked counterpart (#230), one list per blog, with the choice of
 * blog. It has its own scope: the globe may show one blog while the editor reviews the other.
 */
function UnlinkedArticles({ graph, entity, scope, onScope, onPick }: { graph: Graph; entity: string; scope: GapScope | null; onScope: (scope: GapScope | null) => void; onPick: (key: string) => void }) {
  const posts = { en: unlinkedPosts(graph, 'en', entity), de: unlinkedPosts(graph, 'de', entity) };
  const title = (side: Side) => `${SIDES[side].label} without ${SIDES[side].other} link`;
  const choices: { key: GapScope | null; label: string; n?: number }[] = [
    { key: null, label: 'All articles' },
    { key: 'en', label: title('en'), n: posts.en.length },
    { key: 'de', label: title('de'), n: posts.de.length },
    { key: 'both', label: 'Both lists' },
  ];
  const sides = (['en', 'de'] as const).filter((side) => scope === side || (scope === 'both' && posts[side].length > 0));
  return (
    <section className="unlinked">
      <div className="cov-filters" role="group" aria-label="Articles to list">
        {choices.map((c) => (
          <button key={c.label} className={scope === c.key ? 'on' : ''} aria-pressed={scope === c.key} onClick={() => onScope(c.key)}>
            {c.label} {c.n !== undefined && <b>{c.n}</b>}
          </button>
        ))}
      </div>
      {scope && <p className="note">Review candidates: not every article needs a version on the other blog.</p>}
      {sides.map((side) => (
        <ArticleList key={`${scope}-${side}`} title={title(side)} posts={posts[side]} onPick={onPick} expandable />
      ))}
      {scope === 'both' && sides.length === 0 && <p className="note">Every article here is linked.</p>}
    </section>
  );
}

const LIST_PAGE = 30;

/**
 * Articles best-performing first, newest next, with the cluster as a need link.
 * Entity panels show the first 30; `expandable` (the need panel, #152) pages on
 * so every article is reachable.
 */
function ArticleList({ posts, onPick, title = 'Articles', needs = true, expandable = false }: { posts: GraphPost[]; title?: string; onPick: (key: string) => void; needs?: boolean; expandable?: boolean }) {
  const [shown, setShown] = useState(LIST_PAGE);
  const sorted = [...posts].sort((a, b) => PERF_RANK[b.perf] - PERF_RANK[a.perf] || b.id - a.id);
  const rest = sorted.length - shown;
  return (
    <section>
      <h3>{title} ({sorted.length})</h3>
      <ul className="posts">
        {sorted.slice(0, shown).map((p) => (
          <li key={`${p.site}-${p.id}`}>
            <button className="linkish" onClick={() => onPick(postKey(p))}>
              {titleOf(p)}
            </button>
            <span className={`perf ${p.perf}`}>{p.site === 'reisememo' ? 'DE' : 'EN'}</span>
            {needs && p.cluster !== '_unclustered' && (
              <button className="cluster" onClick={() => onPick(needKey(p.cluster))} title="All articles with this need">
                {p.cluster}
              </button>
            )}
          </li>
        ))}
      </ul>
      {rest > 0 &&
        (expandable ? (
          <button className="more" onClick={() => setShown((n) => n + LIST_PAGE)}>
            Show {Math.min(rest, LIST_PAGE)} more of {rest}
          </button>
        ) : (
          <p className="more">+ {rest} more</p>
        ))}
    </section>
  );
}

/** Every article in scope whose dominant search-query cluster is `cluster` (#152). */
function Need({ cluster, graph, mode, onPick, close }: { cluster: string; graph: Graph; mode: SiteMode; onPick: (key: string) => void; close?: ReactNode }) {
  const scoped = postsForNeed(graph, mode, cluster);
  return (
    <aside className="hud details">
      {close}
      <small>Reader need</small>
      <h2>{cluster}</h2>
      <p className="lead">Articles grouped by their primary search topic, inferred from Search Console queries or the article URL.</p>
      <table>
        <tbody>
          {graph.sites.map((s) => (
            <tr key={s.key}>
              <th>{s.name}</th>
              <td>{postsForNeed(graph, s.key, cluster).length} articles</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ArticleList key={`${cluster}-${mode}`} posts={scoped} onPick={onPick} needs={false} expandable />
    </aside>
  );
}

const ENGINE_NAMES: Record<string, string> = { google: 'Google', bing: 'Bing' };

/** "Google 86% · Bing 14%" from system.json's search_split; older files measured Google only. */
function searchSplit(system: SystemNumbers | null | undefined): string {
  const split = system?.search_split;
  if (!split || !Object.keys(split).length) return 'Google only';
  return Object.entries(split)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${ENGINE_NAMES[k] ?? k} ${Math.round(v * 100)}%`)
    .join(' · ');
}
