import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import type { SiteMode } from '../data/types';
import type { LiveStatus } from './liveStatus';
import { DESKTOP_FIT_STEPS, FIT_STEPS, nextFit } from './topFit';

interface Opt<K extends string> {
  key: K;
  label: string;
}
interface TopBarProps<V extends string> {
  ref?: Ref<HTMLElement>;
  mobile: boolean;
  views: Opt<V>[];
  view: V;
  onView: (v: V) => void;
  modes: Opt<SiteMode>[];
  mode: SiteMode;
  onMode: (m: SiteMode) => void;
  live: boolean;
  onLive: () => void;
  /** What the feed delivers while Live is on (liveStatus). */
  liveStatus: LiveStatus;
  /** The Swiss lens button (#130): shown while every reader in scope is in Switzerland, or the inset is open. */
  swiss: { shown: boolean; open: boolean; onToggle: () => void };
  search: ReactNode;
  onTour: () => void;
  onReset: () => void;
  /** Sound cues on (#170), and the toggle. */
  soundOn: boolean;
  onSound: () => void;
  totals: { entities: number; posts: number; hubs: number; orphans: number };
  /** The Coverage list (#192): open, and the toggle. */
  coverage: { open: boolean; onToggle: () => void };
}

const SHORT: Record<SiteMode, string> = { both: 'Both', travelmemo: 'EN', reisememo: 'DE' };

/**
 * True when the row's contents reach past its edge. Brand's auto margin pushes Tour to the
 * edge, so only real overflow counts; Tour's focus ring sits in the toolbar's padding.
 */
function overflows(row: HTMLElement): boolean {
  const last = row.lastElementChild;
  if (!last) return false;
  if (row.scrollWidth > row.clientWidth + 0.5 || last.getBoundingClientRect().right > row.getBoundingClientRect().right + 0.5) return true;
  // A flex item squeezed below its content (the brand or the pill) is overflow too.
  return [...row.children].some((k) => k.scrollWidth > k.clientWidth + 0.5);
}

function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark" aria-hidden>
        <i />
        <i />
      </span>
      <span className="brand-words">
        <span className="t">Travel</span> Graph Explorer
      </span>
    </div>
  );
}

/** The orange play glyph: the only orange on the tour button (#65). */
function PlayGlyph() {
  return (
    <svg className="glyph" width="9" height="10" viewBox="0 0 9 10" aria-hidden>
      <path d="M0.5 0.5v9l8-4.5z" />
    </svg>
  );
}

/**
 * Live as an on-air pill (#65, lookbook B). Off: greyed, an orange arrow before
 * "Connect live". On: steady green "Live visitors", or amber with what is missing
 * while the feed is degraded. The accessible name stays "Live activity" and
 * aria-pressed carries on/off; the label and tooltip carry the feed state.
 */
function LivePill({ on, status, compact, onClick }: { on: boolean; status: LiveStatus; compact: boolean; onClick: () => void }) {
  const tone = !on ? 'off' : status.tone === 'ok' ? 'on' : 'on degraded';
  // On a phone the degraded state keeps a short text cue, not colour alone (#73 review).
  const text = !on ? 'Connect live' : compact || status.tone === 'ok' ? (compact ? status.tiny : 'Live visitors') : `Live visitors · ${status.short}`;
  // Narrow phones drop "visitors" (CSS .pill-more), so the top row keeps Tour on screen at 360 px.
  const label = text === 'Live visitors' ? (
    <>
      Live<span className="pill-more"> visitors</span>
    </>
  ) : (
    text
  );
  return (
    <button className={`live-pill ${tone}`} onClick={onClick} aria-pressed={on} aria-label="Live activity" aria-describedby="live-pill-state" title={on ? status.long : 'Live activity is off'}>
      {on ? <span className="live-dot" aria-hidden /> : <PlayGlyph />}
      {label}
      <span id="live-pill-state" className="sr-only">
        {on ? status.long : 'Off'}
      </span>
    </button>
  );
}

/** Opens the Swiss lens; a Swiss cross says what it is about, the label (not on phones) says so in words. */
function SwissButton({ open, compact, onClick }: { open: boolean; compact: boolean; onClick: () => void }) {
  return (
    <button
      id="swiss-lens-btn"
      className={`swiss-btn${open ? ' on' : ''}`}
      onClick={onClick}
      // Escape on the button closes an open inset, as a press would (Codex on #156).
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          onClick();
        }
      }}
      aria-pressed={open}
      aria-label="Swiss lens"
      title="All readers are in Switzerland: see where they read from and what"
    >
      <svg className="swiss-cross" width="12" height="12" viewBox="0 0 12 12" aria-hidden>
        <rect width="12" height="12" rx="2.5" />
        <path d="M5 2.5h2v2.5h2.5v2H7v2.5H5V7H2.5V5H5z" />
      </svg>
      {/* On a phone the cross alone: the top row has no room for a word (aria-label names it). */}
      {!compact && 'Swiss lens'}
    </button>
  );
}

/** The Coverage list toggle: two columns of rows, the list's EN and DE side by side (#192). */
function CoverageGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
      <path d="M2 3h5M2 8h5M2 13h5M10 3h4M10 8h4M10 13h4" />
    </svg>
  );
}

/** The reset arrow, shared by the phone icon button and the desktop "Reset view" button (#170). */
function ResetGlyph() {
  return (
    <svg className="glyph-reset" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d="M3 8a5 5 0 1 0 1.5-3.6" />
      <path d="M3 2v3h3" />
    </svg>
  );
}

/** Sound on/off (#170): a speaker, with waves while on and a cross while muted. */
function SoundButton({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button className={`sound-btn${on ? ' on' : ''}`} onClick={onClick} aria-pressed={on} aria-label="Sound" title={on ? 'Sound on: click to mute' : 'Sound off: click to turn on'}>
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M2.5 6v4h2.5l3.5 3V3L5 6z" fill="currentColor" />
        {on ? <path d="M11 5.5a3.5 3.5 0 0 1 0 5M12.8 3.6a6 6 0 0 1 0 8.8" /> : <path d="M11 6l4 4M15 6l-4 4" />}
      </svg>
    </button>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <div className="tstat">
      <b>{n.toLocaleString('en')}</b>
      <span>{label}</span>
    </div>
  );
}

/** Brand, views, mode, search, live toggle and actions in one bar (two compact rows on phones). */
export function TopBar<V extends string>(p: TopBarProps<V>) {
  const [open, setOpen] = useState(false);
  const pop = useRef<HTMLDivElement>(null);
  const searchBtn = useRef<HTMLButtonElement>(null);
  // Closing the phone search returns focus to its button (#170).
  const closeSearch = () => {
    setOpen(false);
    searchBtn.current?.focus();
  };
  useEffect(() => {
    if (open) pop.current?.querySelector('input')?.focus();
  }, [open]);
  const graph = p.view === 'graph';
  // The phone top row measures what it holds and compacts step by step until Tour fits (#175).
  // The row that must fit: the phone's top row, or the whole desktop bar (#192).
  const tbRow = useRef<HTMLElement | null>(null);
  const setHeader = (el: HTMLElement | null) => {
    if (!p.mobile) tbRow.current = el;
    if (typeof p.ref === 'function') p.ref(el);
    else if (p.ref) (p.ref as { current: HTMLElement | null }).current = el;
  };
  const [fit, setFit] = useState(0);
  const maxFit = p.mobile ? FIT_STEPS : DESKTOP_FIT_STEPS;
  const [rowWidth, setRowWidth] = useState(0);
  const content = `${p.mobile}|${graph}|${p.live}|${p.liveStatus.tiny}|${p.liveStatus.short}|${p.swiss.shown}|${p.swiss.open}`;
  const [fitFor, setFitFor] = useState('');
  const fitKey = `${content}|${rowWidth}`;
  // Start again from the full row whenever its width or contents change (adjusted during render).
  if (fitFor !== fitKey) {
    setFitFor(fitKey);
    setFit(0);
  }
  // Items that grow without the bar resizing (web fonts arriving) get a re-check too.
  const [grew, setGrew] = useState(0);
  useLayoutEffect(() => {
    const row = tbRow.current;
    if (row) setFit((f) => nextFit(f, overflows(row), maxFit));
  }, [fit, fitKey, grew, maxFit]);
  useEffect(() => {
    const row = tbRow.current;
    if (!row) return;
    const bar = new ResizeObserver(() => setRowWidth(Math.round(row.parentElement?.clientWidth ?? 0)));
    if (row.parentElement) bar.observe(row.parentElement);
    const items = new ResizeObserver(() => setGrew((g) => g + 1));
    for (const k of row.children) items.observe(k);
    return () => {
      bar.disconnect();
      items.disconnect();
    };
  }, [p.mobile, fitKey]);
  const label = (l: string) => (p.mobile || fit >= 1 ? l.replace(/^\S+\s(?=\S)/, '') : l);
  const shortModes = p.mobile || fit >= 2;
  const iconActions = !p.mobile && fit >= 3;
  const compactPills = p.mobile || fit >= 4;
  const tabs = (
    <div className="seg">
      {p.views.map((v) => (
        <button key={v.key} className={p.view === v.key ? 'on' : ''} aria-pressed={p.view === v.key} onClick={() => p.onView(v.key)}>
          {label(v.label)}
        </button>
      ))}
    </div>
  );
  const modes = graph && (
    <div className="seg">
      {p.modes.map((m) => (
        <button key={m.key} className={p.mode === m.key ? 'on' : ''} aria-pressed={p.mode === m.key} aria-label={shortModes && m.key !== 'both' ? m.label : undefined} onClick={() => p.onMode(m.key)}>
          {shortModes ? SHORT[m.key] : m.label}
        </button>
      ))}
    </div>
  );
  // Desktop: an icon beside Sound, so the bar does not clip sooner (#192); phones: a word in the scrolling row.
  const coverageBtn = graph && (
    <button
      className={`coverage-btn${p.coverage.open ? ' on' : ''}${p.mobile ? '' : ' icon'}`}
      aria-pressed={p.coverage.open}
      aria-label={p.mobile ? undefined : 'Coverage'}
      onClick={p.coverage.onToggle}
      title="Coverage: each entity on both blogs"
    >
      {p.mobile ? 'Coverage' : <CoverageGlyph />}
    </button>
  );
  const swissBtn = graph && p.swiss.shown && <SwissButton open={p.swiss.open} compact={compactPills} onClick={p.swiss.onToggle} />;
  const swissBelow = p.mobile && fit >= 3;
  const liveBtn = graph && (
    <>
      <LivePill on={p.live} status={p.liveStatus} compact={compactPills} onClick={p.onLive} />
      {!swissBelow && swissBtn}
    </>
  );

  if (p.mobile)
    return (
      <header ref={setHeader} className="hud topbar">
        <div ref={(el) => { tbRow.current = el; }} className={`tb-row tb-top fit-${fit}`}>
          <Brand />
          {liveBtn}
          <div className="row">
            <button ref={searchBtn} aria-label="Search" aria-expanded={open} onClick={() => setOpen(!open)}>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <circle cx="7" cy="7" r="5" />
                <path d="M11 11l4 4" />
              </svg>
            </button>
            <button aria-label="Reset view" title="Reset view" onClick={p.onReset}>
              <ResetGlyph />
            </button>
            <button className="tour-btn" onClick={p.onTour} aria-label="Guided tour">
              <PlayGlyph />
              <span className="tour-label">Tour</span>
            </button>
          </div>
        </div>
        <div className="tb-row tb-scroll">
          {swissBelow && swissBtn}
          {tabs}
          {modes}
          {coverageBtn}
          <SoundButton on={p.soundOn} onClick={p.onSound} />
        </div>
        {open && (
          <div ref={pop} className="search-pop" onKeyDown={(e) => e.key === 'Escape' && closeSearch()}>
            {p.search}
            <button className="linkish close" aria-label="Close search" onClick={closeSearch}>
              ✕
            </button>
          </div>
        )}
      </header>
    );

  return (
    <header ref={setHeader} className={`hud topbar fit-${fit}`}>
      <Brand />
      {tabs}
      {modes}
      {p.search}
      <div className="row actions">
        {/* One button treatment for both actions, each with its glyph (#170). */}
        <button className="tour-btn" onClick={p.onTour} aria-label={iconActions ? 'Guided tour' : undefined} title={iconActions ? 'Guided tour' : undefined}>
          <PlayGlyph />
          {!iconActions && 'Guided tour'}
        </button>
        <button className="reset-btn" onClick={p.onReset} aria-label={iconActions ? 'Reset view' : undefined} title={iconActions ? 'Reset view' : undefined}>
          <ResetGlyph />
          {!iconActions && 'Reset view'}
        </button>
        {coverageBtn}
        <SoundButton on={p.soundOn} onClick={p.onSound} />
      </div>
      {liveBtn}
      <div className="topbar-stats">
        <Stat n={p.totals.entities} label="entities" />
        <Stat n={p.totals.posts} label="articles" />
        <Stat n={p.totals.hubs} label="hubs" />
        <Stat n={p.totals.orphans} label="orphans" />
      </div>
    </header>
  );
}
