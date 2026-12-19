// The live layer on the globe: readers as crisp still rings at their country (city
// jittered, never a precise location) with a flowing arc to the article
// they read (ending where the article's photos were taken, else at its country's
// centre); AI agents as satellites coloured by what they fetch for (training,
// search, a user's question). One satellite per bot (#154): it hovers over its
// operator's headquarters (agentSpot), whatever it fetched and wherever the
// request came from, and beams to everything that bot fetched. A bot with no
// known operator parks near the north pole; nothing orbits, since no data
// justifies a trajectory.
// What is being read glows. An article gets a ring closing in where it is set (its
// photos' location, else its country) in its blog's colour when a person reads it (orange Travelmemo, grey Reisememo), else the bot's tier colour, with its
// title as a label; a ring grows a little with more readers, never shows a
// count. An entity an agent fetched gets no ring: its outline lights up and
// breathes in the agent's colour instead (entityHits, applied by GraphScene),
// so pings on the skin are articles and lit outlines inside are entities.
// No numbers anywhere: one dot per reader city (a little larger with more
// activity there: the feed sends presence rows of city and article, not
// people, so size says "busier", never "more readers"), one satellite per bot. Reader marks are crisp rings dimmed below the bloom, not additive
// halos: Switzerland is ~5 units wide on a 60-unit globe, and a few dozen
// stacked halos burned into one white bloom. A read that stays local (reader
// and article within LOCAL_HOP of each other, which is most Swiss traffic)
// draws a low hop and a small ring instead of a full arc and ping.
import * as THREE from 'three';
import { updateLineDistances } from './lineDistances';
import { DOME_R, domeDirection } from '../data/globe';
import { agentSpot, botIcon, botName, cityCentre, foldCity, countryCentre, hash, tierOf, type BotTier, type LiveBySite } from '../data/live';
import type { Atlas } from '../data/atlas';
import type { SiteKey } from '../data/types';
import type { Vec3 } from '../data/model';
import type { Labels } from './label';
import { withDepthFade } from './depthFade';
import { flowingDash } from './flowingDash';
import { readerArc } from './arc';
import { placeBeam, softArc, softBeam } from './softLine';

export const READER_COLOR = '#FF9000';
// The bloom pass picks up anything brighter than ~0.62 luminance; READER_COLOR sits
// right at that edge, so dots use a dimmed copy (local rings dim their blog colour the same way)
// and stay crisp in a crowd.
const READER_DIM = new THREE.Color(READER_COLOR).multiplyScalar(0.78);
/** Satellite icons: dimmed below the bloom threshold, hue kept. */
const ICON_DIM = new THREE.Color(0.58, 0.58, 0.58);
/** A satellite's octahedron radius in world units; its icon sits inside it. */
export const SAT_RADIUS = 2.4;
/** A satellite's hover: how far it bobs off its anchor, as a share of the anchor's distance from the centre. */
export const SAT_HOVER = 0.012;
/** A satellite's caption sits this far out from its satellite, as a factor on the distance from the centre. */
export const CAPTION_LIFT = 1.06;
/** Where a satellite's caption is anchored before the hover: its anchor lifted by CAPTION_LIFT. The hover scales it by 1 ± SAT_HOVER. */
export const captionAnchor = (anchor: THREE.Vector3) => anchor.clone().multiplyScalar(CAPTION_LIFT);
/** Seconds a followed agent's stand-in takes to fade in or out (#82). */
const PROXY_FADE_S = 1;
/** Both blogs read orange; the line style tells them apart (READER_LINE_STYLE). */
export const READER_ARC_COLORS: Record<SiteKey, string> = { travelmemo: '#FF9000', reisememo: '#FF9000' };
/** A read article's ring, by blog. */
export const READER_RING_COLORS: Record<SiteKey, string> = { travelmemo: '#FF9000', reisememo: '#FF9000' };
/** Dash [size, gap] of a reader's line by blog: Travelmemo near-solid, Reisememo clearly dashed. */
export const READER_LINE_STYLE: Record<SiteKey, { far: [number, number]; local: [number, number] }> = {
  travelmemo: { far: [6, 0.5], local: [1.6, 0.2] },
  reisememo: { far: [1.6, 1.6], local: [0.45, 0.45] },
};
// V3 (#88): jade, cyan teal and lime around jade, chosen in the lookbook (option B): one family, apart at a glance.
export const TIER_COLORS: Record<BotTier, string> = { training: '#12D6A8', search: '#3CC8E0', user: '#A6E36A', other: '#9D9C9A' };
/** Gold amber: whatever an agent just touched flushes this colour, then settles back to its tier colour (#88, V3). Reader arcs land in it too. */
export const TOUCH_COLOR = '#FFC04A';
const TIER_ORBIT: Record<BotTier, number> = { training: 1.55, search: 1.42, user: 1.3, other: 1.65 };
const WINDOW_S = 1800;

export { hash };

export interface LiveContext {
  atlas: Atlas | null;
  /** Centre of an article's tile, or null when the article is not on the globe; the fallback when destination is null. */
  tile: (site: SiteKey, id: number) => THREE.Vector3 | null;
  /** Where the article's photos were taken, else its country's true centroid, on the skin; or null. */
  destination: (site: SiteKey, id: number) => THREE.Vector3 | null;
  /** An entity's box position, or null. */
  entity: (key: string) => Vec3 | null;
  /** What to call a target: an article's title or an entity's label. */
  name: (target: { site: SiteKey; post?: number | null; entity?: string }) => string | null;
}

interface Target {
  at: THREE.Vector3;
  color: string;
  /** Readers and bots on it; only ever drives the ring size, never shown. */
  weight: number;
  /** Every mark so far came from a nearby reader: draw a small ring, not a full ping. */
  local: boolean;
  /** A person read it (not only bots): the ring takes the blog's colour and is labelled first. */
  reader: boolean;
  name: string | null;
}

/** A solid dot with a soft rim, for readers: crisp when many sit close together. */
function dotTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.55, 'rgba(255,255,255,1)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/**
 * A reader's city: a crisp, still ring (no blur, no pulse), so where a visitor
 * is reads apart from the soft ring closing in where the article is set.
 */
function originTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.arc(128, 128, 104, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(128, 128, 26, 0, Math.PI * 2);
  ctx.fill();
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

/** A thin bright ring on a transparent canvas, for the target pulses. */
function ringTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 7;
  ctx.shadowColor = '#ffffff';
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.arc(64, 64, 46, 0, Math.PI * 2);
  ctx.stroke();
  return new THREE.CanvasTexture(c);
}

interface Satellite {
  key: string;
  bot: string;
  mesh: THREE.Mesh<THREE.OctahedronGeometry, THREE.MeshBasicMaterial>;
  /** The crawler's site icon at the centre of the spinning wireframe (#56); null when there is none. */
  icon: THREE.Sprite | null;
  anchor: THREE.Vector3;
  phase: number;
  targets: { at: THREE.Vector3; fresh: number }[];
  beams: THREE.LineSegments<THREE.BufferGeometry, THREE.LineDashedMaterial>;
  /** A soft halo under each beam (#88), one per target. */
  glows: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>[];
}

export class LiveLayer {
  readonly group = new THREE.Group();
  private readerGroup = new THREE.Group();
  private arcs: THREE.Line<THREE.BufferGeometry, THREE.LineDashedMaterial>[] = [];
  private dots: THREE.Sprite[] = [];
  /** Soft halos under the reader arcs (#88). */
  private halos: THREE.Mesh<THREE.TubeGeometry, THREE.ShaderMaterial>[] = [];
  /** Reader cities (folded name) -> where their dot sits and how many presence rows (city + article) it carries. */
  private seats = new Map<string, { at: THREE.Vector3; n: number; phase: number }>();
  private sats = new Map<string, Satellite>();
  private dotTex = dotTexture();
  private ringTex = ringTexture();
  private originTex = originTexture();
  private rings: THREE.Sprite[] = [];
  private targets = new Map<string, Target>();
  /** Entities agents fetched -> the colour their box lights up in; the first bot listed decides. */
  readonly entityHits = new Map<string, string>();
  /** Soft markers on the skin above each fetched entity, shown only from outside the dome. */
  private pins: THREE.Sprite[] = [];
  private pinGroup = new THREE.Group();

  /** Rendered curve per reading-list row id (see App's `reading`): reader arcs as drawn. */
  private readerPaths = new Map<string, THREE.Vector3[]>();
  /** Bot rows: the satellite and what it beams to; the freshest fetch per row wins, as in the list. */
  private botPaths = new Map<string, { sat: Satellite; at: THREE.Vector3; interior: boolean; ago: number; entity?: string }>();

  private labels: Labels;

  /**
   * A stand-in for a followed agent whose real marker, over its operator's
   * headquarters, is below its target's horizon (#82): the same marker at a
   * spot the camera can frame over its shoulder, beaming to the target, with a
   * faint dashed link back to the real one. It fades out (PROXY_FADE_S) once
   * the user takes the camera or the row leaves; polls do not clear it.
   */
  private proxy: {
    row: string;
    /** The entity the stand-in's row fetches, kept for the fade-out after the row may have gone (#158). */
    entity: string | null;
    at: THREE.Vector3;
    alpha: number;
    show: boolean;
    mesh: THREE.Mesh<THREE.OctahedronGeometry, THREE.MeshBasicMaterial>;
    icon: THREE.Sprite | null;
    beam: THREE.Line<THREE.BufferGeometry, THREE.LineDashedMaterial>;
    link: THREE.Line<THREE.BufferGeometry, THREE.LineDashedMaterial>;
  } | null = null;
  private lastTick: number | null = null;

  constructor(labels: Labels) {
    this.labels = labels;
    this.group.add(this.readerGroup, this.pinGroup);
  }

  set(data: LiveBySite | null, ctx: LiveContext) {
    // Satellites outlive a poll (#168): rebuilding them redrew each one at the origin, and its
    // caption unplaced, until the next frame and label pass. Bots that left the feed go below.
    this.clear(!!data);
    if (!data) return;
    const seen = new Set<string>();
    for (const [site, snap] of Object.entries(data) as [SiteKey, LiveBySite[SiteKey]][]) {
      // A blog whose poll failed comes as undefined: skip it, so its bots still leave below.
      if (!snap) continue;
      if (ctx.atlas) for (const r of snap.readers) this.addReader(site, r.country, r.city, r.post, ctx, `r:${site}:${r.country}:${r.city}:${r.post}`);
      for (const b of snap.bots) {
        const at =
          b.kind === 'post' && b.post
            ? ctx.destination(site, b.post) ?? ctx.tile(site, b.post)
            : b.kind === 'entity' && b.entity
              ? toVec(ctx.entity(b.entity))
              : null;
        // One satellite per bot, wherever the request came from: the feed's country is not read (#154).
        const sat = this.satellite(b.bot);
        seen.add(b.bot);
        const color = TIER_COLORS[tierOf(b.bot)];
        if (at) sat.targets.push({ at, fresh: 1 - (0.7 * Math.min(b.seconds_ago, WINDOW_S)) / WINDOW_S });
        const row = `b:${site}:${b.bot}:${b.route}:${b.post ?? b.entity}`;
        const have = this.botPaths.get(row);
        if (at && (!have || b.seconds_ago < have.ago)) this.botPaths.set(row, { sat, at, interior: b.kind === 'entity', ago: b.seconds_ago, entity: b.entity });
        if (at && b.kind === 'post') this.mark(`${site}:${b.post}`, at, color, ctx.name({ site, post: b.post }));
        if (at && b.kind === 'entity' && !this.entityHits.has(b.entity!)) {
          this.entityHits.set(b.entity!, color);
          this.pin(b.entity!, at, color);
        }
      }
    }
    for (const [bot, s] of this.sats) if (!seen.has(bot)) this.dropSatellite(bot, s);
    this.drawDots();
    this.drawTargets();
    this.placeSatellites();
    for (const s of this.sats.values()) {
      // A fresh geometry per poll: the beam count changes, and a kept one would hold the old buffer.
      s.beams.geometry.dispose();
      s.beams.geometry = new THREE.BufferGeometry();
      s.beams.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(Math.max(1, s.targets.length) * 6), 3));
      const color = TIER_COLORS[tierOf(s.bot)];
      s.glows = s.targets.map(() => softBeam(color));
      if (s.glows.length) this.group.add(...s.glows);
    }
  }

  /** From outside the dome the entity itself is out of sight: a faint pulse on the skin above it says a bot was there. */
  private pin(key: string, at: THREE.Vector3, color: string) {
    if (at.lengthSq() < 1e-6) return;
    // Normal blending and a dimmed colour: pins stay under the bloom threshold.
    const pin = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dotTex, color, transparent: true, depthWrite: false, opacity: 0.35 }));
    pin.position.copy(at).setLength(DOME_R * 1.012);
    pin.scale.setScalar(1.3);
    pin.userData.phase = hash(key) * Math.PI * 2;
    this.pinGroup.add(pin);
    this.pins.push(pin);
  }

  /** A row's rendered origin -> destination curve, origin first; null when the row draws nothing. */
  pathOf(row: string): { points: THREE.Vector3[]; interior: boolean; entity?: string; sat?: string } | null {
    const arc = this.readerPaths.get(row);
    if (arc) return { points: arc, interior: false };
    const b = this.botPaths.get(row);
    if (!b) return null;
    // The beam is straight, from the satellite's anchor (it hovers only ~1% off it).
    return { points: Array.from({ length: 17 }, (_, i) => b.sat.anchor.clone().lerp(b.at, i / 16)), interior: b.interior, entity: b.entity, sat: b.sat.key };
  }

  private addReader(site: SiteKey, country: string, city: string, post: number | null, ctx: LiveContext, row: string) {
    // At the reader's city where GA4 names it (Switzerland, ~1 km), else spread
    // around the country's centre; nothing finer than a city is ever known.
    // Keyed like the coordinate lookup, so Zürich and Zurich from the two feeds are one dot.
    const cityKey = foldCity(city ?? '');
    const j = hash(`${country}:${cityKey}`);
    const at = cityCentre(country, city);
    const centre = at ?? countryCentre(ctx.atlas!, country);
    if (!centre) return;
    const d = at ? domeDirection(at[0], at[1]) : domeDirection(centre[0] + (j - 0.5) * 3, centre[1] + (hash(cityKey + country) - 0.5) * 4);
    const from = new THREE.Vector3(...d).multiplyScalar(DOME_R * 1.015);
    // A reader on a page that is no article (home, category: post null), or on
    // one the globe cannot place, gets no ring: every origin ring has its line,
    // as every Now reading row has its article.
    if (!post) return;
    // The arc and the ring land where the article is set, not on its cartogram tile.
    const to = ctx.destination(site, post) ?? ctx.tile(site, post);
    if (!to) return;
    // One ring per city: further readers there only grow it (drawDots).
    const key = `${country}:${cityKey}`;
    const seat = this.seats.get(key);
    if (seat) seat.n++;
    else this.seats.set(key, { at: from, n: 1, phase: j * Math.PI * 2 });
    // Arc over the skin (arc.ts); a local read draws a low hop and a small ring.
    const { curve, local } = readerArc(from, to);
    this.mark(`${site}:${post}`, to, READER_RING_COLORS[site], ctx.name({ site, post }), local, true);
    const points = curve.getPoints(48);
    if (!this.readerPaths.has(row)) this.readerPaths.set(row, points);
    const dash = READER_LINE_STYLE[site][local ? 'local' : 'far'];
    const { mat, shift } = flowingDash({
      color: READER_ARC_COLORS[site],
      dashSize: dash[0],
      gapSize: dash[1],
      transparent: true,
      opacity: local ? 0.8 : 0.95,
      depthWrite: false,
    });
    withDepthFade(mat, 0.6, 0.6);
    const arc = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), mat);
    arc.userData.shift = shift;
    arc.computeLineDistances();
    this.readerGroup.add(arc);
    this.arcs.push(arc);
    // A blurred halo under the crisp dashes, brighter where the arc lands (#88).
    const halo = softArc(points, local ? 0.35 : 0.55, READER_ARC_COLORS[site], local ? 0.3 : 0.45, TOUCH_COLOR); // amber head where it lands
    this.readerGroup.add(halo);
    this.halos.push(halo);
  }

  /** Note a target; a reader's (blog) colour wins over a bot's, since people reading is the headline. */
  private mark(key: string, at: THREE.Vector3, color: string, name: string | null, local = false, reader = false) {
    const t = this.targets.get(key);
    if (!t) return void this.targets.set(key, { at, color, weight: 1, name, local, reader });
    t.weight++;
    t.local &&= local;
    if (reader && !t.reader) Object.assign(t, { color, reader });
  }

  /** A reader dot per city; size grows with the log of its presence rows (activity, not people) and never shows a count. */
  private drawDots() {
    for (const seat of this.seats.values()) {
      // Dimmed below the bloom threshold, so the ring keeps its edge.
      const dot = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.originTex, color: READER_DIM, transparent: true, depthWrite: false }));
      dot.position.copy(seat.at);
      dot.scale.setScalar(1.5 + 0.5 * Math.log2(seat.n));
      dot.userData.phase = seat.phase;
      this.readerGroup.add(dot);
      this.dots.push(dot);
    }
  }

  /** Rings on every target; titles only on the busiest few, readers first, so the globe stays legible. */
  private drawTargets() {
    const named = new Set(
      [...this.targets]
        .sort((a, b) => +b[1].reader - +a[1].reader || b[1].weight - a[1].weight)
        .slice(0, 6)
        .map(([k]) => k),
    );
    for (const [key, t] of this.targets) {
      const ring = new THREE.Sprite(
        // Normal blending: overlapping rings over a busy country must not add up to white.
        new THREE.SpriteMaterial({ map: this.ringTex, color: t.local ? new THREE.Color(t.color).multiplyScalar(0.78) : t.color, transparent: true, depthWrite: false }),
      );
      // Just above the tile or box, so the ring is never buried in it.
      ring.position.copy(t.at).multiplyScalar(t.at.length() > DOME_R * 0.9 ? 1.012 : 1);
      ring.userData.base = t.local ? 1.6 + 0.4 * Math.min(t.weight - 1, 4) : 4.5 + 1.2 * Math.min(t.weight - 1, 4);
      ring.userData.phase = hash(key) * Math.PI * 2;
      this.group.add(ring);
      this.rings.push(ring);
      if (t.name && named.has(key)) this.labels.set(`live-target:${key}`, t.name, toPlain(ring.position.clone().multiplyScalar(1.02)), 5500, { px: 13, color: t.color, views: ['graph'] });
    }
  }

  private satellite(bot: string): Satellite {
    const id = bot;
    const have = this.sats.get(id);
    if (have) return have;
    const color = TIER_COLORS[tierOf(bot)];
    const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(SAT_RADIUS), new THREE.MeshBasicMaterial({ color, wireframe: true }));
    const { mat: beamMat, shift } = flowingDash({ color, dashSize: 0.8, gapSize: 0.8, transparent: true, depthWrite: false });
    const beams = new THREE.LineSegments(new THREE.BufferGeometry(), beamMat);
    beams.userData.shift = shift;
    this.group.add(mesh, beams);
    const iconUrl = botIcon(bot);
    let icon: THREE.Sprite | null = null;
    if (iconUrl) {
      // Tinted to 58% grey: a white icon then stays under the bloom threshold (~0.62
      // luminance, see READER_DIM), so it reads as a mark, not a glow.
      icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.iconTexture(iconUrl), color: ICON_DIM, transparent: true, depthWrite: false, fog: false }));
      icon.scale.setScalar(2.2); // inside the octahedron (radius 2.4), facing the camera while the wireframe spins
      this.group.add(icon);
    }
    const sat: Satellite = {
      key: `live-bot:${id}`, bot, mesh, icon, anchor: new THREE.Vector3(), phase: hash(id) * 6.28,
      targets: [], beams, glows: [],
    };
    this.sats.set(id, sat);
    return sat;
  }

  /** One texture per icon file, shared by every satellite of that brand and kept across polls. */
  private iconTextures = new Map<string, THREE.Texture>();
  private iconTexture(url: string): THREE.Texture {
    let t = this.iconTextures.get(url);
    if (!t) {
      t = new THREE.TextureLoader().load(url);
      t.colorSpace = THREE.SRGBColorSpace;
      this.iconTextures.set(url, t);
    }
    return t;
  }

  /** Position and label every marker: over its operator's headquarters at its tier's height (agentSpot, #154). */
  private placeSatellites() {
    for (const s of this.sats.values()) {
      const tier = tierOf(s.bot);
      const { at, operator } = agentSpot(s.bot);
      const suffix = !operator ? ' · location unknown' : operator !== botName(s.bot) ? ` · ${operator}` : '';
      s.anchor.set(...domeDirection(at[0], at[1])).multiplyScalar(DOME_R * TIER_ORBIT[tier]);
      // A new satellite starts at its anchor, not at the origin, until tick() takes over (#168).
      if (s.mesh.position.lengthSq() === 0) {
        s.mesh.position.copy(s.anchor);
        s.icon?.position.copy(s.anchor);
      }
      this.labels.set(s.key, botName(s.bot) + suffix, toPlain(captionAnchor(s.anchor)), 6000, { px: 13, color: TIER_COLORS[tier], views: ['graph'] });
    }
  }

  /** Show a stand-in for `row`'s agent at `at` (see `proxy`); null fades the current one out. */
  setProxy(row: string | null, at?: THREE.Vector3) {
    if (!row || !at) {
      if (this.proxy) this.proxy.show = false;
      return;
    }
    const b = this.botPaths.get(row);
    if (!b) return;
    this.dropProxy();
    const color = TIER_COLORS[tierOf(b.sat.bot)];
    const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(SAT_RADIUS), new THREE.MeshBasicMaterial({ color, wireframe: true, transparent: true, opacity: 0 }));
    const url = botIcon(b.sat.bot);
    const icon = url ? new THREE.Sprite(new THREE.SpriteMaterial({ map: this.iconTexture(url), color: ICON_DIM, transparent: true, opacity: 0, depthWrite: false, fog: false })) : null;
    icon?.scale.setScalar(2.2);
    const { mat: beamMat, shift } = flowingDash({ color, dashSize: 0.8, gapSize: 0.8, transparent: true, opacity: 0, depthWrite: false });
    const beam = new THREE.Line(new THREE.BufferGeometry().setFromPoints([at, b.at]), beamMat);
    beam.userData.shift = shift;
    const link = new THREE.Line(new THREE.BufferGeometry().setFromPoints([b.sat.anchor, at]), new THREE.LineDashedMaterial({ color, dashSize: 0.4, gapSize: 1.6, transparent: true, opacity: 0, depthWrite: false }));
    this.group.add(mesh, beam, link);
    if (icon) this.group.add(icon);
    this.proxy = { row, entity: b.entity ?? null, at: at.clone(), alpha: 0, show: true, mesh, icon, beam, link };
  }

  /**
   * The rendered badge of a satellite, by its caption key: its octahedron's vertices in world
   * space as drawn now (hover and spin included). Null when there is no such satellite.
   */
  satCorners(key: string): THREE.Vector3[] | null {
    const s = [...this.sats.values()].find((x) => x.key === key);
    if (!s) return null;
    s.mesh.updateMatrixWorld();
    const pos = s.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    return Array.from({ length: pos.count }, (_, i) => s.mesh.localToWorld(new THREE.Vector3().fromBufferAttribute(pos, i)));
  }

  /**
   * The stand-in while it is drawn at all, fading in, shown or fading out (#158): the entity its
   * row fetches, and a ball that holds its badge and icon wherever the hover takes them. Null once
   * it is invisible.
   */
  get standIn(): { entity: string | null; c: THREE.Vector3; r: number } | null {
    const p = this.proxy;
    if (!p || (!p.show && p.alpha === 0)) return null;
    return { entity: p.entity, c: p.at, r: SAT_RADIUS + SAT_HOVER * p.at.length() };
  }

  /**
   * The stand-in's badge as drawn now (#158): its octahedron's vertices and its icon's corners
   * (the icon faces `camera`), in world space. Null when no stand-in is drawn.
   */
  proxyCorners(camera: THREE.Camera): THREE.Vector3[] | null {
    const p = this.proxy;
    if (!p || (!p.show && p.alpha === 0)) return null;
    p.mesh.updateMatrixWorld();
    const pos = p.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const out = Array.from({ length: pos.count }, (_, i) => p.mesh.localToWorld(new THREE.Vector3().fromBufferAttribute(pos, i)));
    if (p.icon) {
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
      const half = p.icon.scale.x / 2;
      for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]])
        out.push(p.icon.position.clone().addScaledVector(right, a * half).addScaledVector(up, b * half));
    }
    return out;
  }

  /** Where the shown stand-in hovers, or null when none is shown. */
  get proxyAt(): THREE.Vector3 | null {
    return this.proxy?.show ? this.proxy.at : null;
  }

  /** Whether a stand-in is shown or still fading in. */
  get proxyShown(): boolean {
    return !!this.proxy?.show;
  }

  private dropProxy() {
    const p = this.proxy;
    if (!p) return;
    this.group.remove(p.mesh, p.beam, p.link);
    if (p.icon) {
      this.group.remove(p.icon);
      p.icon.material.dispose();
    }
    p.mesh.geometry.dispose();
    p.mesh.material.dispose();
    p.beam.geometry.dispose();
    p.beam.material.dispose();
    p.link.geometry.dispose();
    p.link.material.dispose();
    this.proxy = null;
  }

  private tickProxy(t: number) {
    const dt = this.lastTick === null ? 0 : Math.min(0.1, Math.max(0, t - this.lastTick));
    this.lastTick = t;
    const p = this.proxy;
    if (!p) return;
    const b = this.botPaths.get(p.row);
    if (!b) p.show = false;
    p.alpha = Math.min(1, Math.max(0, p.alpha + (p.show ? 1 : -1) * (dt / PROXY_FADE_S)));
    if (!p.show && p.alpha === 0) return this.dropProxy();
    const a = p.alpha * p.alpha * (3 - 2 * p.alpha); // smoothstep
    p.mesh.position.copy(p.at).multiplyScalar(1 + SAT_HOVER * Math.sin(t * 1.3));
    p.mesh.rotation.set(t * 0.7, t * 1.1, 0);
    p.mesh.material.opacity = a;
    if (p.icon) {
      p.icon.position.copy(p.mesh.position);
      p.icon.material.opacity = a;
    }
    if (b) {
      const beam = p.beam.geometry.getAttribute('position') as THREE.BufferAttribute;
      beam.setXYZ(0, p.mesh.position.x, p.mesh.position.y, p.mesh.position.z);
      beam.setXYZ(1, b.at.x, b.at.y, b.at.z);
      beam.needsUpdate = true;
      const link = p.link.geometry.getAttribute('position') as THREE.BufferAttribute;
      link.setXYZ(0, b.sat.mesh.position.x, b.sat.mesh.position.y, b.sat.mesh.position.z);
      link.setXYZ(1, p.mesh.position.x, p.mesh.position.y, p.mesh.position.z);
      link.needsUpdate = true;
    }
    updateLineDistances(p.beam.geometry, false);
    updateLineDistances(p.link.geometry, false);
    (p.beam.userData.shift as { value: number }).value = -t * 4;
    p.beam.material.opacity = 0.85 * a;
    p.link.material.opacity = 0.3 * a;
  }

  /** Hover, beams and pulses; call every frame. `eye` is the camera: pins show only outside the dome, on its near side. */
  /** `still` (reduced motion) freezes the halo grain; the halos themselves stay. */
  tick(t: number, eye: THREE.Vector3, still = false) {
    const grain = still ? 0 : t;
    this.tickProxy(t);
    const outside = eye.length() > DOME_R;
    this.pinGroup.visible = outside;
    if (outside)
      for (const pin of this.pins) {
        pin.visible = pin.position.dot(eye) > DOME_R * DOME_R; // near hemisphere only
        pin.material.opacity = 0.35 + 0.1 * Math.sin(t * 2.4 + pin.userData.phase);
        pin.scale.setScalar(1.3 * (1 + 0.15 * Math.sin(t * 2.4 + pin.userData.phase)));
      }
    // Target rings close in on the article, a pseudo zoom-in: each starts wide
    // and faint, contracts as it brightens, and fades out just before the
    // centre, so the loop restarts unseen.
    for (const ring of this.rings) {
      const k = ((t * 0.6 + ring.userData.phase) % 1 + 1) % 1;
      ring.scale.setScalar(ring.userData.base * (1.3 - 0.6 * k));
      ring.material.opacity = 0.95 * THREE.MathUtils.smoothstep(k, 0, 0.6) * (1 - THREE.MathUtils.smoothstep(k, 0.85, 1));
    }
    // Dashes flow toward the article. Each arc has its own uniform; they share one clock.
    for (const arc of this.arcs) (arc.userData.shift as { value: number }).value = -t * 3;
    for (const h of this.halos) h.material.uniforms.uTime.value = grain;
    for (const s of this.sats.values()) {
      s.mesh.position.copy(s.anchor).multiplyScalar(1 + SAT_HOVER * Math.sin(t * 1.3 + s.phase)); // a gentle hover
      s.mesh.rotation.set(t * 0.7, t * 1.1, 0);
      s.icon?.position.copy(s.mesh.position);
      this.labels.move(s.key, toPlain(s.mesh.position.clone().multiplyScalar(CAPTION_LIFT)));
      const pos = s.beams.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
      if (!pos) continue;
      s.targets.forEach((g, i) => {
        pos.setXYZ(i * 2, s.mesh.position.x, s.mesh.position.y, s.mesh.position.z);
        pos.setXYZ(i * 2 + 1, g.at.x, g.at.y, g.at.z);
      });
      pos.needsUpdate = true;
      if (s.targets.length) updateLineDistances(s.beams.geometry, true); // the placeholder pair stays hidden
      (s.beams.userData.shift as { value: number }).value = -t * 4;
      s.beams.material.opacity = s.targets.length ? 0.35 + 0.5 * Math.max(...s.targets.map((g) => g.fresh)) : 0;
      s.targets.forEach((g, i) => {
        const glow = s.glows[i];
        if (!glow) return;
        placeBeam(glow, s.mesh.position, g.at, 0.45);
        glow.material.uniforms.uA.value = 0.22 + 0.33 * g.fresh;
        glow.material.uniforms.uTime.value = grain;
      });
    }
  }

  /** Remove everything the feed drew; `keepSatellites` keeps each bot's marker and caption for the next poll (#168). */
  clear(keepSatellites = false) {
    for (const arc of this.arcs) {
      this.readerGroup.remove(arc);
      arc.geometry.dispose();
      arc.material.dispose();
    }
    for (const h of this.halos) {
      this.readerGroup.remove(h);
      h.geometry.dispose();
      h.material.dispose();
    }
    this.halos = [];
    // Sprites share one geometry across three.js: dispose only their materials.
    for (const dot of this.dots) {
      this.readerGroup.remove(dot);
      dot.material.dispose();
    }
    for (const ring of this.rings) {
      this.group.remove(ring);
      ring.material.dispose();
    }
    for (const pin of this.pins) {
      this.pinGroup.remove(pin);
      pin.material.dispose();
    }
    this.pins = [];
    for (const key of this.targets.keys()) this.labels.set(`live-target:${key}`, null, { x: 0, y: 0, z: 0 }, 0);
    this.rings = [];
    this.targets.clear();
    this.entityHits.clear();
    this.readerPaths.clear();
    this.botPaths.clear();
    this.arcs = [];
    this.dots = [];
    this.seats.clear();
    for (const [bot, s] of this.sats) {
      if (keepSatellites) {
        // Kept for the next poll (#168): only what the poll rebuilds goes.
        s.targets = [];
        this.dropGlows(s);
      } else this.dropSatellite(bot, s);
    }
  }

  private dropGlows(s: Satellite) {
    // The glows share softLine's unit beam: dispose only their materials.
    for (const g of s.glows) {
      this.group.remove(g);
      g.material.dispose();
    }
    s.glows = [];
  }

  private dropSatellite(bot: string, s: Satellite) {
    this.group.remove(s.mesh, s.beams);
    if (s.icon) {
      this.group.remove(s.icon);
      s.icon.material.dispose(); // the texture stays in iconTextures for the next poll
    }
    s.mesh.geometry.dispose();
    s.mesh.material.dispose();
    s.beams.geometry.dispose();
    s.beams.material.dispose();
    this.dropGlows(s);
    this.labels.set(s.key, null, toPlain(s.anchor), 0);
    this.sats.delete(bot);
  }
}

const toVec = (v: Vec3 | null) => (v ? new THREE.Vector3(v.x, v.y, v.z) : null);
const toPlain = (v: THREE.Vector3): Vec3 => ({ x: v.x, y: v.y, z: v.z });
