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
      `${c.failed} failed`,
      ...(unreached > 0 ? [`${unreached} not reached`] : []),
      ...(c.no_document > 0 ? [`${c.no_document} without a document`] : []),
      ...(c.excluded > 0 ? [`${c.excluded} excluded`] : []),
    ].join(' · ');
    const last = dayLabel(c.last_complete);
    return {
      key,
      name,
      lang,
      // Only an explicit false is complete, as in scripts/guide/lib.mjs.
      state: c.incomplete === false ? 'complete' : 'incomplete',
      counts,
      dates: `Checked ${dayLabel(c.as_of) ?? 'on an unknown date'} · ${last ? `last complete ${last}` : 'no complete check recorded'}`,
      gps: `Photo location: ${c.with_gps} public · ${c.no_public_gps} no public GPS`,
    };
  });
}
