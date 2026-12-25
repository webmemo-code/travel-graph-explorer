// The "Changes since [date]" filter in words (#231): what each comparison could tell, and one
// blog's changes to an entity. Too little history, no comparison and no changes read differently.
import { SIDES, STATUS_MARK, type Side } from '../data/coverage';
import type { ChangeState, Changes, SiteChange, Status } from '../data/types';
import { dayLabel } from './articleDetail';

/** The filter's name with the dates compared with: one when the blogs share it, else one per blog. */
export function changesLabel(changes: Changes | null | undefined): string {
  const since = (['en', 'de'] as const).flatMap((side) => {
    const s = changes?.sites[SIDES[side].site];
    return s?.state === 'ok' ? [{ side: SIDES[side].label, day: dayLabel(s.since) ?? s.since }] : [];
  });
  if (!since.length) return 'Changes';
  if (since.length === 2 && since[0].day === since[1].day) return `Changes since ${since[0].day}`;
  return `Changes since ${since.map((s) => `${s.day} (${s.side})`).join(', ')}`;
}

const stateText = (s: ChangeState, n: number, one: string, many: string): string => {
  if (s.state === 'unavailable') return 'comparison unavailable';
  if (s.state === 'short') return s.available ? `not enough history, available from about ${dayLabel(s.available)}` : 'not enough history yet';
  const day = dayLabel(s.since) ?? s.since;
  return n ? `${n} ${n === 1 ? one : many} changed since ${day}` : `no changes since ${day}`;
};

/**
 * How many entities the filter reports: the changed rows, and the entities no longer in the
 * ontology, which have no row (Astra on #239). Null without any baseline, where a 0 would read as
 * "nothing changed".
 */
export function changeTotal(changes: Changes | null | undefined): number | null {
  if (!changes || ![...Object.values(changes.sites), changes.shared].some((s) => s.state === 'ok')) return null;
  return Object.keys(changes.entities).length + changes.removed.length;
}

/** One line per comparison: each blog's, the parents both blogs share, and removed entities when there are any. */
export function changeStates(changes: Changes | null): { name: string; text: string }[] {
  if (!changes) return [{ name: 'EN, DE', text: 'comparison unavailable' }];
  const entities = Object.values(changes.entities);
  return [
    ...(['en', 'de'] as const).map((side) => {
      const { site, label } = SIDES[side];
      return { name: label, text: stateText(changes.sites[site], entities.filter((e) => e[site]).length, 'entity', 'entities') };
    }),
    { name: 'Parents', text: stateText(changes.shared, entities.filter((e) => e.parents).length, 'entity', 'entities') },
    ...(changes.removed.length && changes.shared.state === 'ok'
      ? [{ name: 'Removed', text: `${changes.removed.length} ${changes.removed.length === 1 ? 'entity' : 'entities'} since ${dayLabel(changes.shared.since) ?? changes.shared.since}, listed below the table` }]
      : []),
  ];
}

const statusText = (s: Status | null) => (s ? STATUS_MARK[s].text : 'not listed');

/** One blog's changes to an entity, as separate phrases: "+2 −1 articles", "thin → covered", "1 link". */
export function changeParts(c: SiteChange): string[] {
  return [
    ...(c.added || c.removed ? [`+${c.added} −${c.removed} articles`] : []),
    ...(c.status ? [`${statusText(c.status[0])} → ${statusText(c.status[1])}`] : []),
    ...(c.links ? [`${c.links} ${c.links === 1 ? 'link' : 'links'}`] : []),
  ];
}

/** A blog's cell without changes: compared and the same, or not compared at all. */
export const unchangedText = (changes: Changes | null | undefined, side: Side) => (changes?.sites[SIDES[side].site].state === 'ok' ? 'no change' : 'not compared');
