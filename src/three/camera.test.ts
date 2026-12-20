import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DOME_R } from '../data/globe';
import { readerArc } from './arc';
import { CAPTION_LIFT, SAT_HOVER, SAT_RADIUS, captionAnchor } from './live';
import { INTERIOR_BEAM_DEG, ballAbove, ballInFrame, blocked, OBSTACLE_MAX_SHARE, rimBackdrop, badgeRadius, placePlan, INTERIOR_MIN_SEPARATION, beamToSkin, frameAgent, frameAgentInterior, frameInward, framePair, outranks, pathAt, pathPolicy, proxyAnchor, visibleFrom, kf, type CameraKeyframe } from './camera';

const FOV = 55;
const ASPECTS = { desktop: 16 / 10, phone: 9 / 19.5 };

function tans(aspect: number) {
  const tanV = Math.tan(THREE.MathUtils.degToRad(FOV) / 2);
  return { tanV, tanH: tanV * aspect };
}

/** A reader in Zurich-ish and an article `deg` degrees away, as the live layer draws it. */
function arc(deg: number, axisTilt = 0.3) {
  const a = new THREE.Vector3(0.12, 0.72, -0.68).normalize();
  const axis = new THREE.Vector3().crossVectors(a, new THREE.Vector3(Math.sin(axisTilt), 0, Math.cos(axisTilt))).normalize();
  const from = a.clone().multiplyScalar(DOME_R * 1.015);
  const to = a.clone().applyAxisAngle(axis, THREE.MathUtils.degToRad(deg)).multiplyScalar(DOME_R);
  return readerArc(from, to).curve.getPoints(48);
}

function shoot(key: CameraKeyframe, aspect: number) {
  const cam = new THREE.PerspectiveCamera(FOV, aspect, 0.1, 2000);
  cam.position.set(key.position.x, key.position.y, key.position.z);
  cam.lookAt(key.target.x, key.target.y, key.target.z);
  cam.updateMatrixWorld();
  const eye = cam.position.clone();
  return (p: THREE.Vector3) => {
    const ndc = p.clone().project(cam);
    return { inFrame: Math.abs(ndc.x) <= 0.86 && Math.abs(ndc.y) <= 0.86 && ndc.z < 1, visible: visibleFrom(eye, p) };
  };
}

describe('framePair', () => {
  for (const [name, aspect] of Object.entries(ASPECTS)) {
    for (const deg of [0.5, 10, 60, 80]) {
      it(`frames the whole ${deg} degree arc on ${name}`, () => {
        const points = arc(deg);
        const { key, full } = framePair(points, tans(aspect));
        expect(full).toBe(true);
        const at = shoot(key, aspect);
        for (const p of points) expect(at(p)).toEqual({ inFrame: true, visible: true });
        expect(new THREE.Vector3(key.position.x, key.position.y, key.position.z).length()).toBeGreaterThanOrEqual(DOME_R * 1.3);
      });
    }
    // Long arcs dip below the skin (a 120 degree arc's middle sits at ~0.93 R): destination only.
    for (const deg of [120, 170]) {
      it(`falls back to the destination for a ${deg} degree arc on ${name}`, () => {
        const points = arc(deg);
        const { key, full } = framePair(points, tans(aspect));
        expect(full).toBe(false);
        expect(shoot(key, aspect)(points[points.length - 1])).toEqual({ inFrame: true, visible: true });
      });
    }
  }

  it('the 120 degree arc really dips below the skin', () => {
    expect(Math.min(...arc(120).map((p) => p.length()))).toBeLessThan(DOME_R * 0.95);
  });

  it('keeps the side of the current eye', () => {
    const points = arc(40);
    const a = framePair(points, tans(ASPECTS.desktop)).key.position;
    const b = framePair(points, { ...tans(ASPECTS.desktop), eye: new THREE.Vector3(-a.x, -a.y, -a.z) }).key.position;
    expect(new THREE.Vector3(a.x, a.y, a.z).distanceTo(new THREE.Vector3(b.x, b.y, b.z))).toBeGreaterThan(1);
  });

});

describe('pathAt', () => {
  const sample = (from: CameraKeyframe, to: CameraKeyframe) =>
    Array.from({ length: 65 }, (_, i) => pathAt(from, to, i / 64, pathPolicy(from, to, true)).position);

  it('orbits outside: never nearer the centre than the nearer end, never beyond the farther', () => {
    const from = kf([28, 30, -142], [0, 2, 0]);
    const to = kf([120, -20, 60], [10, 0, 5]);
    expect(pathPolicy(from, to, true)).toBe('orbit');
    const r = sample(from, to).map((p) => p.length());
    const r0 = r[0];
    const r1 = r[r.length - 1];
    for (const x of r) {
      expect(x).toBeGreaterThanOrEqual(Math.min(r0, r1) - 1e-6);
      expect(x).toBeLessThanOrEqual(Math.max(r0, r1) + 1e-6);
    }
  });

  it('lands exactly on both keyframes', () => {
    const from = kf([0, 0, -150], [0, 0, 0]);
    const to = kf([90, 40, 20], [5, 5, 5]);
    const [first, last] = [pathAt(from, to, 0, 'orbit'), pathAt(from, to, 1, 'orbit')];
    expect(first.position.distanceTo(new THREE.Vector3(0, 0, -150))).toBeLessThan(1e-6);
    expect(last.position.distanceTo(new THREE.Vector3(90, 40, 20))).toBeLessThan(1e-6);
    expect(last.target.distanceTo(new THREE.Vector3(5, 5, 5))).toBeLessThan(1e-6);
  });

  it('turns antipodal ends about a stable axis, round the globe rather than through it', () => {
    const from = kf([0, 0, -150], [0, 0, 0]);
    const to = kf([0, 0, 150], [0, 0, 0]);
    const a = sample(from, to);
    const b = sample(from, to);
    a.forEach((p, i) => {
      expect(p.distanceTo(b[i])).toBe(0);
      expect(p.length()).toBeCloseTo(150, 6);
    });
  });

  it('flies straight inside the dome and in the system view', () => {
    expect(pathPolicy(kf([5, 5, 5], [0, 0, 0]), kf([90, 40, 20], [0, 0, 0]), true)).toBe('linear');
    expect(pathPolicy(kf([0, 0, -150], [0, 0, 0]), kf([90, 40, 20], [0, 0, 0]), false)).toBe('linear');
  });
});

describe('camera owners', () => {
  // A quick Next: the next tour stop must replace the previous stop's flight,
  // whether that stop flew to a keyframe or framed a selection (#46 review).
  it('lets a tour flight replace a tour flight', () => {
    expect(outranks('tour', 'tour')).toBe(false);
  });
  it('keeps a user selection over the tour and live follow, and the user over all', () => {
    expect(outranks('select', 'tour')).toBe(true);
    expect(outranks('tour', 'follow')).toBe(true);
    expect(outranks('user', 'select')).toBe(true);
  });
});

describe('frameInward', () => {
  // The inside tour stops (#45) all look in toward the centre, so a straight
  // flight between two of them never passes through its own target.
  const entities = [new THREE.Vector3(-3, 2, -30), new THREE.Vector3(-1, 1, -42), new THREE.Vector3(4, -6, -20)];
  it('keeps the eye inside the dome and further out than its target', () => {
    for (const t of entities) {
      const { position: p, target: q } = frameInward(t);
      const eye = new THREE.Vector3(p.x, p.y, p.z);
      const target = new THREE.Vector3(q.x, q.y, q.z);
      expect(eye.length()).toBeLessThanOrEqual(DOME_R * 0.9);
      expect(eye.length()).toBeGreaterThan(target.length());
    }
  });
  it('a straight flight between two inward shots never meets its target', () => {
    const [a, b] = [frameInward(entities[0]), frameInward(entities[1], new THREE.Vector3(0, 0, -50))];
    for (let i = 0; i <= 32; i++) {
      const { position, target } = pathAt(a, b, i / 32, 'linear');
      expect(position.distanceTo(target)).toBeGreaterThan(5);
    }
  });
});

describe('agent fetching an entity, framed from outside', () => {
  // The live view stays outside: the beam from the satellite to where it
  // enters the skin, never an eye inside the globe.
  const cases = [
    { sat: new THREE.Vector3(0.1, 0.6, -1).normalize().multiplyScalar(DOME_R * 1.55), entity: new THREE.Vector3(-2, 4, -28) },
    { sat: new THREE.Vector3(-0.8, 0.3, 0.5).normalize().multiplyScalar(DOME_R * 1.3), entity: new THREE.Vector3(6, -3, -40) },
    { sat: new THREE.Vector3(0, 1, 0).multiplyScalar(DOME_R * 1.65), entity: new THREE.Vector3(1, 2, 3) },
    { sat: new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(150)).multiplyScalar(93), entity: new THREE.Vector3(0, 0, 52) },
  ];
  const beam = (sat: THREE.Vector3, entity: THREE.Vector3) => Array.from({ length: 17 }, (_, i) => sat.clone().lerp(entity, i / 16));

  it('puts the satellite in front of the destination when it is above the horizon (#82)', () => {
    // Satellite high over the destination: the over-the-shoulder shot applies.
    const entity = new THREE.Vector3(0.12, 0.72, -0.68).normalize().multiplyScalar(40);
    const sat = entity.clone().normalize().applyAxisAngle(new THREE.Vector3(1, 0, 0), 0.5).multiplyScalar(DOME_R * 1.5);
    const { key: k, full } = frameAgent(sat, entity, tans(ASPECTS.desktop));
    expect(full).toBe(true);
    const eye = new THREE.Vector3(k.position.x, k.position.y, k.position.z);
    expect(eye.distanceTo(sat)).toBeLessThan(eye.distanceTo(entity.clone().setLength(DOME_R)));
  });

  it('places a stand-in only when the real satellite is below the horizon, and it gets the full shot (#82)', () => {
    const swiss = new THREE.Vector3(0, 0, -40);
    // Over Menlo Park, as measured in the app: below Switzerland's horizon.
    const far = new THREE.Vector3(64, 57, -36);
    const proxy = proxyAnchor(far, swiss)!;
    expect(proxy).not.toBeNull();
    expect(proxy.length()).toBeCloseTo(far.length(), 6);
    for (const aspect of Object.values(ASPECTS)) expect(frameAgent(proxy, swiss, tans(aspect)).full).toBe(true);
    // On the headquarters' side of the destination.
    expect(proxy.clone().normalize().dot(far.clone().normalize())).toBeGreaterThan(swiss.clone().normalize().dot(far.clone().normalize()));
    // Already over the destination: no stand-in.
    expect(proxyAnchor(new THREE.Vector3(0, 10, -90), swiss)).toBeNull();
  });

  it('clips the beam where it enters the skin', () => {
    const pts = beamToSkin(beam(cases[0].sat, cases[0].entity));
    expect(pts[0].equals(cases[0].sat)).toBe(true);
    expect(pts[pts.length - 1].length()).toBeCloseTo(DOME_R, 6);
    pts.forEach((p) => expect(p.length()).toBeGreaterThanOrEqual(DOME_R - 1e-6));
  });

  for (const [name, aspect] of Object.entries(ASPECTS))
    cases.forEach(({ sat, entity }, i) => {
      it(`frames the agent over its shoulder, or at least the destination, case ${i + 1} on ${name} (#82)`, () => {
        const { key: k, full } = frameAgent(sat, entity, tans(aspect));
        const eye = new THREE.Vector3(k.position.x, k.position.y, k.position.z);
        expect(eye.length()).toBeGreaterThan(DOME_R);
        const at = shoot(k, aspect);
        const dest = entity.clone().setLength(DOME_R);
        expect(at(dest).inFrame).toBe(true);
        if (full) {
          expect(at(sat).inFrame).toBe(true);
          expect(at(dest).visible).toBe(true);
        }
      });
      it(`keeps the eye outside with the satellite and the entry point in frame, case ${i + 1} on ${name}`, () => {
        const pts = beamToSkin(beam(sat, entity));
        const { key: k, full } = framePair(pts, tans(aspect));
        expect(new THREE.Vector3(k.position.x, k.position.y, k.position.z).length()).toBeGreaterThan(DOME_R);
        const at = shoot(k, aspect);
        expect(at(pts[pts.length - 1]).inFrame).toBe(true);
        if (full) expect(at(sat).inFrame).toBe(true);
      });
    });
});

describe('agent fetching an entity, framed from inside (#135)', () => {
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const eyeOf = (k: CameraKeyframe) => v(k.position.x, k.position.y, k.position.z);
  // Viewports as the app sets them up: HUD insets in pixels, the projection
  // centred on the free rectangle (GraphScene.applyProjection), tans from
  // its size (GraphScene.frameTans).
  type Screen = { w: number; h: number; top: number; right: number; bottom: number; left: number };
  const SCREENS: Record<string, Screen> = {
    desktop: { w: 1600, h: 1000, top: 0, right: 0, bottom: 0, left: 0 },
    'desktop with HUD': { w: 1600, h: 1000, top: 70, right: 380, bottom: 80, left: 340 },
    phone: { w: 390, h: 844, top: 0, right: 0, bottom: 0, left: 0 },
    'phone with HUD': { w: 390, h: 844, top: 140, right: 0, bottom: 300, left: 0 },
  };
  const optsFor = (sc: Screen) => {
    const t = Math.tan(THREE.MathUtils.degToRad(FOV) / 2);
    return { tanV: (t * (sc.h - sc.top - sc.bottom)) / sc.h, tanH: (t * (sc.w - sc.left - sc.right)) / sc.h };
  };
  /** Pixel position of `p` in the shot `k` on screen `sc`. */
  const pixel = (k: CameraKeyframe, sc: Screen, p: THREE.Vector3) => {
    const cam = new THREE.PerspectiveCamera(FOV, sc.w / sc.h, 0.1, 2000);
    cam.setViewOffset(sc.w, sc.h, (sc.right - sc.left) / 2, (sc.bottom - sc.top) / 2, sc.w, sc.h);
    cam.position.copy(eyeOf(k));
    cam.lookAt(k.target.x, k.target.y, k.target.z);
    cam.updateMatrixWorld();
    const n = p.clone().project(cam);
    return { x: ((n.x + 1) / 2) * sc.w, y: ((1 - n.y) / 2) * sc.h, z: n.z };
  };
  // Satellites sit 1.3-1.65 dome radii out; entities on the wheel or in the shells.
  const wheelCases = [
    { name: 'topic, agent high on the far side', sat: v(-40, 70, 50), entity: v(0, 0, -24) },
    { name: 'topic, agent low on the near side', sat: v(10, 25, -85), entity: v(15, 0, -15) },
    { name: 'topic, agent below the wheel', sat: v(30, -60, 50), entity: v(-20, 0, 10) },
  ];
  const shellCases = [
    { name: 'organization, agent overhead', sat: v(0, 95, 10), entity: v(-2, 4, -28) },
    { name: 'organization, agent to the side', sat: v(-80, 30, 45), entity: v(6, -3, -40) },
    { name: 'place under the skin', sat: v(60, 70, -10), entity: v(22, 30, -30) },
  ];

  for (const [screenName, sc] of Object.entries(SCREENS))
    for (const c of [...wheelCases, ...shellCases])
      it(`${c.name} on ${screenName}: in the free rectangle, apart and on a diagonal, in pixels`, () => {
        const shot = frameAgentInterior(c.sat, c.entity, optsFor(sc));
        expect(shot).not.toBeNull();
        const k = shot!.key;
        const eye = eyeOf(k);
        expect(eye.length()).toBeLessThan(DOME_R * 0.85 + 1e-6);
        // The entity is the foreground subject: nearer the eye than the agent.
        expect(eye.distanceTo(c.entity)).toBeLessThan(eye.distanceTo(c.sat));
        const e = pixel(k, sc, c.entity);
        const s = pixel(k, sc, c.sat);
        const fw = sc.w - sc.left - sc.right;
        const fh = sc.h - sc.top - sc.bottom;
        const [cx, cy] = [sc.left + fw / 2, sc.top + fh / 2];
        for (const p of [e, s]) {
          expect(p.z).toBeLessThan(1);
          expect(Math.abs(p.x - cx)).toBeLessThanOrEqual((fw / 2) * 0.86);
          expect(Math.abs(p.y - cy)).toBeLessThanOrEqual((fh / 2) * 0.86);
        }
        expect(Math.hypot(s.x - e.x, s.y - e.y) / Math.hypot(fw, fh)).toBeGreaterThanOrEqual(INTERIOR_MIN_SEPARATION - 1e-6);
        const deg = THREE.MathUtils.radToDeg(Math.atan2(Math.abs(s.y - e.y), Math.abs(s.x - e.x)));
        expect(deg).toBeGreaterThanOrEqual(INTERIOR_BEAM_DEG[0] - 1e-6);
        expect(deg).toBeLessThanOrEqual(INTERIOR_BEAM_DEG[1] + 1e-6);      });

  it('lets the beam rise from the entity to the agent wherever a candidate allows it', () => {
    // A preference, not a rule: a low agent seen in a squat free rectangle may only fit falling.
    const all = [...wheelCases, ...shellCases];
    for (const [name, sc] of Object.entries(SCREENS)) {
      const rising = all.filter((c) => {
        const k = frameAgentInterior(c.sat, c.entity, optsFor(sc))!.key;
        return pixel(k, sc, c.entity).y > pixel(k, sc, c.sat).y; // pixel y grows downward
      }).length;
      expect(rising, name).toBeGreaterThanOrEqual(all.length - 1);
    }
  });

  it('sees a wheel topic from the far side of the wheel, unless only the near side gives a rising beam', () => {
    const o = tans(ASPECTS.desktop);
    const side = (c: (typeof wheelCases)[number]) => Math.sign(eyeOf(frameAgentInterior(c.sat, c.entity, o)!.key).y);
    // Agent high above: below the wheel, looking up past the topic.
    expect(side(wheelCases[0])).toBe(-1);
    // Agent low: from below, it would sit under the topic on screen, so above the wheel.
    expect(side(wheelCases[1])).toBe(1);
    for (const c of wheelCases) expect(Math.abs(eyeOf(frameAgentInterior(c.sat, c.entity, o)!.key).y)).toBeGreaterThanOrEqual(4);
  });

  it('demo Architecture fetch (?live=demo-shots): below the wheel, beam rising, on the desktop HUD', () => {
    // Positions and free rectangle read from the running app (scene.live.pathOf, frameTans).
    const sat = v(63.9, 57.1, -36.2);
    const entity = v(2.1, 0, 27.3);
    const sc = SCREENS['desktop with HUD'];
    const shot = frameAgentInterior(sat, entity, optsFor(sc));
    expect(shot).not.toBeNull();
    const eye = eyeOf(shot!.key);
    expect(eye.y).toBeLessThanOrEqual(-4);
    expect(pixel(shot!.key, sc, entity).y).toBeGreaterThan(pixel(shot!.key, sc, sat).y);
  });

  // Demo rows on a phone with its HUD (#135): positions and label boxes read from the running app at 390x844.
  const phoneDemo = [
    { name: 'Architecture', sat: v(63.9, 57.1, -36.2), entity: v(2.1, 0, 27.3), label: { w: 0.32, h: 0.14, at: v(2.1, 4.5, 27.3) } },
    { name: 'Wilderness Safaris', sat: v(53.0, 62.4, -23.7), entity: v(-10.9, -40.0, -14.8), label: { w: 0.21, h: 0.14, at: v(-10.9, -38.7, -14.8) } },
  ];
  for (const c of phoneDemo)
    it(`demo ${c.name} fetch on a phone with its HUD: an interior shot from the wider grid, label and agent in frame`, () => {
      const sc = SCREENS['phone with HUD'];
      const shot = frameAgentInterior(c.sat, c.entity, { ...optsFor(sc), label: c.label });
      expect(shot).not.toBeNull();
      const k = shot!.key;
      const eye = eyeOf(k);
      expect(eye.length()).toBeLessThan(DOME_R * 0.85 + 1e-6);
      expect(eye.distanceTo(c.entity)).toBeLessThan(eye.distanceTo(c.sat));
      const fw = sc.w - sc.left - sc.right;
      const fh = sc.h - sc.top - sc.bottom;
      const [cx, cy] = [sc.left + fw / 2, sc.top + fh / 2];
      for (const p of [pixel(k, sc, c.entity), pixel(k, sc, c.sat)]) {
        expect(p.z).toBeLessThan(1);
        expect(Math.abs(p.x - cx)).toBeLessThanOrEqual((fw / 2) * 0.86);
        expect(Math.abs(p.y - cy)).toBeLessThanOrEqual((fh / 2) * 0.86);
      }
      const a = pixel(k, sc, c.label.at);
      expect(Math.abs(a.x - cx) + c.label.w * (fw / 2)).toBeLessThanOrEqual((fw / 2) * 0.86);
      expect(a.y - c.label.h * (fh / 2)).toBeGreaterThanOrEqual(sc.top + (fh / 2) * 0.14);
    });

  it("demo New Zealand fetch on a phone with the detail sheet open: the agent's caption whole, the eye not too close", () => {
    // Read from the running app at 390x844 once the dive lands (Codex on #142): the sheet raises the bottom inset.
    const sc: Screen = { w: 390, h: 844, top: 142, right: 0, bottom: 396, left: 0 };
    const sat = v(60.81, 55.05, -23.03);
    const entity = v(-5.91, 6, 31.34);
    const label = { w: 0.319, h: 0.227, at: v(-5.85, 7.03, 30.92) };
    const agentLabel = { w: 0.302, h: 0.175, at: v(64.05, 57.98, -24.26) };
    const shot = frameAgentInterior(sat, entity, { ...optsFor(sc), label, agentLabel });
    expect(shot).not.toBeNull();
    const k = shot!.key;
    expect(eyeOf(k).distanceTo(entity)).toBeGreaterThanOrEqual(14 - 1e-6);
    const fw = sc.w - sc.left - sc.right;
    const fh = sc.h - sc.top - sc.bottom;
    const cx = sc.left + fw / 2;
    // The caption sits centred above its anchor, as the label layout draws it.
    const g = pixel(k, sc, agentLabel.at);
    expect(Math.abs(g.x - cx) + agentLabel.w * (fw / 2)).toBeLessThanOrEqual((fw / 2) * 0.86);
    expect(g.y - agentLabel.h * (fh / 2)).toBeGreaterThanOrEqual(sc.top + (fh / 2) * 0.14);
    expect(g.y).toBeLessThanOrEqual(sc.top + fh * 0.93);
  });

  it("drops a shot that would cut off the agent's caption", () => {
    // A caption as wide as the frame can never be whole: no interior shot, the outside one stays.
    const { sat, entity } = shellCases[0];
    const o = optsFor(SCREENS['phone with HUD']);
    expect(frameAgentInterior(sat, entity, o)).not.toBeNull();
    expect(frameAgentInterior(sat, entity, { ...o, agentLabel: { w: 0.9, h: 0.1 } })).toBeNull();
  });

  it('keeps roomy screens on the first grid: no shallow tilt where a steeper one fits', () => {
    // The wider grid's shallow tilts (< 30 degrees off the agent line) only stand in for a missing shot.
    const tilt = (sat: THREE.Vector3, entity: THREE.Vector3, k: CameraKeyframe) =>
      THREE.MathUtils.radToDeg(eyeOf(k).sub(entity).normalize().angleTo(entity.clone().sub(sat).normalize()));
    for (const name of ['desktop', 'desktop with HUD'])
      for (const c of [...wheelCases, ...shellCases, ...phoneDemo]) {
        const shot = frameAgentInterior(c.sat, c.entity, optsFor(SCREENS[name]));
        expect(shot, `${c.name} on ${name}`).not.toBeNull();
        expect(tilt(c.sat, c.entity, shot!.key), `${c.name} on ${name}`).toBeGreaterThan(29.9);
      }
  });

  it("keeps the entity's label inside the free rectangle", () => {
    const label = { w: 0.45, h: 0.2 };
    // Anchored at the subject here; GraphScene passes the real anchor (a wheel topic's tick top).
    for (const [name, sc] of Object.entries(SCREENS))
      for (const c of [...wheelCases, ...shellCases]) {
        const o = optsFor(sc);
        const shot = frameAgentInterior(c.sat, c.entity, { ...o, label });
        if (!shot) continue; // a wide label may leave no shot: the outside one stays
        const e = pixel(shot.key, sc, c.entity);
        const fw = sc.w - sc.left - sc.right;
        const fh = sc.h - sc.top - sc.bottom;
        const cx = sc.left + fw / 2;
        // Half the label's width beside the anchor, its height above it, within the 15% margin.
        expect(Math.abs(e.x - cx) + label.w * (fw / 2), `${c.name} on ${name}`).toBeLessThanOrEqual((fw / 2) * 0.86);
        expect(e.y - label.h * (fh / 2), `${c.name} on ${name}`).toBeGreaterThanOrEqual(sc.top + (fh / 2) * 0.14);
      }
  });

  it('frames the label at its own anchor, above a tall wheel tick', () => {
    const { sat, entity } = wheelCases[0];
    const at = entity.clone().add(v(0, 9, 0));
    const label = { w: 0.3, h: 0.14, at };
    for (const [name, sc] of Object.entries(SCREENS)) {
      const shot = frameAgentInterior(sat, entity, { ...optsFor(sc), label });
      if (!shot) continue;
      const fh = sc.h - sc.top - sc.bottom;
      expect(pixel(shot.key, sc, at).y - label.h * (fh / 2), name).toBeGreaterThanOrEqual(sc.top + (fh / 2) * 0.14);
    }
  });

  it('keeps entity and agent above a pop-up floor, or gives up', () => {
    const floor = -0.3; // a panel over the bottom 35% of the free rectangle
    for (const [name, sc] of Object.entries(SCREENS))
      for (const c of [...wheelCases, ...shellCases]) {
        const shot = frameAgentInterior(c.sat, c.entity, { ...optsFor(sc), floor });
        if (!shot) continue;
        const fh = sc.h - sc.top - sc.bottom;
        const floorPx = sc.top + ((1 - floor) / 2) * fh;
        expect(pixel(shot.key, sc, c.entity).y, `${c.name} on ${name}`).toBeLessThanOrEqual(floorPx + 1e-6);
        expect(pixel(shot.key, sc, c.sat).y, `${c.name} on ${name}`).toBeLessThanOrEqual(floorPx + 1e-6);
      }
  });

  it('keeps out of the hub', () => {
    for (const c of [...wheelCases, ...shellCases]) {
      const eye = eyeOf(frameAgentInterior(c.sat, c.entity, tans(ASPECTS.desktop))!.key);
      expect(Math.hypot(eye.x, eye.z) >= 9 || eye.y <= -2 || eye.y >= 8).toBe(true);
    }
  });

  it("takes the current eye's side when both sides work", () => {
    const { sat, entity } = shellCases[0];
    const o = tans(ASPECTS.desktop);
    const a = eyeOf(frameAgentInterior(sat, entity, o)!.key);
    // Mirror the first answer through the agent line: the other side.
    const axis = sat.clone().sub(entity).normalize();
    const q = a.clone().sub(entity);
    const mirrored = entity.clone().add(axis.clone().multiplyScalar(2 * q.dot(axis)).sub(q));
    const b = eyeOf(frameAgentInterior(sat, entity, { ...o, eye: mirrored })!.key);
    expect(b.distanceTo(mirrored)).toBeLessThan(b.distanceTo(a) + 1e-6);
    expect(eyeOf(frameAgentInterior(sat, entity, { ...o, eye: a })!.key).distanceTo(a)).toBeLessThan(1e-6);
  });

  it('gives up when no candidate fits the free rectangle, so the outside shot stays', () => {
    const { sat, entity } = shellCases[0];
    expect(frameAgentInterior(sat, entity, { tanH: 0.05, tanV: 0.05 })).toBeNull();
  });
});

describe('a place fetch: outside reveal, then the dive (#135)', () => {
  it('reveals outside first, for a click or a follow from outside', () => {
    expect(placePlan({ reduced: false, eyeInside: false, owner: 'follow' })).toBe('reveal');
    expect(placePlan({ reduced: false, eyeInside: false, owner: 'select' })).toBe('reveal');
    // A click from inside still goes out for the flash: the viewer asked for this fetch.
    expect(placePlan({ reduced: false, eyeInside: true, owner: 'select' })).toBe('reveal');
  });
  it('lets live follow skip the trip back out when the camera is already inside', () => {
    expect(placePlan({ reduced: false, eyeInside: true, owner: 'follow' })).toBe('straight');
  });
  it('cuts once under reduced motion', () => {
    for (const eyeInside of [false, true]) for (const owner of ['follow', 'select'] as const) expect(placePlan({ reduced: true, eyeInside, owner })).toBe('cut');
  });
});

describe("framePair with an agent's badge and caption (#158)", () => {
  const BADGE = { r: 2.4, hover: 0.012 };
  const M = 0.85; // the default margin, in NDC of a full-screen frame
  /** An agent's straight beam from its satellite at `orbit` R to an article `deg` degrees away, as the live layer draws it. */
  function beam(deg: number, orbit: number, az: number) {
    const a = new THREE.Vector3(0.12, 0.72, -0.68).normalize();
    const axis = new THREE.Vector3().crossVectors(a, new THREE.Vector3(Math.sin(az), 0, Math.cos(az))).normalize();
    const sat = a.clone().multiplyScalar(DOME_R * orbit);
    const dot = a.clone().applyAxisAngle(axis, THREE.MathUtils.degToRad(deg)).multiplyScalar(DOME_R);
    return Array.from({ length: 17 }, (_, i) => sat.clone().lerp(dot, i / 16));
  }
  /** Projects with a real camera, independent of camera.ts: the caption box, the badge ball (sampled), the curve. */
  function look(key: CameraKeyframe, aspect: number) {
    const cam = new THREE.PerspectiveCamera(FOV, aspect, 0.1, 5000);
    cam.position.set(key.position.x, key.position.y, key.position.z);
    cam.lookAt(key.target.x, key.target.y, key.target.z);
    cam.updateMatrixWorld();
    const ndc = (p: THREE.Vector3) => p.clone().project(cam);
    const inside = (p: THREE.Vector3) => { const n = ndc(p); return Math.abs(n.x) <= M + 1e-6 && Math.abs(n.y) <= M + 1e-6 && n.z < 1; };
    const ball = (c: THREE.Vector3, r: number) => {
      const dirs: THREE.Vector3[] = [];
      for (let i = 0; i < 400; i++) {
        const y = 1 - (2 * (i + 0.5)) / 400;
        const t = i * 2.39996;
        dirs.push(new THREE.Vector3(Math.cos(t) * Math.sqrt(1 - y * y), y, Math.sin(t) * Math.sqrt(1 - y * y)));
      }
      return dirs.every((d) => inside(c.clone().addScaledVector(d, r)));
    };
    const caption = (g: { w: number; h: number; at: THREE.Vector3 }) => {
      const n = ndc(g.at);
      return n.x - g.w >= -M - 1e-6 && n.x + g.w <= M + 1e-6 && n.y + g.h <= M + 1e-6 && n.y >= -M - 1e-6;
    };
    return { inside, ball, caption, eye: cam.position.clone() };
  }
  const phone = ASPECTS.phone;
  const eye = new THREE.Vector3(0, 0, DOME_R * 3);
  // Cases where the plain shot cuts the caption on a phone: the satellite near a side edge.
  const CUT: [number, number, number][] = [[15, 1.42, 0.3], [5, 1.55, 0.3], [15, 1.3, 1.2], [30, 1.55, 2.2]];

  for (const [deg, orbit, az] of CUT)
    it(`fits the caption and the whole badge on a phone (${deg} deg, orbit ${orbit}, az ${az})`, () => {
      const points = beam(deg, orbit, az);
      const g = { w: 0.45, h: 0.06, at: points[0].clone().multiplyScalar(1.06) };
      const plain = framePair(points, { ...tans(phone), eye });
      expect(look(plain.key, phone).caption(g)).toBe(false); // the gap #158 is about
      const { key, full } = framePair(points, { ...tans(phone), eye, agentLabel: g, badge: BADGE });
      expect(full).toBe(true);
      const at = look(key, phone);
      expect(at.caption(g)).toBe(true);
      expect(at.ball(points[0], 2.4 + 0.012 * points[0].length())).toBe(true);
      for (const p of points) expect([at.inside(p), visibleFrom(at.eye, p)]).toEqual([true, true]);
    });

  it('fits the caption at both ends of the hover, whatever the phase the shot starts at (Codex on #160)', () => {
    const points = beam(15, 1.42, 0.3); // the caption lands near the left edge here
    const anchor = points[0];
    // Where the renderer draws the caption at hover phase sin = s: the hovering mesh, lifted.
    const drawn = (s: number) => anchor.clone().multiplyScalar(1 + SAT_HOVER * s).multiplyScalar(CAPTION_LIFT);
    expect(drawn(0).distanceTo(captionAnchor(anchor))).toBeLessThan(1e-9);
    const shot = (g: { w: number; h: number; at: THREE.Vector3 }) => framePair(points, { ...tans(phone), eye, agentLabel: g, badge: { r: SAT_RADIUS, hover: SAT_HOVER } });
    // The scene passes the fixed caption anchor, so a shot started at either extreme of the hover is the same one ...
    const g = { w: 0.45, h: 0.06, at: captionAnchor(anchor) };
    const { key } = shot(g);
    // ... and it keeps the caption whole wherever the hover takes it.
    const at = look(key, phone);
    for (const s of [-1, -0.5, 0, 0.5, 1]) expect(at.caption({ ...g, at: drawn(s) })).toBe(true);
  });

  it('keeps the plain shot where the caption and badge already fit (desktop)', () => {
    const desk = ASPECTS.desktop;
    const points = beam(10, 1.3, 0.3);
    const g = { w: 0.15, h: 0.04, at: points[0].clone().multiplyScalar(1.06) };
    const plain = framePair(points, { ...tans(desk), eye });
    expect(look(plain.key, desk).caption(g)).toBe(true);
    expect(framePair(points, { ...tans(desk), eye, agentLabel: g, badge: BADGE })).toEqual(plain);
  });

  it('keeps the destination-only fallback for a beam hidden behind the globe', () => {
    const points = beam(50, 1.3, 1.2);
    const plain = framePair(points, { ...tans(phone), eye });
    expect(plain.full).toBe(false);
    const g = { w: 0.45, h: 0.06, at: points[0].clone().multiplyScalar(1.06) };
    expect(framePair(points, { ...tans(phone), eye, agentLabel: g, badge: BADGE })).toEqual(plain);
  });

  it('keeps the plain shot, target and beam, when no candidate fits the caption', () => {
    const points = beam(15, 1.42, 0.3);
    const g = { w: 0.95, h: 0.06, at: points[0].clone().multiplyScalar(1.06) }; // wider than the frame
    expect(framePair(points, { ...tans(phone), eye, agentLabel: g, badge: BADGE })).toEqual(framePair(points, { ...tans(phone), eye }));
  });

  it('frames a stand-in whole, badge and icon, over the agent\'s shoulder (#158)', () => {
    // An entity inside the dome and an agent whose satellite is below its horizon: the stand-in hovers above it.
    const entity = new THREE.Vector3(0.3, 0.5, 0.81).normalize().multiplyScalar(DOME_R * 0.7);
    const sat = entity.clone().normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), 2.2).multiplyScalar(DOME_R * 1.42);
    const proxy = proxyAnchor(sat, entity)!;
    expect(proxy).not.toBeNull();
    const r = badgeRadius(proxy, BADGE);
    for (const aspect of [phone, ASPECTS.desktop]) {
      const { key, full } = frameAgent(proxy, entity, { ...tans(aspect), eye, badge: BADGE });
      expect(full).toBe(true);
      expect(look(key, aspect).ball(proxy, r)).toBe(true);
    }
  });

  it('ballInFrame counts depth: anchor and same-depth offsets fit, the ball does not (Codex on #158)', () => {
    const { tanV, tanH } = tans(ASPECTS.desktop);
    const o = { tanV, tanH };
    const camEye = new THREE.Vector3(0, 0, 50);
    const target = new THREE.Vector3(0, 0, 0);
    const r = 3;
    const z = 30; // depth in front of the eye
    const tv = tanV * M;
    const c = new THREE.Vector3(0, tv * z - r * 1.05, 50 - z); // near the top edge
    const right = new THREE.Vector3(1, 0, 0);
    const up = new THREE.Vector3(0, 1, 0);
    const at = look({ position: { x: 0, y: 0, z: 50 }, target: { x: 0, y: 0, z: 0 } } as CameraKeyframe, ASPECTS.desktop);
    // The anchor and four offsets at its depth all fit ...
    for (const p of [c, c.clone().addScaledVector(right, r), c.clone().addScaledVector(right, -r), c.clone().addScaledVector(up, r), c.clone().addScaledVector(up, -r)])
      expect(at.inside(p)).toBe(true);
    // ... but the ball's nearer side bulges past the top edge, and ballInFrame says so.
    expect(at.ball(c, r)).toBe(false);
    expect(ballInFrame(camEye, target, c, r, o)).toBe(false);
    expect(ballInFrame(camEye, target, c.clone().setY(tv * z - r * 1.2), r, o)).toBe(true);
    expect(at.ball(c.clone().setY(tv * z - r * 1.2), r)).toBe(true);
  });
});

describe('interior shot independent of the hover phase (#158, case 2)', () => {
  // GPTBot fetching Aman on a phone (390 x 844, readers bar 142 px, bottom HUD 294 px when fitted), as logged in the captures.
  const t = Math.tan(THREE.MathUtils.degToRad(55) / 2);
  const tans = { tanV: (t * (844 - 142 - 294)) / 844, tanH: (t * 390) / 844 };
  const sat = new THREE.Vector3(63.73, 65.8, -16.05);
  const entity = new THREE.Vector3(2.04, 6.52, -43.47);
  const label = { w: 0.169, h: 0.1706, at: new THREE.Vector3(2, 7.6, -43.26) };
  const caption = { w: 0.2862, h: 0.1314 };
  const eye = new THREE.Vector3(57.78, 59.72, -292.7);
  const badge = { r: SAT_RADIUS, hover: SAT_HOVER };
  const pose = (k: CameraKeyframe) => [k.position.x, k.position.y, k.position.z, k.target.x, k.target.y, k.target.z].map((v) => +v.toFixed(3));

  it('the caption at its live, hovering position gives a shot that depends on the moment; the fixed anchor does not', () => {
    // Before: the caption measured where the hover had carried it, top or bottom of the bob.
    const at = (k: number) => captionAnchor(sat).multiplyScalar(k);
    const top = frameAgentInterior(sat, entity, { ...tans, eye, label, agentLabel: { ...caption, at: at(1 + SAT_HOVER) } });
    const bottom = frameAgentInterior(sat, entity, { ...tans, eye, label, agentLabel: { ...caption, at: at(1 - SAT_HOVER) } });
    expect(top && bottom && pose(top.key)).not.toEqual(bottom && pose(bottom.key));
    // After: the fixed anchor, the caption checked at both ends of the hover and the whole badge.
    const fixed = frameAgentInterior(sat, entity, { ...tans, eye, label, agentLabel: { ...caption, at: captionAnchor(sat) }, badge })!;
    expect(fixed).not.toBeNull();
    const e = new THREE.Vector3(fixed.key.position.x, fixed.key.position.y, fixed.key.position.z);
    const tg = new THREE.Vector3(fixed.key.target.x, fixed.key.target.y, fixed.key.target.z);
    expect(ballInFrame(e, tg, sat, badgeRadius(sat, badge), tans)).toBe(true);
  });

  it('under a pop-up that clips the first shot, finds another with label, caption and badge above its edge (Codex on #166)', () => {
    // At arrival: the sheet open (bottom inset 396 px), so the free area is 142..448 px.
    const arr = { tanV: (t * (844 - 142 - 396)) / 844, tanH: (t * 390) / 844 };
    const o = { ...arr, eye, label, agentLabel: { ...caption, at: captionAnchor(sat) }, badge };
    const free = frameAgentInterior(sat, entity, o)!;
    // A pop-up edge at -0.4 of the free height (about 364 px): inside the free area, and it clips the first shot.
    const floor = -0.4;
    const lens = frameAgentInterior(sat, entity, { ...o, floor });
    expect(lens).not.toBeNull();
    expect(pose(lens!.key)).not.toEqual(pose(free.key));
    // Checked here on its own: heights on screen, as shares of the free half-height, from each shot's eye.
    const aboveEdge = (k: CameraKeyframe) => {
      const e = new THREE.Vector3(k.position.x, k.position.y, k.position.z);
      const tg = new THREE.Vector3(k.target.x, k.target.y, k.target.z);
      const fwd = tg.clone().sub(e).normalize();
      const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
      const up = new THREE.Vector3().crossVectors(right, fwd);
      const yOf = (p: THREE.Vector3) => { const q = p.clone().sub(e); return q.dot(up) / (q.dot(fwd) * arr.tanV); };
      return {
        entity: yOf(entity) >= floor,
        label: yOf(label.at) >= floor,
        caption: [1 - SAT_HOVER, 1 + SAT_HOVER].every((m) => yOf(captionAnchor(sat).multiplyScalar(m)) >= floor),
        badge: ballAbove(e, tg, sat, badgeRadius(sat, badge), floor, arr),
      };
    };
    expect(aboveEdge(lens!.key)).toEqual({ entity: true, label: true, caption: true, badge: true });
    // The first shot does not clear that edge: Aman itself sits below it.
    expect(aboveEdge(free.key).entity).toBe(false);
  });

  it('fits nothing under a tall pop-up: the caller keeps its fallback', () => {
    expect(frameAgentInterior(sat, entity, { ...tans, eye, label, agentLabel: { ...caption, at: captionAnchor(sat) }, badge, floor: 0.8 })).toBeNull();
  });
});

describe('interior shots see past other faces (#202)', () => {
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const eyeOf = (k: CameraKeyframe) => v(k.position.x, k.position.y, k.position.z);
  const o = { tanH: 0.5, tanV: 0.4 };
  const eye = v(0, 0, 0);
  const target = v(0, 0, -10);
  const entity = v(0, 0, -20);

  it('flags a face on the sight line, not one beside it or past the subject', () => {
    expect(blocked(eye, target, entity, [{ c: v(0.5, 0, -12), r: 1 }], o)).toBe(true);
    expect(blocked(eye, target, entity, [{ c: v(3, 0, -12), r: 1 }], o)).toBe(false);
    expect(blocked(eye, target, entity, [{ c: v(0, 0, -19.5), r: 1 }], o)).toBe(false);
    expect(blocked(eye, target, entity, [{ c: v(0, 0, 5), r: 1 }], o)).toBe(false);
  });

  it('flags a face just in front of the eye that fills the frame, beside the sight line too', () => {
    // Scotland once sat behind a logo 0.6 units from the eye.
    const z = 3;
    const r = (OBSTACLE_MAX_SHARE + 0.1) * z * o.tanV;
    expect(blocked(eye, target, entity, [{ c: v(r + 0.5, 0, -z), r }], o)).toBe(true);
    expect(blocked(eye, target, entity, [{ c: v(r + 0.5, 0, -30), r }], o)).toBe(false);
  });

  it('measures a near face against each edge in its own axis (Codex on #205)', () => {
    const face = (x: number) => [{ c: v(x, 0, -3), r: 0.72 }];
    // Narrow opening: the face overlaps the right edge by 0.27 world units.
    expect(blocked(eye, target, entity, face(1.05), { tanH: 0.2, tanV: 0.4 })).toBe(true);
    // Wide screen: the face clears the right edge by 0.18 world units.
    expect(blocked(eye, target, entity, face(3.3), { tanH: 0.8, tanV: 0.4 })).toBe(false);
  });

  it('moves the shot off a face that blocks it, or gives none when every eye is blocked', () => {
    const sat = v(60, 70, -10);
    const ent = v(22, 30, -30);
    const plain = frameAgentInterior(sat, ent, o)!;
    const e0 = eyeOf(plain.key);
    const wall = [{ c: e0.clone().lerp(ent, 0.5), r: 1.5 }];
    const moved = frameAgentInterior(sat, ent, { ...o, obstacles: wall });
    expect(moved).not.toBeNull();
    const e1 = eyeOf(moved!.key);
    expect(e1.distanceTo(e0)).toBeGreaterThan(1);
    expect(blocked(e1, v(moved!.key.target.x, moved!.key.target.y, moved!.key.target.z), ent, wall, o)).toBe(false);
    // A shell of faces all round the entity hides it from every eye.
    const shell = Array.from({ length: 200 }, (_, i) => {
      const y = 1 - (2 * (i + 0.5)) / 200;
      const a = i * 2.399;
      const rr = Math.sqrt(1 - y * y);
      return { c: ent.clone().add(v(rr * Math.cos(a), y, rr * Math.sin(a)).multiplyScalar(4)), r: 1 };
    });
    expect(frameAgentInterior(sat, ent, { ...o, obstacles: shell })).toBeNull();
  });
});

describe('the wheel rim as a backdrop to an interior shot (#206)', () => {
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const eyeOf = (k: CameraKeyframe) => v(k.position.x, k.position.y, k.position.z);
  const tgtOf = (k: CameraKeyframe) => v(k.target.x, k.target.y, k.target.z);
  // Desktop 1600 x 1000 with the HUD's side panels.
  const t = Math.tan(THREE.MathUtils.degToRad(FOV) / 2);
  const o = { tanV: (t * (1000 - 70 - 80)) / 1000, tanH: (t * (1600 - 340 - 380)) / 1000 };
  // An organization in the outer shell, its agent low on the far side.
  const sat = v(-70, 40, 60);
  const ent = v(10, 6, -38);

  it('sees the rim below the subject, not when the frame looks up past it or the rim crosses it', () => {
    const k = frameAgentInterior(sat, ent, o)!.key;
    expect(rimBackdrop(eyeOf(k), tgtOf(k), ent, o)).toBe(true);
    // Level with the subject, looking steeply up: the rim falls below the frame.
    expect(rimBackdrop(v(10, 6, -48), v(10, 30, -38), ent, o)).toBe(false);
    // The rim runs between the eye and a subject inside the wheel, across it.
    expect(rimBackdrop(v(0, 2, -45), v(0, 0, -20), v(0, 0, -25), o)).toBe(false);
  });

  it("counts Walter's reference pose on Scotland: just under the rim plane, looking up", () => {
    const h = Math.tan(THREE.MathUtils.degToRad(FOV) / 2);
    const scr = { tanV: (h * (937 - 110)) / 937, tanH: (h * 1082) / 937 };
    expect(rimBackdrop(v(-11.9, -1.4, -38.6), v(6.3, 6.9, -37.4), v(5, 7.5, -39), scr)).toBe(true);
  });

  it('prefers a shot that shows the rim below the subject, keeping the agent in frame', () => {
    const k = frameAgentInterior(sat, ent, o)!.key;
    expect(rimBackdrop(eyeOf(k), tgtOf(k), ent, o)).toBe(true);
    expect(ballInFrame(eyeOf(k), tgtOf(k), sat, 0.1, o)).toBe(true);
  });

  it('tries the eye just under the rim plane, and picks it where it shows the rim', () => {
    const high = v(80, 90, 0);
    const subject = v(-19.5, 3, 33.77);
    const k = frameAgentInterior(high, subject, o)!.key;
    expect(eyeOf(k).y).toBeCloseTo(-1.5, 6);
    expect(rimBackdrop(eyeOf(k), tgtOf(k), subject, o)).toBe(true);
    expect(ballInFrame(eyeOf(k), tgtOf(k), high, 0.1, o)).toBe(true);
  });

  it('counts only the rim above an open pop-up (Codex on #207)', () => {
    // The rim shot's whole arc lies under the pop-up's edge: the shot stays, without the bonus.
    const under = { ...o, floor: -0.35 };
    const k = frameAgentInterior(sat, ent, under)!.key;
    expect(rimBackdrop(eyeOf(k), tgtOf(k), ent, o)).toBe(true);
    expect(rimBackdrop(eyeOf(k), tgtOf(k), ent, under)).toBe(false);
    // A lower pop-up leaves room: the winner's rim shows above its edge.
    const low = { ...o, floor: -0.55 };
    const sat2 = v(-20, 15, 60);
    const k2 = frameAgentInterior(sat2, ent, low)!.key;
    expect(rimBackdrop(eyeOf(k2), tgtOf(k2), ent, low)).toBe(true);
  });

  it('gives the rim shot up for a clear one when a face blocks it', () => {
    const k = frameAgentInterior(sat, ent, o)!.key;
    const wall = [{ c: eyeOf(k).lerp(ent, 0.5), r: 1.5 }];
    const moved = frameAgentInterior(sat, ent, { ...o, obstacles: wall })!.key;
    expect(eyeOf(moved).distanceTo(eyeOf(k))).toBeGreaterThan(1);
    expect(blocked(eyeOf(moved), tgtOf(moved), ent, wall, o)).toBe(false);
  });
});
