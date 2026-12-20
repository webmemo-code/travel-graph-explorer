// The article panel's delivery trace (#192, 3b-1): what the snapshot shows about how one
// article reaches readers and AI tools. Only what the snapshot holds is called present or
// missing; a check the exporter does not publish yet reads "not checked yet", never a guess.

import type { GraphPost } from '../data/types';
import { articleView, type ArticleDetail } from './articleDetail';

/** What "present" and "missing" mean: the snapshot's contents, not a live test of the links (Codex on #214). */
export const TRACE_NOTE = 'These checks show what the snapshot contains. Links haven’t been tested live.';

/** A trace line's state. The exporter's own check results (failed, stale, …) come later (entity-map). */
export type TraceStatus = 'present' | 'missing' | 'unchecked';

/** Text and a mark for each state: the text carries the meaning, the mark only repeats it. */
export const TRACE_STATUS: Record<TraceStatus, { mark: string; text: string }> = {
  present: { mark: '●', text: 'present' },
  missing: { mark: '○', text: 'missing' },
  unchecked: { mark: '–', text: 'not checked yet' },
};

export type TraceRow = {
  label: string;
  status: TraceStatus;
  /** One line of evidence or reason. */
  detail: string;
  /** An outside page to open (the article, its Markdown). */
  href?: string;
  /** A graph key to select (the translation). */
  pick?: string;
};

const SITE_NAME = { travelmemo: 'Travelmemo', reisememo: 'Reisememo' } as const;

/** What the exporter does not publish per article yet; each turns into a real check later. */
const NOT_EXPORTED: [string, string][] = [
  ['JSON-LD IDs', 'The snapshot does not record the IDs in the page’s JSON-LD'],
  ['EntityMap references', 'The snapshot does not record which EntityMap entries cite this article'],
  ['llms.txt category', 'The snapshot does not record the category llms.txt that links it'],
];

/** "46.99, 6.93" from a position, two decimals (about 1 km, the precision of the source). */
const coords = (g: { lat: number; lon: number }) => `${g.lat.toFixed(2)}, ${g.lon.toFixed(2)}`;

/**
 * The trace for `post`. `detail` is its headings.json entry (undefined while that file loads
 * or when it is absent), `pair` the translation's post when the graph holds it, and
 * `pairTitle` that post's title.
 */
export function traceRows(post: GraphPost, detail: ArticleDetail | undefined, pair?: GraphPost, pairTitle?: string): TraceRow[] {
  const rows: TraceRow[] = [{ label: 'Article page', status: 'present', detail: post.url.replace(/^https:\/\//, ''), href: post.url }];

  if (pair) rows.push({ label: 'Translation', status: 'present', detail: `${SITE_NAME[pair.site]} · ${pairTitle || pair.url}`, pick: `post:${pair.site}:${pair.id}` });
  else if (post.pair) rows.push({ label: 'Translation', status: 'missing', detail: `Linked to ${post.pair}, which is not in the snapshot` });
  else rows.push({ label: 'Translation', status: 'missing', detail: 'No translation recorded in this snapshot' });

  // The same rule as "Read in Markdown": an https link on the article's own blog.
  const okf = articleView(detail, post.url).markdown;
  if (!detail) rows.push({ label: 'OKF document', status: 'unchecked', detail: 'Article details not loaded' });
  else if (okf) rows.push({ label: 'OKF document', status: 'present', detail: okf.replace(/^https:\/\//, ''), href: okf });
  // A recorded link that fails the rule is not the same finding as no link (Codex on #214).
  else if (detail.okf?.trim()) rows.push({ label: 'OKF document', status: 'missing', detail: 'Recorded Markdown link failed validation' });
  else rows.push({ label: 'OKF document', status: 'missing', detail: 'No Markdown link recorded in this snapshot' });

  rows.push(
    post.entities.length
      ? { label: 'Tags', status: 'present', detail: `${post.entities.length} ontology ${post.entities.length === 1 ? 'entry' : 'entries'}; expected tags not checked yet` }
      : { label: 'Tags', status: 'missing', detail: 'No ontology entry tags it in this snapshot' },
  );

  rows.push(
    post.geo
      ? { label: 'Photo location', status: 'present', detail: `${coords(post.geo)} · median of the photos’ GPS, about 1 km` }
      : // The exporter also drops geo when a fetch or match fails: absent here says nothing about the photos (Codex on #214).
        { label: 'Photo location', status: 'missing', detail: 'No photo coordinates recorded in this snapshot' },
  );

  for (const [label, why] of NOT_EXPORTED) rows.push({ label, status: 'unchecked', detail: why });
  return rows;
}
