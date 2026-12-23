import { useMemo, useRef, type KeyboardEvent } from 'react';
import { COVERAGE_FILTERS, STATUS_MARK, coverageRows, filterCounts, filterRows, sortRows, type CoverageFilter, type CoverageSort } from '../data/coverage';
import type { Graph, SiteMode, SiteStats } from '../data/types';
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

const COLUMNS: { key: CoverageSort; label: string }[] = [
  { key: 'entity', label: 'Entity' },
  { key: 'en', label: 'EN' },
  { key: 'de', label: 'DE' },
];

/**
 * The Coverage list (#192): every entity with its Travelmemo and Reisememo standing side by
 * side, filterable and sortable. Picking a row selects the entity on the globe, which flies
 * there and opens the details panel. Arrow keys move between rows; Enter picks.
 */
export type CoverageOrder = { by: CoverageSort; dir: 'asc' | 'desc' };

export function CoveragePanel({ graph, compact, mode, filter, onFilter, sort, onSort: setSort, selected, onPick, onClose }: {
  graph: Graph;
  /** A phone, in either orientation. */
  compact: boolean;
  mode: SiteMode;
  filter: CoverageFilter;
  onFilter: (f: CoverageFilter) => void;
  /** Kept by the caller, so it survives the panel unmounting under a phone's details sheet. */
  sort: CoverageOrder;
  onSort: (s: CoverageOrder) => void;
  selected: string | null;
  onPick: (key: string) => void;
  onClose: () => void;
}) {
  const lang = mode === 'reisememo' ? 'de' : 'en';
  const all = useMemo(() => coverageRows(graph), [graph]);
  const counts = useMemo(() => filterCounts(all), [all]);
  const rows = useMemo(() => sortRows(filterRows(all, filter), sort.by, sort.dir, lang), [all, filter, sort, lang]);
  const body = useRef<HTMLTableSectionElement>(null);

  const onSort = (by: CoverageSort) => setSort({ by, dir: sort.by === by && sort.dir === 'asc' ? 'desc' : 'asc' });
  const onKey = (e: KeyboardEvent<HTMLTableSectionElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    const buttons = [...(body.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    e.preventDefault();
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : Math.min(buttons.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)));
    buttons[next]?.focus();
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
          <button key={f.key} className={filter === f.key ? 'on' : ''} aria-pressed={filter === f.key} title={f.title} onClick={() => onFilter(f.key)}>
            {f.label} <b>{counts[f.key]}</b>
          </button>
        ))}
      </div>
      <p className="note">Differences are review candidates, not errors. Articles: on the entity / with its sub-entities. Photo location counts can’t say why a single article has none.</p>
      <div className="cov-scroll">
        <table className="cov-table">
          <thead>
            <tr>
              {COLUMNS.map((c) => (
                <th key={c.key} scope="col" aria-sort={sort.by === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                  <button onClick={() => onSort(c.key)}>
                    {c.label}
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
                  <button onClick={() => onPick(r.node.key)}>{r.node.label[lang] || r.node.label.en}</button>
                </th>
                <Cell s={r.en} />
                <Cell s={r.de} />
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="note">No entity matches this filter.</p>}
      </div>
    </section>
  );
}
