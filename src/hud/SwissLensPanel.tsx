import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { geoMercator, geoPath } from 'd3-geo';
import type { Atlas } from '../data/atlas';
import type { SiteKey } from '../data/types';
import { SWISS_NODE, type SwissLens } from './swissLens';
import { LENS_H, LENS_W, layoutLens, lensFrame, pressesRing, ringText, ringsAt, type Project } from './swissLensLayout';

interface Props {
  lens: SwissLens;
  atlas: Atlas;
  /** An article's title for its ring's tooltip; null when unknown. */
  titleOf: (site: SiteKey, post: number) => string | null;
  /** A country node's display name for the abroad marks. */
  countryName: (key: string) => string;
  onClose: () => void;
  /** Why the lens no longer applies (SWISS_LEAVING), shown while it fades out soon (swissPhase); null while it applies. */
  notice?: string | null;
  /** The fade is running; onFaded fires when it ends. */
  fading?: boolean;
  /** Pointer or keyboard focus entered (true) or left (false) the inset: the fade waits meanwhile. */
  onHold?: (held: boolean) => void;
  onFaded?: () => void;
  /** The inset's top edge in viewport px while it covers the globe, null once it closes (the scene frames above it, #158). */
  onCover?: (top: number | null) => void;
}

const SITE_CLASS: Record<SiteKey, string> = { travelmemo: 'en', reisememo: 'de' };

/**
 * The Swiss lens inset (#130): Switzerland in 2D, reader cities as dots, arcs to
 * the articles they read, countries abroad on a ring around it in their map direction.
 * Opened on demand; never moves the globe's camera.
 */
export function SwissLensPanel({ lens, atlas, titleOf, countryName, onClose, notice, fading, onHold, onFaded, onCover }: Props) {
  const panel = useRef<HTMLElement>(null);
  // Report the inset's top edge while it is shown, as the place Lens does, and null once it closes (Codex on #166).
  useEffect(() => {
    const el = panel.current;
    if (!el || !onCover) return;
    const report = () => {
      const r = el.getBoundingClientRect();
      onCover(r.height > 0 ? r.top : null);
    };
    const ro = new ResizeObserver(report);
    ro.observe(el);
    report();
    return () => {
      ro.disconnect();
      onCover(null);
    };
  }, [onCover]);
  const leaving = !!notice;
  // SVG ids must be unique on the page; useId's colons are not valid in url(#…).
  const uid = `sl${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const ch = atlas.byNode.get(SWISS_NODE);
  // Only Swiss reads: the map fills the inset; with countries abroad it sits inside their ring (#167).
  const frame = lensFrame(lens);
  const { outline, project } = useMemo(() => {
    if (!ch) return { outline: null, project: (() => null) as Project };
    const proj = geoMercator().fitExtent(frame.map, ch);
    const project: Project = (lat, lon) => proj([lon, lat]) ?? null;
    return { outline: geoPath(proj)(ch), project };
  }, [ch, frame]);
  const layout = useMemo(() => layoutLens(lens, project, frame.rim, countryName), [lens, project, frame, countryName]);

  // The destination ring picked by tap, click, hover or keyboard (#189): its place and article
  // show under the map, since a ring's own label may have had no room. Gone once its ring is.
  // A pick lists every ring on its spot (Codex on #190): one tap reaches both language versions.
  const [pickedId, setPicked] = useState<string | null>(null);
  const picked = ringsAt(layout.rings, pickedId);

  // Held while the pointer or keyboard focus is inside: either one keeps the inset.
  const inside = useRef({ pointer: false, focus: false });
  const hold = (by: 'pointer' | 'focus', on: boolean) => {
    inside.current[by] = on;
    onHold?.(inside.current.pointer || inside.current.focus);
  };

  const localReads = lens.local.reduce((s, r) => s + r.n, 0);
  const abroadReads = lens.abroad.reduce((s, g) => s + g.n, 0);
  const summary =
    `Readers in ${lens.origins.length} Swiss ${lens.origins.length === 1 ? 'city' : 'cities'}: ` +
    `${localReads} reads of articles set in Switzerland, ${abroadReads} abroad.`;

  return (
    <aside
      ref={panel}
      className={`hud lens swiss-lens lens-in${leaving ? ' leaving' : ''}${fading ? ' fading' : ''}`}
      aria-label="Swiss lens"
      onPointerEnter={() => hold('pointer', true)}
      onPointerLeave={() => hold('pointer', false)}
      onFocus={() => hold('focus', true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && hold('focus', false)}
      onAnimationEnd={(e) => e.animationName === 'swiss-fade' && onFaded?.()}
      // Escape closes the inset only when aimed at it: Search and the rest keep their own Escape (Codex on #156).
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        onClose();
      }}
    >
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
      {leaving && (
        <p className="swiss-notice" role="status">
          {notice} · the Swiss lens closes shortly
        </p>
      )}
      <svg className="swiss-map" viewBox={`0 0 ${LENS_W} ${LENS_H}`} role="group" aria-label={summary} onClick={() => setPicked(null)}>
        <defs>
          {/* Soft halos, as the globe draws a blurred line under every crisp one (softLine.ts). */}
          {/* The whole map as filter region: a box sized to each shape clips the blur of small dots and flat arcs to squares. */}
          <filter id={`${uid}glow`} filterUnits="userSpaceOnUse" x={0} y={0} width={LENS_W} height={LENS_H}>
            <feGaussianBlur stdDeviation="2.4" />
          </filter>
          <filter id={`${uid}rim`} filterUnits="userSpaceOnUse" x={0} y={0} width={LENS_W} height={LENS_H}>
            <feGaussianBlur stdDeviation="3.5" />
          </filter>
          <radialGradient id={`${uid}land`} cx="50%" cy="45%" r="65%">
            <stop offset="0%" stopColor="var(--deep)" stopOpacity="0.9" />
            <stop offset="100%" stopColor="var(--deep)" stopOpacity="0.35" />
          </radialGradient>
          {/* Each arc runs reader orange to amber where it lands, like the globe's arc heads. */}
          {layout.arcs.map((a, i) => (
            <linearGradient key={a.id} id={`${uid}arc${i}`} gradientUnits="userSpaceOnUse" x1={a.a[0]} y1={a.a[1]} x2={a.b[0]} y2={a.b[1]}>
              <stop offset="0%" stopColor="var(--orange)" stopOpacity="0.55" />
              <stop offset="75%" stopColor="var(--orange)" />
              <stop offset="100%" stopColor="var(--amber)" />
            </linearGradient>
          ))}
        </defs>
        {outline && (
          <>
            <path className="swiss-rim" d={outline} filter={`url(#${uid}rim)`} />
            <path className="swiss-outline" d={outline} fill={`url(#${uid}land)`} />
          </>
        )}
        {layout.abroad.length > 0 && <ellipse className="swiss-rim-ring" cx={frame.rim.cx} cy={frame.rim.cy} rx={frame.rim.rx} ry={frame.rim.ry} />}
        {layout.arcs.map((a, i) => {
          const w = 1.2 + 0.4 * Math.min(a.n - 1, 4);
          return (
            <g key={a.id} className={`swiss-arc ${SITE_CLASS[a.site]}`} stroke={`url(#${uid}arc${i})`}>
              <path className="halo" d={a.d} filter={`url(#${uid}glow)`} style={{ strokeWidth: w * 3.5 }} />
              {/* Glow pulses travelling to the article, as the globe's halo grain does; each arc starts at its own phase. */}
              <path className="pulse" d={a.d} filter={`url(#${uid}glow)`} style={{ strokeWidth: w * 4, animationDelay: `${-(i % 7) * 0.2}s` }} />
              <path className="line" d={a.d} style={{ strokeWidth: w }} />
            </g>
          );
        })}
        {layout.rings.map((r) => (
          <g
            key={r.id}
            className={`swiss-ring${r.id === pickedId ? ' picked' : ''}`}
            role="button"
            tabIndex={0}
            aria-label={ringText(r.name, titleOf(r.site, r.post))}
            aria-pressed={r.id === pickedId}
            onFocus={() => setPicked(r.id)}
            onPointerEnter={(e) => e.pointerType === 'mouse' && setPicked(r.id)}
            onClick={(e) => {
              e.stopPropagation();
              setPicked(r.id);
            }}
            onKeyDown={(e) => {
              if (!pressesRing(e.key)) return;
              e.preventDefault(); // Space would scroll the page
              setPicked(r.id);
            }}
          >
            <circle className="halo" cx={r.x} cy={r.y} r={r.r} filter={`url(#${uid}glow)`} />
            {/* A finger-sized target around the small ring. */}
            <circle className="hit" cx={r.x} cy={r.y} r={Math.max(r.r, 14)} />
            <circle cx={r.x} cy={r.y} r={r.r}>
              <title>{ringText(r.name, titleOf(r.site, r.post))}</title>
            </circle>
            {r.place && (
              <text className="swiss-dest" x={r.lx} y={r.ly} textAnchor={r.anchor}>
                {r.place}
              </text>
            )}
          </g>
        ))}
        {layout.origins.map((o) => (
          <g key={o.key}>
            <circle className="swiss-origin-halo" cx={o.x} cy={o.y} r={o.r * 2.2} filter={`url(#${uid}glow)`} />
            <circle className="swiss-origin" cx={o.x} cy={o.y} r={o.r}>
              <title>{o.city}</title>
            </circle>
            {o.label && (
              <text className="swiss-city" x={o.lx} y={o.ly}>
                {o.city}
              </text>
            )}
          </g>
        ))}
        {layout.abroad.map((m) => (
          <g key={m.country} className="swiss-abroad">
            <circle className="halo" cx={m.x} cy={m.y} r={m.r} filter={`url(#${uid}glow)`} />
            <circle cx={m.x} cy={m.y} r={m.r}>
              <title>{`${countryName(m.country)}: articles set abroad`}</title>
            </circle>
            <text className="swiss-country" x={m.lx} y={m.ly} textAnchor={m.anchor}>
              {countryName(m.country)}
            </text>
          </g>
        ))}
      </svg>
      {/* Full titles, wrapped: a phone has no hover to read a cut-off one (Codex on #190). */}
      <div className="swiss-pick" aria-live="polite">
        {picked.length > 0
          ? picked.map((r) => <p key={r.id}>{`→ ${ringText(r.name, titleOf(r.site, r.post))}`}</p>)
          : layout.rings.length > 0 && <p className="hint">Tap or tab to a ring to see where a read lands</p>}
      </div>
      {/* Only what went missing: a count of 0 read like a failure next to a fully mapped map. */}
      {(lens.unknownOrigin > 0 || lens.unmapped > 0 || layout.more > 0) && (
        <div className="swiss-foot">
          {lens.unknownOrigin > 0 && (
            <span>
              Origin city unavailable · <b>{lens.unknownOrigin}</b>
            </span>
          )}
          {lens.unmapped > 0 && (
            <span>
              No mapped article destination · <b>{lens.unmapped}</b>
            </span>
          )}
          {layout.more > 0 && (
            <span>
              + <b>{layout.more}</b> more {layout.more === 1 ? 'country' : 'countries'} abroad
            </span>
          )}
        </div>
      )}
    </aside>
  );
}
