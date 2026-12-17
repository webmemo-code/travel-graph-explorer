// Live follow (#44): which reading-list row the camera flies to after a poll.
// The feed sends presence rows, not arrival events: reader rows carry no
// timestamp and a repeat visit reuses its row id. So "new" means newly
// observed: a row id that was not in its blog's previous snapshot.
import type { SiteKey } from '../data/types';
import type { Visitor } from '../three/visitorLight';
import type { ReadingRow } from './derive';

/** Row ids seen in each blog's last successful snapshot. */
export type Baseline = Map<SiteKey, Set<string>>;

/**
 * The row to follow and the next baseline.
 * - `present`: blogs whose fetch succeeded this poll. A blog that failed keeps
 *   its old ids, so its rows do not all count as new when it comes back; a blog
 *   seen for the first time counts nothing as new either.
 * - First poll (`prev` null): one row only, no burst: the freshest bot, else the
 *   first reader.
 * - New rows of one kind: the first new reader, or the freshest new bot. `bots`
 *   come newest first, `readers` as the feed gives them.
 * - New rows of both kinds (#107): reader rows carry no timestamp, so the order
 *   within a poll is unknown. The kind that differs from `light`, the globe's
 *   current light, wins: a different visitor certainly arrived. Otherwise an
 *   agent seen alongside a reader would never get its turn, since on the next
 *   poll it is no longer new. The globe's light follows the same row, so colour
 *   and camera agree.
 */
export function nextFollow(
  prev: Baseline | null,
  readers: ReadingRow[],
  bots: ReadingRow[],
  present: SiteKey[],
  light: Visitor = 'agent',
): { row: ReadingRow | null; rows: ReadingRow[]; baseline: Baseline } {
  const baseline: Baseline = new Map(prev ?? []);
  for (const site of present) baseline.set(site, new Set([...readers, ...bots].filter((r) => r.site === site).map((r) => r.id)));
  if (!prev) {
    const row = bots[0] ?? readers[0] ?? null;
    return { row, rows: row ? [row] : [], baseline };
  }
  const isNew = (r: ReadingRow) => present.includes(r.site) && !!prev.get(r.site) && !prev.get(r.site)!.has(r.id);
  const newReaders = readers.filter(isNew);
  const newBots = bots.filter(isNew);
  // Both kinds new: the kind that differs from the light leads, then the kinds take turns (#138).
  const [lead, other] = newReaders.length && newBots.length && light === 'reader' ? [newBots, newReaders] : newReaders.length ? [newReaders, newBots] : [newBots, newReaders];
  const rows: ReadingRow[] = [];
  for (let i = 0; i < Math.max(lead.length, other.length); i++) rows.push(...[lead[i], other[i]].filter((r): r is ReadingRow => !!r));
  return { row: rows[0] ?? null, rows, baseline };
}

/** At most this many rows wait for their shot (#138): a burst cannot build a backlog. */
export const FOLLOW_QUEUE_MAX = 4;
/** How long a followed shot stays on screen after it lands before the next queued row flies (#138). */
export const FOLLOW_DWELL_MS = 8000;

/**
 * The follow queue after a poll (#138): waiting rows no longer `listed` leave
 * first, wherever they wait, so they cannot take a place under the cap (Codex
 * on #144); then `ids` are appended in order, ones already waiting not
 * repeated. Past `max`, rows already waiting drop first, oldest first; then
 * the poll's own rows from the end, since `ids` come in the order they should fly.
 */
export function enqueue(queue: string[], ids: string[], listed: (id: string) => boolean = () => true, max = FOLLOW_QUEUE_MAX): string[] {
  const waiting = queue.filter(listed);
  const fresh = ids.filter((id, i) => !waiting.includes(id) && ids.indexOf(id) === i).slice(0, max);
  return [...waiting.slice(Math.max(0, waiting.length + fresh.length - max)), ...fresh];
}

/**
 * The first queued row still in the lists, and the queue without the rows
 * ahead of it that have left them; null when none is left.
 */
export function headListed(queue: string[], readers: ReadingRow[], bots: ReadingRow[]): { row: ReadingRow | null; queue: string[] } {
  for (let i = 0; i < queue.length; i++) {
    const row = stillListed(queue[i], readers, bots);
    if (row) return { row, queue: queue.slice(i) };
  }
  return { row: null, queue: [] };
}

/**
 * Whether the next queued row may fly (#138): the last followed shot has
 * landed (`settledAt` is when, null while it still flies) and been on screen
 * for `dwell`.
 */
export const mayFly = (settledAt: number | null, now: number, dwell = FOLLOW_DWELL_MS) => settledAt !== null && now - settledAt >= dwell;

/** The globe's light for a row (#107): orange for a reader, jade for an AI agent. */
export const visitorOf = (row: Pick<ReadingRow, 'kind'>): Visitor => (row.kind === 'bot' ? 'agent' : 'reader');

/**
 * A row the camera could not fly to when it came in (the user was dragging,
 * had just touched the globe, or a higher flight ran) waits here: it is already
 * in the baseline, so no later poll would offer it again. Retried while it is
 * still listed; null once it is gone.
 */
export function stillListed(pending: string | null, readers: ReadingRow[], bots: ReadingRow[]): ReadingRow | null {
  return pending ? (readers.find((r) => r.id === pending) ?? bots.find((r) => r.id === pending) ?? null) : null;
}

/** What holds the camera on one shot, pausing live follow: open details or the guided tour. */
export type CameraHold = 'details' | 'tour' | null;

/**
 * The Camera follow switch (#169). `checked` is the setting; `status` says what the camera
 * does now: Following, Held (open details or the tour hold it; following resumes when they
 * close) or Off. `shown` is the word beside the switch: none while Following, which the
 * switch being on already says (the old label, removed on #169); screen readers get the status
 * and note in every state.
 */
export function followSwitch(
  follow: boolean,
  hold: CameraHold,
): { checked: boolean; status: 'Following' | 'Held' | 'Off'; shown: string | null; note: string } {
  if (!follow) return { checked: false, status: 'Off', shown: 'Off', note: 'The camera stays where you leave it' };
  if (!hold) return { checked: true, status: 'Following', shown: null, note: 'The camera flies to each new visitor, reader or AI agent' };
  const until = hold === 'details' ? 'close the details' : 'end the tour';
  return { checked: true, status: 'Held', shown: 'Held', note: `The camera stays on this shot; it follows new visitors again when you ${until}` };
}
