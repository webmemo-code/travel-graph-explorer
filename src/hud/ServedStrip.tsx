import { useId, useState, type Ref } from 'react';
import { PanelHead } from './PanelHead';
import { ESTIMATE_SCOPE, REFERRAL_SCOPE, SERVED_GROUPS, servedText, type Served, type ShareEstimate } from './derive';
import { AGENT_ROWS } from '../data/live';
import { useBump } from './useBump';

/** One output and its count; the count bumps when it rises (#170). */
function Pair({ k, n, scope }: { k: (typeof SERVED_GROUPS)[number]['keys'][number]; n: number; scope?: string }) {
  const bump = useBump(n, scope);
  return (
    <span className="pair">
      {k}
      <b key={bump} className={bump ? 'bump' : undefined}>{servedText(k, n)}</b>
    </span>
  );
}

/** What the live counts cover (#170): the feed's 30-minute window, not every request. */
const SERVED_TITLE = 'Served · last 30 min';

/**
 * How each figure is counted (#192): a disclosure, not a hover title, so it opens by
 * tap and keyboard too. Only what the counts mean: no raw traffic or diagnostics.
 */
const COUNTED: [string, string][] = [
  ['Page views (GA4)', 'Tracked HTML page views, home and archives included. Each row is a country, city and page, not a person. JSON-LD ships inside each page, so it has no count of its own.'],
  ['Bot fetches seen', 'Distinct bot and path pairs the live feed saw: repeats collapse, at most 60 per blog. Article pages served from the page cache never reach the feed, so bots reading them are missing here.'],
  ['Other', 'A file the globe does not map.'],
  ['AI agents', `Lists the ${AGENT_ROWS} newest fetches that point at an article, place or topic.`],
  ['Indexing, for a user', 'Indexing crawlers gather pages for future AI searches. "For a user" means an assistant fetched the page while answering someone. The file shown is what the bot fetched; the feed cannot tell what the person saw.'],
  ['30-day estimate', ESTIMATE_SCOPE],
];

/** Explained only while the line shows (#240). */
const REFERRALS_COUNTED: [string, string] = ['30-day AI referrals', REFERRAL_SCOPE];

/**
 * What was served in the window, page views apart from bot fetches (#192): a strip on
 * desktop, a list card on phones. `share` is the 30-day estimate from system.json (#122),
 * set apart under a divider with its own heading so it is not read as part of the live counts.
 * `referrals` (#240) is the split of article requests that came from AI answers, on a line below it.
 */
export function ServedStrip({ served, share, referrals, list, ref, scope }: { served: Served; share?: ShareEstimate | null; referrals?: ShareEstimate | null; list?: boolean; ref?: Ref<HTMLElement>; scope?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const groups = SERVED_GROUPS.map((g) => (
    <div key={g.label} className="served-group" role="group" aria-label={g.label}>
      <span className="group-label">{g.label}</span>
      {g.keys.map((k) => (
        <Pair key={k} k={k} n={served[k]} scope={scope} />
      ))}
    </div>
  ));
  const toggle = (
    <button type="button" className="counted-btn" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
      How these are counted
    </button>
  );
  const counted = (
    <dl id={id} className="counted" hidden={!open}>
      {(referrals ? [...COUNTED, REFERRALS_COUNTED] : COUNTED).map(([t, d]) => (
        <div key={t}>
          <dt>{t}</dt>
          <dd>{d}</dd>
        </div>
      ))}
    </dl>
  );
  const estimate = share && (
    <p className="note share">
      <b>{share.head}</b> · both blogs · images excluded: {share.parts}
    </p>
  );
  const referred = referrals && (
    <p className="note share">
      <b>{referrals.head}</b> · both blogs · article requests: {referrals.parts}
    </p>
  );
  return (
    <section ref={ref} className={list ? 'hud panel served-list' : 'hud served'} aria-label="Served, last 30 minutes">
      <PanelHead tone="orange" label={SERVED_TITLE} right={toggle} />
      <div className="served-pairs">{groups}</div>
      {counted}
      {estimate}
      {referred}
    </section>
  );
}
