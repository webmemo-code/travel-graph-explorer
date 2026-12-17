import { describe, expect, it } from 'vitest';
import { kf, pathAt, pathPolicy } from './camera';
import { headsFor, mayRefitLanded, rebaseFlight, samePose, selectionRefit, syncShot, type HeldShot } from './refit';

describe('refitting a live agent shot (#158, case 2)', () => {
  const start = kf([40, 10, 0], [0, 0, 0]);
  const old = kf([20, 5, 10], [0, 2, 0]);
  const next = kf([18, -4, 12], [1, 2, 0]);

  it('retargets late in a flight from the pose shown, without a jump, and keeps its time', () => {
    const f = { from: start, to: old, t0: 0, ms: 1000, path: pathPolicy(start, old, false) };
    const now = 800;
    const e = 0.9; // eased progress at 80 %
    const shown = pathAt(f.from, f.to, e, f.path);
    const pose = kf(shown.position.toArray(), shown.target.toArray());
    const r = rebaseFlight(f, pose, next, now, false);
    // The next frame starts where this one was: replacing only `to` would jump by most of the change.
    const first = pathAt(r.from, r.to, 0, r.path);
    expect(first.position.distanceTo(shown.position)).toBeLessThan(1e-9);
    const naive = pathAt(f.from, next, e, f.path);
    expect(naive.position.distanceTo(shown.position)).toBeGreaterThan(1);
    // It lands on the new shot when the old leg would have.
    expect(r.t0 + r.ms).toBe(1000);
    expect(samePose(kf(pathAt(r.from, r.to, 1, r.path).position.toArray(), pathAt(r.from, r.to, 1, r.path).target.toArray()), next)).toBe(true);
  });

  it('keeps a flight that has run out its time at least one frame long', () => {
    const f = { from: start, to: old, t0: 0, ms: 1, path: pathPolicy(start, old, false) };
    expect(rebaseFlight(f, old, next, 50, false).ms).toBe(1);
  });

  it('moves the flight, the held shot and the refit record together, so a dropped row still cancels', () => {
    const flight = { to: old };
    const held = { key: old };
    const shot = { key: old };
    syncShot(flight, held, shot, next);
    expect([flight.to, held.key, shot.key]).toEqual([next, next, next]);
    expect(headsFor(flight, held)).toBe(true); // checkInteriorShot(): the row gone cancels this flight
    // Moving only the flight would leave it unmatched: the row going away would no longer stop it.
    expect(headsFor({ to: next }, { key: old })).toBe(false);
  });

  it('moves a landed shot only while it still owns the camera', () => {
    const shot: HeldShot = { key: old, owner: 'select', seq: 4, at: 100 };
    expect(mayRefitLanded(shot, { seq: 4, touchedAt: 50, following: false })).toBe(true);
    expect(mayRefitLanded(shot, { seq: 5, touchedAt: 50, following: false })).toBe(false); // another flight since
    expect(mayRefitLanded(shot, { seq: 4, touchedAt: 150, following: false })).toBe(false); // touched since
  });

  it('leaves a follow shot where it is once Follow is off: no camera movement', () => {
    const shot: HeldShot = { key: old, owner: 'follow', seq: 7, at: 100 };
    expect(mayRefitLanded(shot, { seq: 7, touchedAt: 0, following: true })).toBe(true);
    expect(mayRefitLanded(shot, { seq: 7, touchedAt: 0, following: false })).toBe(false);
  });
});

describe('selection refit after a late anchor move (#161)', () => {
  const key = kf([0, 0, 40], [0, 0, 44]);
  const shot = { entity: 'organizations/25hours', key, owner: 'select' as const, seq: 7, at: 100 };
  const now = { selected: 'organizations/25hours', moved: true, touring: false, flightTo: null, seq: 7, touchedAt: 50 };

  it('moves a landed shot that still owns the camera, and turns a flight still heading there', () => {
    expect(selectionRefit(shot, now)).toBe('fly');
    expect(selectionRefit(shot, { ...now, flightTo: key })).toBe('retarget');
  });

  it('leaves the camera alone once the viewer or another shot has it', () => {
    expect(selectionRefit(shot, { ...now, touchedAt: 150 })).toBeNull(); // dragged since
    expect(selectionRefit(shot, { ...now, seq: 8 })).toBeNull(); // another flight landed since, e.g. a live row
    expect(selectionRefit(shot, { ...now, flightTo: kf([1, 1, 1], [0, 0, 0]) })).toBeNull(); // another flight under way
    expect(selectionRefit(shot, { ...now, touring: true })).toBeNull();
  });

  it('does nothing when the anchor did not move or the selection changed', () => {
    expect(selectionRefit(shot, { ...now, moved: false })).toBeNull();
    expect(selectionRefit(shot, { ...now, selected: 'organizations/aman' })).toBeNull();
    expect(selectionRefit(null, now)).toBeNull();
  });
});
