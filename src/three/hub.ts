// The projection hub (#88): seven raised sectors at the centre of the topic
// wheel, one per output AI agents and readers retrieve (HTML, JSON-LD,
// Entity page, EntityMap, llms.txt, OKF; #122) and one for unmapped routes (Other; #192). Each rises and glows with what was served in the
// live window, on a log scale so a single OKF fetch still shows beside many
// HTML reads; a sector whose count rose since the last poll flushes amber (a
// net rise of a rolling count, not one fetch event). The two authors sit in the
// hole, so the tallest sectors are kept behind them: the hub turns with the
// camera. Warm grey in the readers' light, jade in the agents'.
import * as THREE from 'three';
import { SERVED_KEYS, type Served } from '../hud/derive';

export const HUB_R0 = 2.0;
export const HUB_R1 = 6.6; // wide enough to read from outside the globe (#124); stays inside WHEEL_R0
const H_MIN = 0.35;
const H_MAX = 5.0;
/** Seconds a fresh serve stays amber before cooling back. */
const HOT_S = 2.5;

const WARM = new THREE.Color('#B3A89A');
const JADE = new THREE.Color('#12D6A8');
const AMBER = new THREE.Color('#FFC04A');

/** Height of a sector serving `n` of a window whose largest output served `max`. */
export function hubHeight(n: number, max: number): number {
  if (max <= 0) return H_MIN;
  return H_MIN + (H_MAX - H_MIN) * (Math.log10(1 + Math.max(0, n)) / Math.log10(1 + max));
}

/**
 * Slot per output: slot 0 is straight behind the portraits, then alternately
 * one step right and left of it, so the largest stand at the back and the
 * smallest in front. Ties keep SERVED_KEYS order.
 */
export function hubSlots(served: Served): Record<(typeof SERVED_KEYS)[number], number> {
  const order = [...SERVED_KEYS].sort((a, b) => served[b] - served[a] || SERVED_KEYS.indexOf(a) - SERVED_KEYS.indexOf(b));
  const n = SERVED_KEYS.length;
  // 0, 1, n-1, 2, n-2, …: back, back-right, back-left, and so on towards the front.
  const slot = (i: number) => (i === 0 ? 0 : i % 2 ? (i + 1) / 2 : n - i / 2);
  return Object.fromEntries(order.map((k, i) => [k, slot(i)])) as Record<(typeof SERVED_KEYS)[number], number>;
}

/** Close up the walls would hang like curtains around the portraits: fade them out below FADE_FAR, gone at FADE_NEAR. */
export const FADE_NEAR = 5;
export const FADE_FAR = 13;
export const hubFade = (distance: number) => THREE.MathUtils.smoothstep(distance, FADE_NEAR, FADE_FAR);
/** Below this wall fade the sector labels hide too. */
const LABEL_FADE = 0.2;

const GAP = 0.08;
const SPAN = (2 * Math.PI) / SERVED_KEYS.length;

/** One sector: an inner and an outer wall of unit height, open, between two angles around slot `slot` (0 = local -z). */
function sectorWalls(slot: number): THREE.BufferGeometry {
  // CylinderGeometry's theta runs from +z towards +x; local -z is theta = pi.
  const start = Math.PI + slot * SPAN - SPAN / 2 + GAP / 2;
  const walls = [HUB_R0, HUB_R1].map((r) => {
    const g = new THREE.CylinderGeometry(r, r, 1, 24, 1, true, start, SPAN - GAP);
    g.translate(0, 0.5, 0);
    return g;
  });
  const merged = new THREE.BufferGeometry();
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (const g of walls) {
    const base = pos.length / 3;
    pos.push(...g.attributes.position.array);
    nor.push(...g.attributes.normal.array);
    uv.push(...g.attributes.uv.array);
    idx.push(...Array.from(g.index!.array, (i) => i + base));
    g.dispose();
  }
  merged.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  merged.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  merged.setIndex(idx);
  return merged;
}

const VERT = /* glsl */ `
varying vec2 vUv; varying vec3 vP; varying float vEdge;
void main() {
  vUv = uv; vP = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vEdge = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor; uniform float uShare; uniform float uHot; uniform float uTime; uniform float uFade;
varying vec2 vUv; varying vec3 vP; varying float vEdge;
float hs(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hs(i), hs(i + vec3(1, 0, 0)), f.x), mix(hs(i + vec3(0, 1, 0)), hs(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hs(i + vec3(0, 0, 1)), hs(i + vec3(1, 0, 1)), f.x), mix(hs(i + vec3(0, 1, 1)), hs(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
void main() {
  float rib = 0.8 + 0.2 * cos(atan(vP.z, vP.x) * 90.0);
  float n = 0.6 + 0.8 * vn(vec3(vP.xz * 3.0, vP.y * 4.0 - uTime * 0.6));
  float fade = 1.0 - smoothstep(0.0, 1.0, vUv.y);
  float edge = 0.4 + 0.6 * pow(vEdge, 1.3);
  vec3 col = mix(uColor, vec3(${AMBER.r.toFixed(3)}, ${AMBER.g.toFixed(3)}, ${AMBER.b.toFixed(3)}), 0.85 * uHot);
  col *= 1.0 + 1.0 * uShare + 1.5 * uHot; // the busiest outputs and a fresh serve bloom
  gl_FragColor = vec4(col, uFade * min(1.0, (0.18 + 0.55 * uShare + 0.5 * uHot) * n * rib * fade * edge));
}`;

export interface Hub {
  group: THREE.Group;
  /**
   * New served counts of the live window, for `scope` (the blog filter). A rise
   * within the same scope flushes that sector amber; a new scope only sets a
   * fresh baseline. Null (Live off) hides the hub and clears every flush.
   */
  setServed(served: Served | null, now: number, scope?: string): void;
  /** Per frame: turn to keep the tallest behind the portraits, ease the light, cool the flushes. */
  tick(camera: THREE.Camera, mix: number, now: number, reduced: boolean): void;
  /** True while the walls have faded out near the authors; their labels hide with them. */
  faded(): boolean;
  /** Where a sector's label goes, in world space (null while the hub is empty). */
  labelAt(key: (typeof SERVED_KEYS)[number]): THREE.Vector3 | null;
}

export function buildHub(): Hub {
  const group = new THREE.Group();
  group.visible = false;
  const time = { value: 0 };
  /** Shared fade: the sectors step aside when the camera comes right up to the authors. */
  const fade = { value: 1 };
  const sectors = SERVED_KEYS.map((key) => {
    const uniforms = { uColor: { value: WARM.clone() }, uShare: { value: 0 }, uHot: { value: 0 }, uTime: time, uFade: fade };
    const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(sectorWalls(0), mat);
    mesh.renderOrder = 1;
    group.add(mesh);
    return { key, mesh, uniforms, slot: 0, hotAt: -Infinity, height: H_MIN };
  });
  let last: Served | null = null;
  let lastScope: string | undefined;
  const at = new THREE.Vector3();

  return {
    group,
    setServed(served, now, scope) {
      group.visible = !!served;
      if (!served) {
        last = null;
        for (const s of sectors) s.hotAt = -Infinity; // no stale flush on the next Live session
        return;
      }
      if (scope !== lastScope) last = null; // another blog filter: a new baseline, not a serve
      lastScope = scope;
      const max = Math.max(...SERVED_KEYS.map((k) => served[k]));
      const total = SERVED_KEYS.reduce((s, k) => s + served[k], 0);
      const slots = hubSlots(served);
      for (const s of sectors) {
        if (s.slot !== slots[s.key] || s.mesh.geometry.attributes.position.count === 0) {
          s.mesh.geometry.dispose();
          s.mesh.geometry = sectorWalls(slots[s.key]);
          s.slot = slots[s.key];
        }
        s.height = hubHeight(served[s.key], max);
        s.mesh.scale.y = s.height;
        s.uniforms.uShare.value = total ? served[s.key] / total : 0;
        if (last && served[s.key] > last[s.key]) s.hotAt = now;
      }
      last = { ...served };
    },
    tick(camera, mix, now, reduced) {
      // Slot 0 is local -z; turning by the camera's yaw puts it on the far side.
      group.rotation.y = Math.atan2(camera.position.x, camera.position.z);
      time.value = reduced ? 0 : now;
      fade.value = hubFade(camera.position.length());
      for (const s of sectors) {
        s.uniforms.uColor.value.copy(WARM).lerp(JADE, mix);
        const t = (now - s.hotAt) / (reduced ? 1.5 : HOT_S);
        s.uniforms.uHot.value = t >= 0 && t < 1 ? 1 - t * t : 0;
      }
    },
    faded: () => fade.value < LABEL_FADE,
    labelAt(key) {
      const s = sectors.find((x) => x.key === key);
      if (!s || !group.visible) return null;
      const a = Math.PI + s.slot * SPAN; // the slot's middle, in CylinderGeometry's theta
      at.set(Math.sin(a) * HUB_R1, s.height + 0.2, Math.cos(a) * HUB_R1);
      return at.applyEuler(group.rotation).clone();
    },
  };
}
