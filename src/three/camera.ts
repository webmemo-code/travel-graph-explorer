// Camera framing and flight paths as pure functions: vectors in, keyframes out.
// No scene access, so every shot can be tested without WebGL (camera.test.ts).
import * as THREE from 'three';
import { DOME_R } from '../data/globe';
import { WHEEL_R, WHEEL_R0, onWheel } from '../data/topicWheel';

export interface CameraKeyframe {
  position: { x: number; y: number; z: number };
  target: { x: number; y: number; z: number };
}

export const kf = (p: [number, number, number], t: [number, number, number]): CameraKeyframe => ({
  position: { x: p[0], y: p[1], z: p[2] },
  target: { x: t[0], y: t[1], z: t[2] },
});

const vec = (p: { x: number; y: number; z: number }) => new THREE.Vector3(p.x, p.y, p.z);
const key = (eye: THREE.Vector3, target: THREE.Vector3) => kf(eye.toArray(), target.toArray());
const UP = new THREE.Vector3(0, 1, 0);

/** Any unit vector perpendicular to `v`, chosen the same way every time. */
function perpendicular(v: THREE.Vector3): THREE.Vector3 {
  const p = new THREE.Vector3().crossVectors(v, UP);
  if (p.lengthSq() < 1e-6) p.crossVectors(v, new THREE.Vector3(1, 0, 0));
  return p.normalize();
}

// ---------- who may move the camera ----------

/** Who asked for a flight; a higher owner's flight cannot be replaced by a lower one's. */
export type CameraOwner = 'drift' | 'follow' | 'tour' | 'select' | 'user';
const RANK: Record<CameraOwner, number> = { drift: 0, follow: 1, tour: 2, select: 3, user: 4 };
export const outranks = (a: CameraOwner, b: CameraOwner) => RANK[a] > RANK[b];

/**
 * How a flight ended: it landed ('done'), another flight or the user took over
 * while it flew ('cancelled'), or it never started because a higher owner's
 * flight was running ('refused'). Only 'done' means the camera got there.
 */
export type FlightResult = 'done' | 'cancelled' | 'refused';

// ---------- flight paths ----------

/**
 * `orbit` swings round the globe centre (graph view, both eyes outside the
 * skin); `linear` is the straight move for everything else (inside the dome,
 * the offset system stack).
 */
export type PathPolicy = 'orbit' | 'linear';

export function pathPolicy(from: CameraKeyframe, to: CameraKeyframe, globe: boolean): PathPolicy {
  return globe && vec(from.position).length() > DOME_R && vec(to.position).length() > DOME_R ? 'orbit' : 'linear';
}

/**
 * The camera at eased progress `e` (0..1). Orbit: the eye's direction slerps on
 * a great circle and its distance lerps, so it never comes closer to the
 * centre than the nearer end point; antipodal ends turn about a fixed axis.
 * The target always lerps.
 */
export function pathAt(from: CameraKeyframe, to: CameraKeyframe, e: number, policy: PathPolicy): { position: THREE.Vector3; target: THREE.Vector3 } {
  const target = vec(from.target).lerp(vec(to.target), e);
  const p0 = vec(from.position);
  const p1 = vec(to.position);
  if (policy === 'linear') return { position: p0.lerp(p1, e), target };
  const r0 = p0.length();
  const r1 = p1.length();
  const a = p0.clone().divideScalar(r0);
  const b = p1.clone().divideScalar(r1);
  const angle = Math.acos(THREE.MathUtils.clamp(a.dot(b), -1, 1));
  let dir: THREE.Vector3;
  if (angle < 1e-4) dir = a.lerp(b, e).normalize();
  else {
    const axis = new THREE.Vector3().crossVectors(a, b);
    if (axis.lengthSq() < 1e-8) axis.copy(perpendicular(a));
    dir = a.applyAxisAngle(axis.normalize(), angle * e);
  }
  return { position: dir.multiplyScalar(r0 + (r1 - r0) * e), target };
}

// ---------- visibility ----------

/** Whether `p` can be seen from `eye`: outside the globe, and the sight line does not pass through it. */
export function visibleFrom(eye: THREE.Vector3, p: THREE.Vector3, r = DOME_R * 0.99): boolean {
  if (p.length() < r) return false;
  const d = p.clone().sub(eye);
  const a = d.dot(d);
  const b = 2 * eye.dot(d);
  const c = eye.dot(eye) - r * r;
  const disc = b * b - 4 * a * c;
  if (disc <= 0) return true;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return !(t > 0 && t < 1 - 1e-6);
}

// ---------- framing a live pair ----------

export interface FrameOpts {
  /** Half-angle tangents of the HUD's free rectangle (see GraphScene.frameTans). */
  tanH: number;
  tanV: number;
  /** The current eye: of two equal shots, the one on its side wins. */
  eye?: THREE.Vector3;
  /** Share of the free rectangle kept empty at its edges. */
  margin?: number;
  /**
   * The subject's label, centred above its anchor `at` (the subject itself
   * when missing; a wheel topic's label sits on top of its tick): half its
   * width and its height as shares of the free rectangle's half-width and
   * half-height. Shots keep it inside the margin (frameAgentInterior).
   */
  label?: { w: number; h: number; at?: THREE.Vector3 };
  /** The agent's caption, as `label`, anchored at the satellite unless `at` says otherwise: shown whole too (Codex on #142). */
  agentLabel?: { w: number; h: number; at?: THREE.Vector3 };
  /** Lowest y (-1..1, bottom to top of the free rectangle) the subject, its label and the satellite may take: a pop-up below. */
  floor?: number;
  /**
   * The agent's badge around the curve's first point (framePair, #158): its mesh's world
   * radius and its hover, a share of the anchor's distance from the centre. The badge is
   * fitted as a sphere of radius `r + hover * |anchor|`, so depth and hover are covered.
   */
  badge?: { r: number; hover: number };
  /**
   * Other entities' faces as balls (centre, radius) an interior shot must see past (#202): none may
   * stand between the eye and the subject, nor sit so close in front of the eye that it fills the frame.
   */
  obstacles?: { c: THREE.Vector3; r: number }[];
}

export interface PairFrame {
  key: CameraKeyframe;
  /** True when the whole curve is in frame; false for the destination-only fallback. */
  full: boolean;
}

/**
 * Distance from `target` along `dir` at which every point fits inside the free rectangle;
 * with `sphere`, a ball of that radius around the first point fits wholly too.
 */
function fitDistance(points: THREE.Vector3[], target: THREE.Vector3, dir: THREE.Vector3, o: FrameOpts, sphere = 0): number {
  const m = 1 - (o.margin ?? 0.15);
  const right = new THREE.Vector3().crossVectors(UP, dir);
  if (right.lengthSq() < 1e-6) right.copy(perpendicular(dir));
  right.normalize();
  const up = new THREE.Vector3().crossVectors(dir, right).normalize();
  const th = o.tanH * m;
  const tv = o.tanV * m;
  let dist = 0;
  points.forEach((p, i) => {
    const q = p.clone().sub(target);
    const z = q.dot(dir);
    // A ball stays inside a side plane of the frustum when its centre is r * sqrt(1 + tan^2) / tan deeper.
    const r = i === 0 ? sphere : 0;
    dist = Math.max(dist, z + (Math.abs(q.dot(right)) + r * Math.hypot(1, th)) / th, z + (Math.abs(q.dot(up)) + r * Math.hypot(1, tv)) / tv);
  });
  return dist;
}

/** The badge's bounding ball radius for a satellite anchored at `anchor` (FrameOpts.badge). */
export const badgeRadius = (anchor: THREE.Vector3, b: { r: number; hover: number }) => b.r + b.hover * anchor.length();

/**
 * Whether a ball lies wholly inside the free rectangle's margin from `eye` looking at `target`:
 * its distance to each side plane of the frustum is at least its radius (exact, perspective included).
 */
export function ballInFrame(eye: THREE.Vector3, target: THREE.Vector3, c: THREE.Vector3, r: number, o: FrameOpts): boolean {
  const m = 1 - (o.margin ?? 0.15);
  const fwd = target.clone().sub(eye).normalize();
  const right = new THREE.Vector3().crossVectors(fwd, UP);
  if (right.lengthSq() < 1e-6) right.copy(perpendicular(fwd));
  right.normalize();
  const up = new THREE.Vector3().crossVectors(right, fwd);
  const q = c.clone().sub(eye);
  const z = q.dot(fwd);
  const th = o.tanH * m;
  const tv = o.tanV * m;
  return z > r && Math.abs(q.dot(right)) <= th * z - r * Math.hypot(1, th) && Math.abs(q.dot(up)) <= tv * z - r * Math.hypot(1, tv);
}

/**
 * Whether a caption (FrameOpts.agentLabel) lies wholly inside the margin: centred above its
 * anchor, checked at both ends of the satellite's hover, which carries the caption with it.
 */
function captionInFrame(eye: THREE.Vector3, target: THREE.Vector3, g: NonNullable<FrameOpts['agentLabel']>, at: THREE.Vector3, hover: number, o: FrameOpts): boolean {
  const m = 1 - (o.margin ?? 0.15);
  return [1 - hover, 1 + hover].every((k) => {
    const a = frameXY(eye, target, at.clone().multiplyScalar(k), o);
    return !!a && Math.abs(a.x) + g.w <= m && a.y + g.h <= m && a.y >= -m;
  });
}

/**
 * Frame a rendered origin -> destination curve (first point origin, last
 * destination). The eye looks down on the curve's middle, tilted 20 degrees off
 * the curve's plane so an arc reads as a curve, and backs off until every point
 * fits. If any point would hide behind the globe (long arcs dip below the
 * skin), frame the destination instead, from the side away from the origin, so
 * the arc rises over the horizon.
 *
 * An agent's article fetch (#158) passes its badge and caption: the shot then also keeps
 * the whole badge and the caption inside the margin. Tried in order (Codex on #158): the
 * plain shot, the other side, backing off on either side, then the target nudged toward
 * the satellite. If none fits, the plain shot stays (target and beam read), and a curve
 * hidden behind the globe still gets the destination-only frame. Without badge or caption
 * the result is the plain shot, as before.
 */
export function framePair(points: THREE.Vector3[], o: FrameOpts): PairFrame {
  const plain = framePlain(points, o);
  if (!plain.full || (!o.badge && !o.agentLabel)) return plain;
  const from = points[0];
  const r = o.badge ? badgeRadius(from, o.badge) : 0;
  const hover = o.badge?.hover ?? 0;
  const g = o.agentLabel;
  const fits = (eye: THREE.Vector3, target: THREE.Vector3) =>
    points.every((p) => visibleFrom(eye, p)) &&
    (!o.badge || ballInFrame(eye, target, from, r, o)) &&
    (!g || captionInFrame(eye, target, g, g.at ?? from, hover, o));
  const p0 = plain.key.position;
  const t0 = plain.key.target;
  if (fits(new THREE.Vector3(p0.x, p0.y, p0.z), new THREE.Vector3(t0.x, t0.y, t0.z))) return plain;
  const { sides, dir } = pairSides(points, o);
  const order = dir === sides[0] ? sides : [sides[1], sides[0]];
  const centre = points.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(points.length);
  for (const nudge of [0, 0.15, 0.3])
    for (const k of PULLBACK)
      for (const d of order) {
        const target = centre.clone().lerp(from, nudge);
        const eye = target.clone().addScaledVector(d, aboveBars(target, d, fitDistance(points, target, d, o, r)) * k);
        if (fits(eye, target)) return { key: key(eye, target), full: true };
      }
  return plain;
}

/** Back-off factors on the fit distance tried by framePair for a badge and caption (#158). */
const PULLBACK = [1, 1.15, 1.3, 1.5, 1.75, 2];

/** The two eye directions of a pair shot, tilted 20 degrees off the curve's plane, and the one nearer the current eye. */
function pairSides(points: THREE.Vector3[], o: FrameOpts): { sides: THREE.Vector3[]; dir: THREE.Vector3 } {
  const from = points[0];
  const to = points[points.length - 1];
  const mid = points[Math.floor(points.length / 2)];
  const n = from.clone().normalize().add(to.clone().normalize());
  if (n.lengthSq() < 1e-6) n.copy(mid);
  n.normalize();
  let across = new THREE.Vector3().crossVectors(from, to);
  across = across.lengthSq() < 1e-6 ? perpendicular(n) : across.normalize();
  const tilt = THREE.MathUtils.degToRad(20);
  const sides = [1, -1].map((s) => n.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(across, s * Math.sin(tilt)).normalize());
  const dir = o.eye && sides[1].dot(o.eye) > sides[0].dot(o.eye) ? sides[1] : sides[0];
  return { sides, dir };
}

/** A fit distance raised to at least 0.45 R and until the eye clears the country bars, as high as an article shot (framePost). */
function aboveBars(target: THREE.Vector3, dir: THREE.Vector3, fit: number): number {
  let dist = Math.max(fit, DOME_R * 0.45);
  while (target.clone().addScaledVector(dir, dist).length() < DOME_R * 1.75) dist += 1;
  return dist;
}

/** framePair's shot from points alone (before #158): the side nearer the eye, backed off until the curve fits. */
function framePlain(points: THREE.Vector3[], o: FrameOpts): PairFrame {
  const from = points[0];
  const to = points[points.length - 1];
  const { dir } = pairSides(points, o);
  const target = points.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(points.length);
  // Stay above the country bars, as high as an article shot (framePost), however short the hop.
  const eye = target.clone().addScaledVector(dir, aboveBars(target, dir, fitDistance(points, target, dir, o)));
  if (points.every((p) => visibleFrom(eye, p))) return { key: key(eye, target), full: true };
  return { key: frameDestination(from, to), full: false };
}

/**
 * An AI agent fetching an entity inside the dome, framed from outside (live
 * view stays outside): the beam from the satellite down to where it enters the
 * skin. The entity itself sits inside, behind the skin, so the entry point
 * stands in for it.
 */
export function beamToSkin(points: THREE.Vector3[], r = DOME_R): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.length() >= r) {
      out.push(p.clone());
      continue;
    }
    // First point inside: add the crossing between it and the last outside one.
    const prev = out[out.length - 1];
    if (prev) {
      const a = prev.length() - r;
      const t = a / (a + (r - p.length()));
      out.push(prev.clone().lerp(p, t).setLength(r));
    }
    break;
  }
  return out.length >= 2 ? out : [points[0].clone(), points[points.length - 1].clone().setLength(r)];
}

/**
 * An AI agent fetching an entity, framed over the agent's shoulder (#82): the
 * satellite in the foreground, the skin above the entity (where its country
 * flashes) behind it. The eye sits on the far side of the satellite, 15 degrees
 * off the satellite -> destination line so the satellite does not cover the
 * destination. When the satellite is below the destination's horizon no such
 * shot sees both, and the pair is framed as any other.
 */
export function frameAgent(sat: THREE.Vector3, entity: THREE.Vector3, o: FrameOpts): PairFrame {
  const dest = entity.clone().setLength(DOME_R);
  const out = dest.clone().normalize();
  const back = sat.clone().sub(dest);
  // Over the shoulder needs the satellite above the destination's horizon, with some margin.
  if (back.clone().normalize().dot(out) > 0.15) {
    let across = new THREE.Vector3().crossVectors(back, out);
    across = across.lengthSq() < 1e-6 ? perpendicular(back.clone().normalize()) : across.normalize();
    const tilt = THREE.MathUtils.degToRad(15);
    const sides = [1, -1].map((s) => back.clone().normalize().applyAxisAngle(across, s * tilt));
    // Of the two tilts, the one that lifts the eye further off the globe.
    const dir = sides[0].dot(out) >= sides[1].dot(out) ? sides[0] : sides[1];
    const target = dest.clone().lerp(sat, 0.3);
    const points = [sat, dest];
    // With a badge (a stand-in, #158), the whole badge fits too, not only its anchor.
    const dist = Math.max(fitDistance(points, target, dir, o, o.badge ? badgeRadius(sat, o.badge) : 0), sat.distanceTo(target) * 1.25);
    const eye = target.clone().addScaledVector(dir, dist);
    if (eye.length() > DOME_R * 1.2 && visibleFrom(eye, dest) && eye.distanceTo(sat) < eye.distanceTo(dest))
      return { key: key(eye, target), full: true };
  }
  return framePair([sat, dest], o);
}

// ---------- an agent fetch, seen from inside (#135) ----------

/** Eye offsets from the entity tried by frameAgentInterior: angles off the agent line, distances (turns: see there). */
const INTERIOR_TILTS = [30, 45, 60].map((d) => THREE.MathUtils.degToRad(d));
const INTERIOR_DISTS = [14, 20, 28];
/**
 * Tried only when the grid above finds nothing (phones, #135): shallow tilts stand nearly behind
 * the entity, so a satellite far off still fits a narrow frame; nearer eyes stay inside the dome
 * for an entity close to the skin, farther ones fit a long beam.
 */
const INTERIOR_TILTS_WIDE = [10, 15, 20, 30, 45, 60].map((d) => THREE.MathUtils.degToRad(d));
const INTERIOR_DISTS_WIDE = [8, 11, 14, 20, 28, 38];
/**
 * Eyes nearer the entity than this lose a little score, so a wider shot of the same pair wins when
 * one fits (Codex on #142: a close eye fills a phone with the entity's flag or portrait).
 */
const INTERIOR_ROOM_DIST = 14;
const INTERIOR_CLOSE_PENALTY = 0.3;
/** Starting values (#135): tune against rendered captures, not these numbers alone. */
export const INTERIOR_MIN_SEPARATION = 0.35; // share of the free rectangle's diagonal, in pixels, between entity and agent
export const INTERIOR_BEAM_DEG: [number, number] = [25, 65]; // the beam off horizontal, in screen pixels
/** Outweighs any separation or angle difference: a shot with the agent above the entity wins when one exists. */
const INTERIOR_RISING_BONUS = 1;
/** Then, for a wheel topic, the wheel's far side from the agent: below the wheel, looking up past it. */
const INTERIOR_FAR_SIDE_BONUS = 0.5;

/** Where `p` lands in a frame from `eye` toward `target`: -1..1 across the free rectangle; null when behind. */
function frameXY(eye: THREE.Vector3, target: THREE.Vector3, p: THREE.Vector3, o: FrameOpts): { x: number; y: number } | null {
  const fwd = target.clone().sub(eye).normalize();
  const right = new THREE.Vector3().crossVectors(fwd, UP);
  if (right.lengthSq() < 1e-6) right.copy(perpendicular(fwd));
  right.normalize();
  const up = new THREE.Vector3().crossVectors(right, fwd);
  const q = p.clone().sub(eye);
  const z = q.dot(fwd);
  if (z <= 1e-3) return null;
  return { x: q.dot(right) / (z * o.tanH), y: q.dot(up) / (z * o.tanV) };
}

/** Whether an eye stays clear of the wheel slab, the hub and the skin. */
function clearEye(eye: THREE.Vector3): boolean {
  const r = Math.hypot(eye.x, eye.z);
  if (eye.length() > DOME_R * 0.85) return false;
  if (Math.abs(eye.y) < 4 && r <= WHEEL_R + 2) return false; // in or grazing the wheel
  return !(r < WHEEL_R0 + 2 && eye.y > -2 && eye.y < 8); // inside the hub
}

/**
 * An AI agent fetching an entity inside the dome, from inside (#135): the
 * entity in the foreground, the beam on a diagonal up to the agent's satellite
 * in the background. The eye sits behind the entity, off the line from the
 * agent, and looks at the angular middle of entity and satellite, so the two
 * sit at opposite ends of the frame.
 *
 * The eye leaves the agent line sideways, tilted up or down, so a narrow
 * phone frame can stack entity and satellite as well as a wide one sets them
 * side by side. A wheel topic is seen from below the wheel when the satellite
 * is above it (and the other way round), unless only the other side gives a
 * rising beam. Of the candidates that keep both in the
 * free rectangle, far enough apart and with the beam diagonal on screen, the
 * one with the entity below the agent on screen wins, then the widest with the
 * beam nearest 45 degrees, with a small bonus for staying near the
 * current eye. A wider grid of eyes is tried only when none passes, so the
 * shots a roomy screen gets stay as they were. Null when that fails too: the
 * caller keeps the outside shot.
 */
export function frameAgentInterior(sat: THREE.Vector3, entity: THREE.Vector3, o: FrameOpts): PairFrame | null {
  return (
    searchInterior(sat, entity, o, INTERIOR_TILTS, INTERIOR_DISTS) ??
    searchInterior(sat, entity, o, INTERIOR_TILTS_WIDE, INTERIOR_DISTS_WIDE)
  );
}

/**
 * Whether an interior frame keeps everything readable, and where entity and satellite land: both
 * in the free rectangle; the entity's label above its anchor (by default 15% of the height); the
 * agent's caption at both ends of the satellite's hover, when `badge` gives it (#158, case 2:
 * the caption's live position follows the hover, so a fit measured from it depends on the moment);
 * the whole badge; and, under an open pop-up, all of them above its edge. Null when any fails.
 */
function interiorFrame(eye: THREE.Vector3, target: THREE.Vector3, sat: THREE.Vector3, entity: THREE.Vector3, o: FrameOpts): { e: { x: number; y: number }; s: { x: number; y: number } } | null {
  const m = 1 - (o.margin ?? 0.15);
  const f = o.floor;
  const e = frameXY(eye, target, entity, o);
  const s = frameXY(eye, target, sat, o);
  if (!e || !s) return null;
  if (Math.abs(e.x) > m || Math.abs(e.y) > m || Math.abs(s.x) > m || Math.abs(s.y) > m) return null;
  if (f !== undefined && (e.y < f || s.y < f)) return null;
  const a = o.label?.at ? frameXY(eye, target, o.label.at, o) : e;
  const lw = o.label?.w ?? 0;
  const lh = o.label?.h ?? m * 0.15;
  if (!a || Math.abs(a.x) + lw > m || a.y + lh > m || a.y < -m || (f !== undefined && a.y < f)) return null;
  const g = o.agentLabel;
  if (g) {
    const hover = o.badge?.hover ?? 0;
    for (const k of g.at ? [1 - hover, 1 + hover] : [1]) {
      const ga = g.at ? frameXY(eye, target, g.at.clone().multiplyScalar(k), o) : s;
      if (!ga || Math.abs(ga.x) + g.w > m || ga.y + g.h > m || ga.y < -m || (f !== undefined && ga.y < f)) return null;
    }
  }
  if (o.badge) {
    const r = badgeRadius(sat, o.badge);
    if (!ballInFrame(eye, target, sat, r, o) || (f !== undefined && !ballAbove(eye, target, sat, r, f, o))) return null;
  }
  return { e, s };
}

/**
 * Whether a ball lies wholly above the free rectangle's height `floor` (-1..1) from `eye`: its
 * distance to the plane through the eye at that screen height is at least its radius.
 */
export function ballAbove(eye: THREE.Vector3, target: THREE.Vector3, c: THREE.Vector3, r: number, floor: number, o: FrameOpts): boolean {
  const fwd = target.clone().sub(eye).normalize();
  const right = new THREE.Vector3().crossVectors(fwd, UP);
  if (right.lengthSq() < 1e-6) right.copy(perpendicular(fwd));
  right.normalize();
  const up = new THREE.Vector3().crossVectors(right, fwd);
  const q = c.clone().sub(eye);
  const z = q.dot(fwd);
  const k = floor * o.tanV;
  return z > r && (q.dot(up) - k * z) / Math.hypot(1, k) >= r;
}

/** An obstacle whose on-screen radius exceeds this share of the frame's half-height fills too much of it (#202). */
export const OBSTACLE_MAX_SHARE = 0.5;

/**
 * Whether another entity's face spoils an interior shot (#202): it stands between the eye and
 * `entity` (the sight line passes within its radius, short of the subject's own last unit), or it
 * sits in frame so near the eye that its radius covers more than OBSTACLE_MAX_SHARE of the frame's
 * half-height. In the Swiss cluster both happen: Scotland's eye once sat 0.6 units behind a logo.
 */
export function blocked(eye: THREE.Vector3, target: THREE.Vector3, entity: THREE.Vector3, obstacles: { c: THREE.Vector3; r: number }[], o: FrameOpts): boolean {
  const ray = entity.clone().sub(eye);
  const len = ray.length();
  ray.normalize();
  const fwd = target.clone().sub(eye).normalize();
  for (const b of obstacles) {
    const q = b.c.clone().sub(eye);
    const t = q.dot(ray);
    if (t > 0 && t < len - 1 && q.clone().addScaledVector(ray, -t).length() < b.r) return true;
    const z = q.dot(fwd);
    if (z <= 0) continue;
    // Size against the frame's height; overlap per axis, each in its own half-extent (Codex on #205).
    const share = b.r / (z * o.tanV);
    if (share <= OBSTACLE_MAX_SHARE) continue;
    const xy = frameXY(eye, target, b.c, o);
    if (xy && Math.abs(xy.x) < 1 + b.r / (z * o.tanH) && Math.abs(xy.y) < 1 + share) return true;
  }
  return false;
}

/**
 * A composition preference, not a rule (#206): below the rising-beam bonus, and never for a wheel
 * topic, whose far-side framing stands. It tips a close call between valid shots toward one with
 * the wheel rim behind the subject, never a fit from the wider grid over one from the first.
 */
export const WHEEL_BACKDROP_BONUS = 0.25;
/** Rim points sampled by rimBackdrop, and the share of the frame's width their arc must span. */
const RIM_SAMPLES = 48;
const RIM_MIN_SPAN = 0.3;
/** The extra candidate eye's height, just under the rim plane (#206; Walter's reference pose sat at -1.4). */
const RIM_EYE_Y = -1.5;
/** Half the subject's extent on screen, as a share of the frame: a rim point in front of it inside this crosses it. */
const RIM_SUBJECT_SHARE = 0.15;

/**
 * Whether the wheel rim reads as a backdrop to `entity` (#206): rim points in the free rectangle and
 * clear below the subject on screen, at any depth, spanning at least RIM_MIN_SPAN of the frame's
 * width, above an open pop-up's edge (`floor`); and no rim point in front of the subject crossing it. A point peeking in at an edge, or the rim
 * as a strip across the subject, does not count.
 */
export function rimBackdrop(eye: THREE.Vector3, target: THREE.Vector3, entity: THREE.Vector3, o: FrameOpts): boolean {
  const fwd = target.clone().sub(eye).normalize();
  const e = frameXY(eye, target, entity, o);
  if (!e) return false;
  const ze = entity.clone().sub(eye).dot(fwd);
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < RIM_SAMPLES; i++) {
    const a = (i / RIM_SAMPLES) * Math.PI * 2;
    const p = new THREE.Vector3(WHEEL_R * Math.cos(a), 0, WHEEL_R * Math.sin(a));
    const xy = frameXY(eye, target, p, o);
    if (!xy) continue;
    const z = p.sub(eye).dot(fwd);
    if (z < ze && Math.abs(xy.x - e.x) < RIM_SUBJECT_SHARE && Math.abs(xy.y - e.y) < RIM_SUBJECT_SHARE) return false;
    // Scenery may sit in the margin, which only keeps subjects off the edge.
    // Under an open pop-up only the rim above its edge shows (Codex on #207).
    if (Math.abs(xy.x) > 1 || Math.abs(xy.y) > 1 || xy.y < (o.floor ?? -1) || xy.y > e.y - RIM_SUBJECT_SHARE) continue;
    lo = Math.min(lo, xy.x);
    hi = Math.max(hi, xy.x);
  }
  return hi - lo >= 2 * RIM_MIN_SPAN;
}

/** frameAgentInterior over one grid of eye tilts and distances. */
function searchInterior(sat: THREE.Vector3, entity: THREE.Vector3, o: FrameOpts, tilts: number[], dists: number[]): PairFrame | null {
  const toSat = sat.clone().sub(entity).normalize();
  const side = new THREE.Vector3().crossVectors(toSat, UP);
  if (side.lengthSq() < 1e-6) side.copy(perpendicular(toSat));
  side.normalize();
  const wheel = onWheel(entity);
  // Up across the agent line: world up with its share along the line removed.
  const vert = UP.clone().addScaledVector(toSat, -toSat.y);
  if (vert.lengthSq() < 1e-6) vert.copy(perpendicular(side));
  vert.normalize();
  // The way off the agent line, turned about it from sideways (0) toward up (+90) or down (-90).
  // A wheel topic is seen from the wheel's far side from the agent where it can (below the wheel
  // when the agent is above it), but a rising beam from the near side beats a falling one.
  const low = sat.y >= 0 ? -1 : 1;
  const turns = [-60, -30, 0, 30, 60].map((a) => THREE.MathUtils.degToRad(a));
  const offsets = [1, -1].flatMap((s) => turns.map((a) => side.clone().multiplyScalar(s * Math.cos(a)).addScaledVector(vert, Math.sin(a))));
  const [lo, hi] = INTERIOR_BEAM_DEG.map((d) => THREE.MathUtils.degToRad(d));
  let best: { key: CameraKeyframe; score: number } | null = null;
  for (const off of offsets)
    for (const tilt of tilts)
      for (const d of dists) {
        const dir = toSat.clone().negate().multiplyScalar(Math.cos(tilt)).addScaledVector(off, Math.sin(tilt)).normalize();
        const base = entity.clone().addScaledVector(dir, d);
        // Off the wheel, the same eye just under the rim plane too (#206): looking up from there
        // puts the horizon, and the rim along it, low in the frame, with subject and agent above.
        const eyes = !wheel && base.y > RIM_EYE_Y ? [base, new THREE.Vector3(base.x, RIM_EYE_Y, base.z)] : [base];
        for (const eye of eyes) {
          if (!clearEye(eye)) continue;
          // A wheel topic is seen from above or below the wheel, never from level with it beyond the rim.
          if (wheel && Math.abs(eye.y) < 4) continue;
          const dist = eye.distanceTo(entity);
          const toE = entity.clone().sub(eye).normalize();
          const toS = sat.clone().sub(eye).normalize();
          const target = eye.clone().addScaledVector(toE.add(toS).normalize(), dist);
          const fit = interiorFrame(eye, target, sat, entity, o);
          if (!fit) continue;
          if (o.obstacles && blocked(eye, target, entity, o.obstacles, o)) continue;
          const { e, s } = fit;
          // Angle and separation as on screen: each delta scaled by its half-dimension of the free
          // rectangle (tanH, tanV are proportional to them), separation over its real diagonal.
          const dx = (s.x - e.x) * o.tanH;
          const dy = (s.y - e.y) * o.tanV;
          const sep = Math.hypot(dx, dy) / (2 * Math.hypot(o.tanH, o.tanV));
          const angle = Math.atan2(Math.abs(dy), Math.abs(dx));
          if (sep < INTERIOR_MIN_SEPARATION || angle < lo || angle > hi) continue;
          // Wide separation and a beam near 45 degrees on screen; above all the entity low and the
          // agent high, so the beam leads up and away. Nearness to the current eye only nudges.
          const near = o.eye ? -eye.distanceTo(o.eye) / (DOME_R * 20) : 0;
          const rising = e.y < s.y ? INTERIOR_RISING_BONUS : 0;
          const farSide = wheel && Math.sign(eye.y) === low ? INTERIOR_FAR_SIDE_BONUS : 0;
          const room = dist < INTERIOR_ROOM_DIST ? -INTERIOR_CLOSE_PENALTY * (INTERIOR_ROOM_DIST - dist) / INTERIOR_ROOM_DIST : 0;
          const backdrop = !wheel && rimBackdrop(eye, target, entity, o) ? WHEEL_BACKDROP_BONUS : 0;
          const score = sep - Math.abs(angle - Math.PI / 4) / Math.PI + rising + farSide + near + room + backdrop;
          if (!best || score > best.score) best = { key: key(eye, target), score };
        }
      }
  return best && { key: best.key, full: true };
}

// ---------- a place fetch: outside reveal, then the dive (#135) ----------

/** After the outside shot lands, the pause before the dive: the border flash (BORDER_FADE_S, 2 s) is half faded. */
export const DIVE_PAUSE_MS = 1000;
/** The dive from the outside shot to the interior one. */
export const DIVE_MS = 2000;

/**
 * How a live fetch of a place is shown (Codex on #135). 'reveal': the outside
 * shot, where the country border flashes, then the dive inside. 'straight':
 * live follow with the camera already inside skips the trip back out. 'cut':
 * reduced motion, one cut to the final shot.
 */
export function placePlan(o: { reduced: boolean; eyeInside: boolean; owner: CameraOwner }): 'reveal' | 'straight' | 'cut' {
  if (o.reduced) return 'cut';
  return o.eyeInside && o.owner === 'follow' ? 'straight' : 'reveal';
}

/**
 * Where a stand-in for the agent goes when the real one, over its operator's
 * headquarters, is below its destination's horizon (#82): at the satellite's
 * orbit, on the great circle toward it, half the horizon angle off the
 * destination, so frameAgent's over-the-shoulder shot applies. Null when the
 * real satellite already works.
 */
export function proxyAnchor(sat: THREE.Vector3, entity: THREE.Vector3): THREE.Vector3 | null {
  const r = sat.length();
  if (r <= DOME_R * 1.05) return null;
  const u = entity.clone().normalize();
  if (sat.clone().sub(u.clone().multiplyScalar(DOME_R)).normalize().dot(u) > 0.15) return null;
  const s = sat.clone().normalize();
  const toward = s.addScaledVector(u, -s.dot(u));
  const side = toward.lengthSq() < 1e-6 ? perpendicular(u) : toward.normalize();
  const a = 0.5 * Math.acos(DOME_R / r);
  return u.multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a)).multiplyScalar(r);
}

/** The destination from outside, 35 degrees away from the origin's side. */
function frameDestination(from: THREE.Vector3, to: THREE.Vector3): CameraKeyframe {
  const out = to.clone().normalize();
  const toward = from.clone().normalize().addScaledVector(out, -from.clone().normalize().dot(out));
  const away = toward.lengthSq() < 1e-6 ? perpendicular(out) : toward.normalize().negate();
  const a = THREE.MathUtils.degToRad(35);
  const dir = out.clone().multiplyScalar(Math.cos(a)).addScaledVector(away, Math.sin(a));
  return key(dir.multiplyScalar(DOME_R * 1.9), to.clone());
}

// ---------- framing an entity or article (moved out of GraphScene.select) ----------

/** The side vector across `out`; flipped when that puts the eye nearer the previous one. */
function sideFor(out: THREE.Vector3, eyeWith: (side: THREE.Vector3) => THREE.Vector3, prevEye?: THREE.Vector3): THREE.Vector3 {
  const side = perpendicular(out);
  if (!prevEye) return side;
  const flipped = side.clone().negate();
  return eyeWith(flipped).distanceTo(prevEye) < eyeWith(side).distanceTo(prevEye) ? flipped : side;
}

/**
 * An article dot, from outside: beside and above it, aimed between the dot and
 * its entities, so the dot sits off-centre and its rays fan across the frame.
 */
export function framePost(dot: THREE.Vector3, entities: THREE.Vector3[], prevEye?: THREE.Vector3): CameraKeyframe {
  const mid = entities.length ? entities.reduce((a, b) => a.add(b), new THREE.Vector3()).divideScalar(entities.length) : new THREE.Vector3();
  const target = dot.clone().lerp(mid, 0.45);
  const out = dot.clone().normalize();
  const eyeWith = (side: THREE.Vector3) => {
    const up = new THREE.Vector3().crossVectors(side, out).normalize();
    return out.clone().multiplyScalar(DOME_R * 1.75).addScaledVector(side, DOME_R * 0.95).addScaledVector(up, DOME_R * 0.5);
  };
  return key(eyeWith(sideFor(out, eyeWith, prevEye)), target);
}

/** A place hangs under its own spot on the true map: frame it from outside, where the map reads. */
export function framePlace(p: THREE.Vector3, reach: number, prevEye?: THREE.Vector3): CameraKeyframe {
  const out = p.clone().normalize();
  const eyeWith = (across: THREE.Vector3) => {
    const up = new THREE.Vector3().crossVectors(across, out).normalize();
    return out.clone().multiplyScalar(DOME_R * reach).addScaledVector(across, DOME_R * 0.22).addScaledVector(up, DOME_R * 0.18);
  };
  return key(eyeWith(sideFor(out, eyeWith, prevEye)), out.multiplyScalar(DOME_R * 0.96));
}

/**
 * Inside the dome, from the skin side: just inside the skin above `t`, looking
 * in at it, so `t` sits in the middle of the frame with the inner shells and
 * the wheel beyond. A run of these shots all look inward, so a camera moving
 * between them never passes its own target.
 *
 * The target is `t` itself (#106): the tour drift turns about the target, so
 * `t` holds still while the shells behind it turn. The eye's side step and
 * lift scale with its distance from `t`, so an entity the skin crowds the eye
 * against is seen at the same angle as one deeper in, not 34 degrees off.
 */
export function frameInward(t: THREE.Vector3, prevEye?: THREE.Vector3): CameraKeyframe {
  const out = t.lengthSq() > 1e-6 ? t.clone().normalize() : new THREE.Vector3(0, 0, -1);
  // 16 out from `t`, but no further out than DOME_R * 0.86; the floor of 4
  // wins over that cap, so an entity in the outer shells puts the eye past it.
  const d = Math.max(Math.min(16, DOME_R * 0.86 - t.length()), 4);
  const r = t.length() + d;
  const eyeWith = (side: THREE.Vector3) =>
    out.clone().multiplyScalar(r).addScaledVector(side, (5 / 16) * d).addScaledVector(UP, (3 / 16) * d);
  return key(eyeWith(sideFor(out, eyeWith, prevEye)), t.clone());
}

/** A topic sits on the wheel: look across it from above, from the far side. */
export function frameTopic(p: THREE.Vector3): CameraKeyframe {
  const d = new THREE.Vector3(p.x, 0, p.z);
  if (d.lengthSq() < 1e-4) d.set(0, 0, -1);
  d.normalize();
  return key(new THREE.Vector3(-d.x * 30, 36, -d.z * 30), p.clone().lerp(new THREE.Vector3(), 0.15));
}

/**
 * Inside the dome, stand behind the entity on the line from its articles and
 * look past it: the tag sits in the foreground, a little off-centre, with its
 * stories glowing behind it. The eye stays clear of the skin.
 */
export function frameInterior(t: THREE.Vector3, tiles: THREE.Vector3[], prevEye?: THREE.Vector3): CameraKeyframe {
  const toward = tiles.length ? tiles.reduce((a, c) => a.add(c), new THREE.Vector3()).divideScalar(tiles.length) : t.clone();
  if (toward.lengthSq() < 1) toward.copy(t); // articles all around the globe cancel out
  toward.setLength(DOME_R);
  const look = toward.clone().sub(t);
  if (look.lengthSq() < 1) look.copy(t).negate(); // entity sits on its own articles: look outward from the centre side
  look.normalize();
  const eyeWith = (side: THREE.Vector3) => {
    const eye = t.clone().addScaledVector(look, -22).addScaledVector(side, 5);
    return eye.length() > DOME_R * 0.82 ? eye.setLength(DOME_R * 0.82) : eye;
  };
  return key(eyeWith(sideFor(look, eyeWith, prevEye)), t.clone().lerp(toward, 0.35));
}
