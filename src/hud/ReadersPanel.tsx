import type { Ref } from 'react';
import { PanelHead } from './PanelHead';
import { rowClass } from './rowClass';
import { useBump } from './useBump';
import { followSwitch, type CameraHold } from './follow';
import { READING_MAX, SPARK_BARS as BARS, breakdownLine, readingNote, type ReadingRow } from './derive';


function SplitBar({ split }: { split: [number, number] }) {
  return (
    <div className="split" aria-hidden>
      <i style={{ width: `${split[0]}%` }} />
    </div>
  );
}

/** What one page view is (#119): a tooltip for the mouse, an sr-only copy for screen readers. */
const PAGE_VIEW_DEF = 'One page view is a distinct country, city and page title in GA4 Realtime over the last 30 minutes, not a person. Only views recorded while analytics is allowed count: a page opened before the visitor accepts analytics may be missing.';

/** Big count of page views, what they were on, their history and the blog split (null hides the split). */
export function ReadersPanel({ total, articles, other, split, history, scope }: { total: number; articles: number; other: number; split: [number, number] | null; history: number[]; scope?: string }) {
  const bump = useBump(total, scope);
  const bars = history.slice(-BARS);
  const max = Math.max(1, ...bars);
  return (
    <section className="hud panel readers" aria-label="Page views, last 30 minutes">
      <PanelHead tone="orange" label="Page views · last 30 min" />
      <div className="big-row" title={PAGE_VIEW_DEF}>
        <b key={bump} className={bump ? 'big bump' : 'big'}>{total}</b>
        <span>{total === 1 ? 'page view' : 'page views'}</span>
        <span className="sr-only">{PAGE_VIEW_DEF}</span>
      </div>
      {total > 0 && <p className="breakdown">{breakdownLine(articles, other)}</p>}
      {bars.length >= 3 ? (
        <div className="spark" aria-hidden>
          {Array.from({ length: BARS - bars.length }, (_, i) => <i key={`g${i}`} className="gap" />)}
          {bars.map((v, i) => (
            <i key={i} className={i === bars.length - 1 ? 'last' : ''} style={{ height: `${Math.max(8, (v / max) * 100)}%` }} />
          ))}
        </div>
      ) : (
        <p className="note">collecting…</p>
      )}
      {split && (
        <>
          <SplitBar split={split} />
          <div className="split-l">
            <span>Travelmemo {split[0]}%</span>
            <span>Reisememo {split[1]}%</span>
          </div>
        </>
      )}
    </section>
  );
}

/** One-line readers strip for phones. */
export function ReadersStrip({ total, articles, split, ref, scope }: { total: number; articles: number; split: [number, number] | null; ref?: Ref<HTMLElement>; scope?: string }) {
  const bump = useBump(total, scope);
  return (
    <section ref={ref} className="hud readers-strip" aria-label="Page views, last 30 minutes">
      <b key={bump} className={bump ? 'bump' : undefined}>{total}</b>
      <span className="muted" title={PAGE_VIEW_DEF}>{total === 1 ? 'page view' : 'page views'} · 30 min</span>
      <span className="sr-only">{PAGE_VIEW_DEF}</span>
      {total > 0 && <span className="muted strip-articles">· {articles} {articles === 1 ? 'article view' : 'article views'}</span>}
      {split && <SplitBar split={split} />}
    </section>
  );
}

/** Newest reader rows; each flies to the article. */
export function ReadingPanel({
  rows,
  pageViews,
  onPick,
  active,
  follow,
  hold = null,
  onFollow,
  fresh,
}: {
  rows: ReadingRow[];
  /** All page views in scope, articles or not: explains an empty list (#119). */
  pageViews: number;
  onPick: (key: string, row?: string) => void;
  /** The row live follow is showing. */
  active?: string | null;
  /** Live follow on: the camera flies to each newly seen visitor, reader or bot. */
  follow: boolean;
  /** What holds the camera while follow is on (#169): the switch then reads "Camera held". */
  hold?: CameraHold;
  onFollow: () => void;
  /** Rows newly observed in the last poll: they flicker in (#170). */
  fresh?: ReadonlySet<string>;
}) {
  const sw = followSwitch(follow, hold);
  const toggle = (
    // An on/off switch (#170) with a stable name; the status beside it says what the camera does
    // now (#169): nothing while following (the switch says so), grey "Held" while open details or
    // the tour hold it, "Off". The full status always reaches screen readers.
    <span className={`follow ${sw.status.toLowerCase()}`}>
      <button className="follow-toggle" onClick={onFollow} role="switch" aria-checked={sw.checked} aria-describedby="follow-status">
        <span className="switch" aria-hidden />
        Camera follow
      </button>
      <span id="follow-status" className="follow-status" title={sw.note}>
        {sw.shown}
        <span className="sr-only">
          {sw.shown ? ': ' : `${sw.status}: `}
          {sw.note}
        </span>
      </span>
    </span>
  );
  const note = readingNote(rows.length, pageViews);
  return (
    <section className="hud panel reading" aria-label="Now reading">
      <PanelHead tone="orange" label="Now reading" right={toggle} />
      <ul className="rows">
        {rows.slice(0, READING_MAX).map((r) => (
          <li key={r.id} data-row={r.id} className={rowClass(r.id, active, fresh)} aria-current={r.id === active || undefined}>
            <button onClick={() => r.pick && onPick(r.pick, r.id)} title={r.what}>
              <span className="who">{r.who}</span>
              <span className="what">→ {r.what}</span>
              <span className={`tag tag-reader${r.site === 'reisememo' ? ' de' : ''}`}>{r.site === 'travelmemo' ? 'EN' : 'DE'}</span>
            </button>
          </li>
        ))}
        {note && <li className="note">{note}</li>}
      </ul>
    </section>
  );
}
