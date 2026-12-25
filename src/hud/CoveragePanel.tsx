import { useMemo, useRef, type KeyboardEvent } from 'react';
import { COVERAGE_FILTERS, SIDES, STATUS_MARK, coverageRows, filterCounts, filterRows, filterShows, sortRows, type CoverageFilter, type CoverageOrder, type CoverageRow, type CoverageSort, type GapScope, type Side } from '../data/coverage';
import type { Changes, Graph, SiteMode, SiteStats } from '../data/types';
import { changeParts, changeStates, changesLabel, unchangedText } from './changeText';
import { HEALTH_MARK, healthRows } from './snapshotHealth';
import { PanelHead } from './PanelHead';

/** One blog's cell: status as a shape and a word, then direct / subtree articles. */
function Cell({ s }: { s: SiteStats | null }) {
  if (!s) return <td className="cov-cell none">—</td>;
  const m = STATUS_MARK[s.status];
  return (
    <td className={`cov-cell st-${s.status}`}>
      <span aria-hidden>{m.glyph}</span> {m.text}
      <span className="cov-n" title={`${s.posts} articles on the entity, ${s.subtree} with its sub-entities`}>
        {s.posts}/{s.subtree}
      </span>
    </td>
  );
}

/** One blog's unlinked articles (#230): "33 of 37", which opens exactly those articles. */
function GapCell({ row, side, name, onPick }: { row: CoverageRow; side: Side; name: string; onPick: () => void }) {
  const s = row[side];
  if (!s) return <td className="cov-cell none">—</td>;
  const text = `${row.gap[side]} of ${s.posts}`;
  if (!row.gap[side]) return <td className="cov-cell none">{text}</td>;
  const { label, other } = SIDES[side];
  return (
    <td className="cov-cell">
      <button className="cov-gap" data-side={side} aria-label={`${name}: ${text} ${label} articles without a linked ${other} article`} onClick={onPick}>
        {text}
      </button>
    </td>
  );
}

/** One blog's changes to the entity since its baseline (#231), one phrase per line where the column is narrow. */
function ChangeCell({ row, side, changes }: { row: CoverageRow; side: Side; changes: Changes | null | undefined }) {
  const c = row.change?.[SIDES[side].site];
  if (!c) return <td className="cov-cell cov-change none">{unchangedText(changes, side)}</td>;
  return (
    <td className="cov-cell cov-change">
      {changeParts(c).map((part, i) => (
        <span key={part}>
          {i > 0 && ' · '}
          <span className="cov-part">{part}</span>
        </span>
      ))}
    </td>
  );
}

/** What each comparison could tell. Always shown with the filter, also on a phone, where notes are hidden. */
function ChangeStates({ changes }: { changes: Changes | null | undefined }) {
  return (
    <ul className="cov-states" role="status">
      {changes === undefined ? (
        <li>Loading the comparison…</li>
      ) : (
        changeStates(changes).map((s) => (
          <li key={s.name}>
            <b>{s.name}</b> {s.text}
          </li>
        ))
      )}
    </ul>
  );
}

/**
 * Each blog's nightly OKF check: both states on one line that always shows, and the counts,
 * dates and photo positions behind it. Starts closed on a phone, where the list needs the height.
 */
function SnapshotHealth({ graph, compact }: { graph: Graph; compact: boolean }) {
  const rows = useMemo(() => healthRows(graph), [graph]);
  return (
    <details className="cov-health" open={!compact}>
      <summary aria-label={`Snapshot check: ${rows.map((r) => `${r.name} ${HEALTH_MARK[r.state].text}`).join(', ')}`}>
        {rows.map((r) => (
          <span key={r.key} className={`hl-${r.state}`}>
            <b>{r.lang}</b> {HEALTH_MARK[r.state].glyph} {HEALTH_MARK[r.state].text}
          </span>
        ))}
      </summary>
      <ul>
        {rows.map((r) => (
          <li key={r.key}>
            <b>{r.name}</b> {r.counts}
            {r.dates && <div>{r.dates}</div>}
            {r.gps && <div>{r.gps}</div>}
          </li>
        ))}
      </ul>
    </details>
  );
}

const COLUMNS: { key: CoverageSort; label: string; gap: string }[] = [
  { key: 'entity', label: 'Entity', gap: 'Entity' },
  { key: 'en', label: 'EN', gap: 'EN, no DE link' },
  { key: 'de', label: 'DE', gap: 'DE, no EN link' },
];

const NOTES = {
  stats: 'Differences are review candidates, not errors. Articles: on the entity / with its sub-entities. Photo location counts can’t say why a single article has none.',
  gap: 'Articles on the entity itself without a link to the other blog. They are review candidates, not errors, and one article counts under each of its entities.',
  change: 'Two snapshots compared, so an edit undone in between doesn’t show. Articles are those on the entity itself, and one article counts under each of its entities.',
};

/**
 * The Coverage list (#192): every entity with its Travelmemo and Reisememo standing side by
 * side, filterable and sortable. Picking a row selects the entity on the globe, which flies
 * there and opens the details panel. Arrow keys move between rows; Enter picks. With the unlinked
 * filter each blog's count opens that blog's unlinked articles, the entity name both lists. The changed
 * filter shows what each blog gained and lost since an earlier snapshot.
 */
export function CoveragePanel({ graph, changes, compact, mode, filter, onFilter, sort, onSort: setSort, selected, onPick, onClose }: {
  graph: Graph;
  /** What changed since an earlier snapshot (#231): undefined while loading, null when unavailable. */
  changes: Changes | null | undefined;
  /** A phone, in either orientation. */
  compact: boolean;
  mode: SiteMode;
  filter: CoverageFilter;
  onFilter: (f: CoverageFilter) => void;
  /** Kept by the caller, so it survives the panel unmounting under a phone's details sheet. */
  sort: CoverageOrder;
  onSort: (s: CoverageOrder) => void;
  selected: string | null;
  /** `scope` names the unlinked articles to list; absent outside that filter. */
  onPick: (key: string, scope?: GapScope) => void;
  onClose: () => void;
}) {
  const lang = mode === 'reisememo' ? 'de' : 'en';
  const shows = filterShows(filter);
  const gaps = shows === 'gap';
  const all = useMemo(() => coverageRows(graph, changes), [graph, changes]);
  const counts = useMemo(() => filterCounts(all), [all]);
  const rows = useMemo(() => sortRows(filterRows(all, filter), sort.by, sort.dir, lang, shows), [all, filter, sort, lang, shows]);
  // Without any baseline a 0 would read as "nothing changed".
  const comparable = !!changes && [...Object.values(changes.sites), changes.shared].some((s) => s.state === 'ok');
  const body = useRef<HTMLTableSectionElement>(null);

  const onSort = (by: CoverageSort) => {
    const first = shows !== 'stats' && by !== 'entity' ? 'desc' : 'asc'; // the largest gap or change is what an editor looks for
    setSort({ by, dir: sort.by !== by ? first : sort.dir === 'asc' ? 'desc' : 'asc' });
  };
  const onKey = (e: KeyboardEvent<HTMLTableSectionElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    // Rows, not buttons: a row can hold a button per blog too. The column is kept where the next row has one.
    const trs = [...(body.current?.rows ?? [])];
    const cell = document.activeElement?.closest<HTMLTableCellElement>('th, td');
    const at = trs.findIndex((tr) => tr.contains(cell ?? null));
    if (!cell || at < 0) return;
    e.preventDefault();
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? trs.length - 1 : Math.min(trs.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)));
    (trs[next]?.cells[cell.cellIndex]?.querySelector('button') ?? trs[next]?.querySelector('button'))?.focus();
  };

  return (
    <section className="hud panel coverage" aria-label="Coverage">
      <PanelHead
        tone="orange"
        label={`Coverage · ${rows.length} of ${all.length}`}
        right={
          <button className="linkish close" aria-label="Close coverage" onClick={onClose}>
            ✕
          </button>
        }
      />
      <SnapshotHealth graph={graph} compact={compact} />
      <div className="cov-filters" role="group" aria-label="Filter">
        {COVERAGE_FILTERS.map((f) => (
          <button key={f.key} className={`${filter === f.key ? 'on' : ''}${f.key === 'changed' ? ' dated' : ''}`} aria-pressed={filter === f.key} title={f.title} onClick={() => onFilter(f.key)}>
            {f.key === 'changed' ? changesLabel(changes) : f.label} <b>{f.key === 'changed' && !comparable ? '–' : counts[f.key]}</b>
          </button>
        ))}
      </div>
      {shows === 'change' && <ChangeStates changes={changes} />}
      <p className="note">{NOTES[shows]}</p>
      <div className="cov-scroll">
        <table className="cov-table">
          <thead>
            <tr>
              {COLUMNS.map((c) => (
                <th key={c.key} scope="col" aria-sort={sort.by === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                  <button onClick={() => onSort(c.key)}>
                    {gaps ? c.gap : c.label}
                    <span aria-hidden>{sort.by === c.key ? (sort.dir === 'asc' ? ' ▴' : ' ▾') : ''}</span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody ref={body} onKeyDown={onKey}>
            {rows.map((r) => (
              <tr key={r.node.key} data-cov={r.node.key} aria-current={r.node.key === selected || undefined}>
                <th scope="row">
                  <button onClick={() => onPick(r.node.key, gaps ? 'both' : undefined)}>{r.node.label[lang] || r.node.label.en}</button>
                  {shows === 'change' && r.change?.isNew && <span className="cov-tag"> new</span>}
                  {shows === 'change' && r.change?.parents && <span className="cov-tag"> parent changed</span>}
                </th>
                {(['en', 'de'] as const).map((side) =>
                  shows === 'change' ? (
                    <ChangeCell key={side} row={r} side={side} changes={changes} />
                  ) : gaps ? (
                    <GapCell key={side} row={r} side={side} name={r.node.label[lang] || r.node.label.en} onPick={() => onPick(r.node.key, side)} />
                  ) : (
                    <Cell key={side} s={r[side]} />
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && shows !== 'change' && <p className="note">No entity matches this filter.</p>}
        {shows === 'change' && !!changes?.removed.length && (
          <p className="cov-removed">No longer in the ontology: {changes.removed.map((r) => r.label[lang] || r.label.en).join(', ')}</p>
        )}
      </div>
    </section>
  );
}
