import { useEffect, useMemo } from 'react';
import { geoMercator, geoPath } from 'd3-geo';
import type { Atlas } from '../data/atlas';
import type { SiteKey } from '../data/types';
import { SWISS_NODE, type SwissLens } from './swissLens';
import { LENS_H, LENS_W, MAP_W, layoutLens, type Project } from './swissLensLayout';

interface Props {
  lens: SwissLens;
  atlas: Atlas;
  /** An article's title for its ring's tooltip; null when unknown. */
  titleOf: (site: SiteKey, post: number) => string | null;
  /** A country node's display name for the abroad rows. */
  countryName: (key: string) => string;
  onClose: () => void;
}

const SITE_CLASS: Record<SiteKey, string> = { travelmemo: 'en', reisememo: 'de' };

/** An abroad row's ticks, right-aligned: EN then DE, at most 5 per blog (busier, not a count). */
const ticks = (n: Record<SiteKey, number>): SiteKey[] => [
  ...Array<SiteKey>(Math.min(n.travelmemo, 5)).fill('travelmemo'),
  ...Array<SiteKey>(Math.min(n.reisememo, 5)).fill('reisememo'),
];

/**
 * The Swiss lens inset (#130): Switzerland in 2D, reader cities as dots, arcs to
 * the articles they read, articles set abroad as rows by country on the right.
 * Opened on demand; never moves the globe's camera.
 */
export function SwissLensPanel({ lens, atlas, titleOf, countryName, onClose }: Props) {
  const ch = atlas.byNode.get(SWISS_NODE);
  const { outline, project } = useMemo(() => {
    if (!ch) return { outline: null, project: (() => null) as Project };
    const proj = geoMercator().fitExtent(
      [
        [16, 16],
        [MAP_W - 16, LENS_H - 16],
      ],
      ch,
    );
    const project: Project = (lat, lon) => proj([lon, lat]) ?? null;
    return { outline: geoPath(proj)(ch), project };
  }, [ch]);
  const layout = useMemo(() => layoutLens(lens, project), [lens, project]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const localReads = lens.local.reduce((s, r) => s + r.n, 0);
  const abroadReads = lens.abroad.reduce((s, g) => s + g.n, 0);
  const summary =
    `Readers in ${lens.origins.length} Swiss ${lens.origins.length === 1 ? 'city' : 'cities'}: ` +
    `${localReads} reads of articles set in Switzerland, ${abroadReads} abroad.`;

  return (
    <aside className="hud lens swiss-lens lens-in" aria-label="Swiss lens">
      <div className="lens-head">
        <b className="swiss-title">Switzerland</b>
        <span className="lens-tag">
          <span className="lens-dot" /> Swiss lens
        </span>
        <span className="lens-count">last 30 min</span>
        <button className="swiss-close" onClick={onClose} aria-label="Close Swiss lens">
          ✕
        </button>
      </div>
      <svg className="swiss-map" viewBox={`0 0 ${LENS_W} ${LENS_H}`} role="img" aria-label={summary}>
        {outline && <path className="swiss-outline" d={outline} />}
        {layout.arcs.map((a) => (
          <path key={a.id} className={`swiss-arc ${SITE_CLASS[a.site]}`} d={a.d} style={{ strokeWidth: 1 + 0.4 * Math.min(a.n - 1, 4) }} />
        ))}
        {layout.rings.map((r) => (
          <circle key={r.id} className={`swiss-ring ${SITE_CLASS[r.site]}`} cx={r.x} cy={r.y} r={r.r}>
            <title>{titleOf(r.site, r.post) ?? 'Article'}</title>
          </circle>
        ))}
        {layout.origins.map((o) => (
          <g key={o.key}>
            <circle className="swiss-origin" cx={o.x} cy={o.y} r={o.r}>
              <title>{o.city}</title>
            </circle>
            {o.label && (
              <text className="swiss-city" x={o.x + o.r + 3} y={o.y - o.r - 2}>
                {o.city}
              </text>
            )}
          </g>
        ))}
        {layout.rows.length > 0 && (
          <text className="swiss-head" x={MAP_W + 12} y={layout.rows[0].y - 24}>
            ABROAD
          </text>
        )}
        {layout.rows.map((row) => (
          <g key={row.country ?? 'more'}>
            <line className="swiss-stub" x1={MAP_W + 6} y1={row.y} x2={MAP_W + 12} y2={row.y} />
            <text className="swiss-country" x={MAP_W + 16} y={row.y + 4}>
              {row.country ? countryName(row.country) : `+ ${row.more} more`}
            </text>
            {ticks(row.n).map((s, i, all) => (
              <rect key={i} className={`swiss-tick ${SITE_CLASS[s]}`} x={LENS_W - 8 - (all.length - i) * 5} y={row.y - 4} width={3} height={9} rx={1} />
            ))}
          </g>
        ))}
      </svg>
      <div className="swiss-foot">
        <span>
          Origin city unavailable · <b>{lens.unknownOrigin}</b>
        </span>
        <span>
          No mapped article destination · <b>{lens.unmapped}</b>
        </span>
      </div>
    </aside>
  );
}
