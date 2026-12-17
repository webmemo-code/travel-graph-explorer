// Refitting a live agent shot when the HUD's free area changes under it (#158, case 2): pure
// state rules, so the camera's continuity and the shot's bookkeeping are tested without WebGL.
import * as THREE from 'three';
import { pathPolicy, type CameraKeyframe, type CameraOwner, type PathPolicy } from './camera';

/** The part of a flight a refit touches: where it started, where it heads, and its clock. */
export interface FlightLeg {
  from: CameraKeyframe;
  to: CameraKeyframe;
  t0: number;
  ms: number;
  path: PathPolicy;
}

/** A shot a refit may move: its target, who flew there, the flight's sequence number, and when it began. */
export interface HeldShot {
  key: CameraKeyframe;
  owner: CameraOwner;
  seq: number;
  at: number;
}

/**
 * The same flight, heading for `next` from the pose the camera shows now (Codex on #158): the
 * next frame starts where this one is, so a late target change never jumps. It keeps the time
 * the old leg had left (and its owner and promise, which the caller does not touch).
 */
export function rebaseFlight(f: FlightLeg, pose: CameraKeyframe, next: CameraKeyframe, now: number, globe: boolean): FlightLeg {
  const left = Math.max(f.ms - (now - f.t0), 1);
  return { from: pose, to: next, t0: now, ms: left, path: pathPolicy(pose, next, globe) };
}

/**
 * Move every record of a shot to `next` together (Codex on #158): the flight's target, the
 * refit record and the held interior shot. checkInteriorShot() compares the flight's target
 * with the held shot's by identity, so a dropped row must still cancel the flight after a refit.
 */
export function syncShot(flight: { to: CameraKeyframe } | null, held: { key?: CameraKeyframe } | null, shot: { key: CameraKeyframe }, next: CameraKeyframe) {
  if (flight) flight.to = next;
  if (held) held.key = next;
  shot.key = next;
}

/** Whether the flight in progress still heads for the held shot: the one a dropped row cancels. */
export const headsFor = (flight: { to: CameraKeyframe } | null, held: { key?: CameraKeyframe } | null) =>
  !!held?.key && flight?.to === held.key;

/**
 * Whether a landed shot may still be moved for a late HUD change: no flight since (sequence),
 * no touch since it began, and a follow shot only while Follow is on (Codex on #158). Once the
 * viewer or another shot owns the camera, the old shot stays where it was left.
 */
export function mayRefitLanded(shot: HeldShot, now: { seq: number; touchedAt: number; following: boolean }): boolean {
  return now.seq === shot.seq && now.touchedAt <= shot.at && (shot.owner !== 'follow' || now.following);
}

/** Whether two keyframes are the same pose, within a hair: an unchanged refit moves nothing. */
export function samePose(a: CameraKeyframe, b: CameraKeyframe, eps = 1e-3): boolean {
  const d = (p: { x: number; y: number; z: number }, q: { x: number; y: number; z: number }) =>
    new THREE.Vector3(p.x - q.x, p.y - q.y, p.z - q.z).length();
  return d(a.position, b.position) < eps && d(a.target, b.target) < eps;
}

/** A selection's own shot: a HeldShot that also names the entity it frames. */
export interface SelectionShot extends HeldShot {
  entity: string;
}

/**
 * What to do when the selected entity's anchor moves under its shot, e.g. a company once
 * hq.json arrives (Codex on #179): turn the flight still heading there, move a landed shot
 * that still owns the camera, or leave it. A touch, another flight (a live row, the tour) or a
 * new selection since means the viewer or another shot owns the camera now.
 */
export function selectionRefit(
  shot: SelectionShot | null,
  now: { selected: string | null; moved: boolean; touring: boolean; flightTo: CameraKeyframe | null; seq: number; touchedAt: number },
): 'retarget' | 'fly' | null {
  if (!shot || shot.entity !== now.selected || !now.moved || now.touring) return null;
  if (now.flightTo) return now.flightTo === shot.key && now.touchedAt <= shot.at ? 'retarget' : null;
  return mayRefitLanded(shot, { seq: now.seq, touchedAt: now.touchedAt, following: true }) ? 'fly' : null;
}
