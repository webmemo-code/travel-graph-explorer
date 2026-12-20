import type { Ref } from 'react';
import { PanelHead } from './PanelHead';
import { SERVED_KEYS, type Served } from './derive';
import { useBump } from './useBump';

/** One output and its count; the count bumps when it rises (#170). */
function Pair({ k, n, scope }: { k: string; n: number; scope?: string }) {
  const bump = useBump(n, scope);
  return (
    <span className="pair">
      {k}
      <b key={bump} className={bump ? 'bump' : undefined}>{n}</b>
    </span>
  );
}

/** What the live counts cover (#170): the feed's 30-minute window, not every request. */
const SERVED_TITLE = 'Served · last 30 min';
const SAMPLE_NOTE = 'Live sample: HTML counts tracked page views, home and archives included; the other outputs count the bot requests the live feed sees; Other is a route the globe does not map.';

/**
 * What was served in the window, per output: a strip on desktop, a list card on phones.
 * `share` is the 30-day AI-crawler breakdown from system.json (#122), set apart under a
 * divider so it is not read as part of the live counts (#170).
 */
export function ServedStrip({ served, share, list, ref, scope }: { served: Served; share?: string | null; list?: boolean; ref?: Ref<HTMLElement>; scope?: string }) {
  const pairs = SERVED_KEYS.map((k) => <Pair key={k} k={k} n={served[k]} scope={scope} />);
  const sample = (
    <span className="sample-tag" title={SAMPLE_NOTE}>
      live sample
    </span>
  );
  if (list)
    return (
      <section ref={ref} className="hud panel served-list" aria-label="Served, last 30 minutes">
        <PanelHead tone="orange" label={SERVED_TITLE} right={sample} />
        <div className="served-pairs">{pairs}</div>
        {share && <p className="note share">{share}</p>}
      </section>
    );
  return (
    <section ref={ref} className="hud served" aria-label="Served, last 30 minutes">
      <PanelHead tone="orange" label={SERVED_TITLE} right={sample} />
      {pairs}
      {share && <p className="note share">{share}</p>}
    </section>
  );
}
