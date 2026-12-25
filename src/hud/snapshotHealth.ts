// Each blog's nightly OKF check, for the Coverage panel (#192). A published snapshot can
// still be incomplete: the publication guard accepts a small number of failed fetches, so
// the state is shown even when publication passed.
import type { Graph, SiteKey } from '../data/types';
import { dayLabel } from './articleDetail';

export type HealthState = 'complete' | 'incomplete' | 'unrecorded';

/** State as text and a shape, so it never rests on colour alone. */
export const HEALTH_MARK: Record<HealthState, { glyph: string; text: string }> = {
  complete: { glyph: '●', text: 'complete' },
  incomplete: { glyph: '◐', text: 'incomplete' },
  unrecorded: { glyph: '–', text: 'not recorded' },
};

export interface HealthRow {
  key: SiteKey;
  name: string;
  /** "EN" or "DE", as in the list's columns: the short name for the one-line summary. */
  lang: string;
  state: HealthState;
  counts: string;
  dates: string | null;
  gps: string | null;
}

/** One row per blog in the snapshot. */
export function healthRows(graph: Pick<Graph, 'sites'>): HealthRow[] {
  return graph.sites.map(({ key, name, language, okf_coverage: c }) => {
    const lang = language.toUpperCase();
    if (!c) return { key, name, lang, state: 'unrecorded', counts: 'this snapshot has no check summary', dates: null, gps: null };
    // A stopped run can leave articles that were neither checked nor failed.
    const unreached = c.expected - c.checked - c.failed;
    const counts = [
      `${c.confirmed}/${c.expected} OKF confirmed`,
      ...(c.failed > 0 ? [`${c.failed} failed`] : []),
      ...(unreached > 0 ? [`${unreached} not reached`] : []),
      ...(c.no_document > 0 ? [`${c.no_document} without a document`] : []),
      ...(c.excluded > 0 ? [`${c.excluded} excluded`] : []),
    ].join(' · ');
    const last = dayLabel(c.last_complete);
    // Only an explicit false is complete, as in scripts/guide/lib.mjs.
    const state = c.incomplete === false ? 'complete' : 'incomplete';
    const checked = `Checked ${dayLabel(c.as_of) ?? 'on an unknown date'}`;
    return {
      key,
      name,
      lang,
      state,
      counts,
      // A complete check is its own last complete one; the earlier date matters only after a failure.
      dates: state === 'complete' ? checked : `${checked} · ${last ? `last complete ${last}` : 'no complete check recorded'}`,
      // Of the documents read: most photos without a location never carried one, so nothing says "withheld".
      gps: `Photo location: ${c.with_gps} of ${c.confirmed} articles`,
    };
  });
}
