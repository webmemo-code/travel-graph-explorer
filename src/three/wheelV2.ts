// The V2 topic wheel (#88): each family's sector is filled with ribbed fog,
// darker towards the hub, whose density is that family's share of AI fetches;
// a faint grained band and a dashed ring close the rim; and the rim carries one
// tick per place tagged with the family's topics, longer for more articles.
// In the readers' light it all stays faint and grey; in the agents' light it
// turns jade and comes forward.
import * as THREE from 'three';
import { withDetailFade } from './detailFade';
import { wheelPoint, type WheelSector } from '../data/topicWheel';

const NOISE = /* glsl */ `
float hs(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hs(i), hs(i + vec3(1, 0, 0)), f.x), mix(hs(i + vec3(0, 1, 0)), hs(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hs(i + vec3(0, 0, 1)), hs(i + vec3(1, 0, 1)), f.x), mix(hs(i + vec3(0, 1, 1)), hs(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { return 0.5 * vn(p) + 0.25 * vn(p * 2.03) + 0.125 * vn(p * 4.01) + 0.0625 * vn(p * 8.02); }`;

const VERT = /* glsl */ `
varying vec2 vXZ;
void main() { vXZ = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

/** Readers' grey and the agents' deep teal (hub) to jade (rim). */
const GREY = new THREE.Color('#9D9C9A');
const ULTRA = new THREE.Color('#063A31'); // deep teal at the hub (V3)
const BLUE = new THREE.Color('#12D6A8'); // jade at the rim (V3)
/** Gold amber: the sector an agent just fetched from flushes this colour, then cools back (V3, #110). */
const AMBER = new THREE.Color('#FFC04A');

/** Rim tick length for a place with `n` tagged articles. */
export const tickLength = (n: number) => 0.35 + 0.55 * Math.log10(1 + Math.max(0, n));

/**
 * A flat ring sector in the wheel plane between angles `from` and `to` (wheel
 * angles: 0 = world -z, clockwise from above, as wheelPoint).
 */
export function sectorGeometry(r0: number, r1: number, from: number, to: number): THREE.RingGeometry {
  // RingGeometry runs counter-clockwise in xy from +x; rotated flat, theta maps to wheel angle pi/2 - theta.
  const g = new THREE.RingGeometry(r0, r1, Math.max(8, Math.ceil((to - from) * 48)), 1, Math.PI / 2 - to, to - from);
  g.rotateX(-Math.PI / 2);
  return g;
}

export interface WheelFx {
  group: THREE.Group;
  /** Visitor light 0..1 and the clock (0 holds the grain still). */
  set(mix: number, time: number): void;
  /** Amber weight 0..1 per sector, in `sectors` order: what an agent just fetched (#110). Missing entries are 0. */
  touch(weights: readonly number[]): void;
}

export function buildWheelFx(
  sectors: WheelSector[],
  stats: { share: number; places: [string, number][] }[],
  r0: number,
  r: number,
  detail: { value: number },
): WheelFx {
  const group = new THREE.Group();
  const shared = { uMix: { value: 0 }, uTime: { value: 0 }, uDetail: detail, uR0: { value: r0 }, uR1: { value: r } };
  const colors = { uGrey: { value: GREY }, uUltra: { value: ULTRA }, uBlue: { value: BLUE }, uAmber: { value: AMBER } };
  const touches: { value: number }[] = [];
  const flat = (geo: THREE.BufferGeometry, frag: string, extra: Record<string, THREE.IUniform>) => {
    const m = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        uniforms: { ...shared, ...colors, ...extra },
        vertexShader: VERT,
        fragmentShader: frag,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    m.position.y = -0.03; // under the grid lines and the column feet
    m.renderOrder = -1;
    group.add(m);
    return m;
  };

  const head = /* glsl */ `
    uniform float uMix; uniform float uTime; uniform float uDetail; uniform float uR0; uniform float uR1;
    uniform vec3 uGrey; uniform vec3 uUltra; uniform vec3 uBlue; uniform vec3 uAmber;
    varying vec2 vXZ;
    ${NOISE}`;

  sectors.forEach((s, i) => {
    flat(
      sectorGeometry(r0, r, s.from, s.to),
      /* glsl */ `${head}
      uniform float uShare; uniform float uTouch;
      void main() {
        float rr = length(vXZ);
        float t = clamp((rr - uR0) / (uR1 - uR0), 0.0, 1.0);
        float n = fbm(vec3(vXZ * 0.35, uTime * 0.06));
        float rib = 0.5 + 0.5 * sin(atan(vXZ.y, vXZ.x) * 120.0 + rr * 1.3);
        vec3 col = mix(uGrey, mix(uUltra, uBlue * 0.55, t), uMix);
        float density = 0.06 + 0.5 * uShare;
        float a = density * (0.25 + 1.2 * n) * (0.4 + 0.6 * t) * (0.85 + 0.3 * rib) * mix(0.25, 0.4, uMix); // dark fills: the interior stays near-black (V3)
        // An agent's fetch flushes the sector amber towards the rim, then it cools back (#110). Never a large fill.
        float rimward = smoothstep(0.1, 1.0, t);
        col = mix(col, uAmber * 0.7, uTouch * rimward);
        a = max(a, uTouch * 0.15 * rimward * (0.5 + 0.8 * n));
        gl_FragColor = vec4(col, a * mix(0.15, 1.0, max(uDetail, uTouch)));
      }`,
      { uShare: { value: stats[i]?.share ?? 0 }, uTouch: touches[i] = { value: 0 } },
    );
  });

  // The band just outside the rim: grained, faint.
  const band = new THREE.RingGeometry(r + 0.3, r + 1.6, 160, 1);
  band.rotateX(-Math.PI / 2);
  flat(
    band,
    /* glsl */ `${head}
    void main() {
      float n = fbm(vec3(vXZ * 0.5, uTime * 0.05));
      vec3 col = mix(uGrey, uBlue, uMix);
      gl_FragColor = vec4(col, 0.16 * (0.3 + 1.1 * n) * mix(0.35, 0.5, uMix) * mix(0.15, 1.0, uDetail));
    }`,
    {},
  );

  const lines = (segs: number[], opacity: number) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3));
    const mat = new THREE.LineBasicMaterial({ color: '#d4d4d4', transparent: true, depthWrite: false, opacity, blending: THREE.AdditiveBlending });
    withDetailFade(mat, detail, 0.05);
    group.add(new THREE.LineSegments(g, mat));
  };

  // Dashed ring beyond the band.
  const dashes: number[] = [];
  const DASH_N = 192;
  for (let i = 0; i < DASH_N; i += 2) {
    const a = wheelPoint((2 * Math.PI * i) / DASH_N, r + 2.2);
    const b = wheelPoint((2 * Math.PI * (i + 1)) / DASH_N, r + 2.2);
    dashes.push(a.x, 0, a.z, b.x, 0, b.z);
  }
  lines(dashes, 0.5);

  // One tick per tagged place, spread across its family's sector, most articles first.
  const ticks: number[] = [];
  sectors.forEach((s, i) => {
    const places = stats[i]?.places ?? [];
    places.forEach(([, n], j) => {
      const a = s.from + ((s.to - s.from) * (j + 0.5)) / places.length;
      const p = wheelPoint(a, r);
      const q = wheelPoint(a, r + tickLength(n));
      ticks.push(p.x, 0, p.z, q.x, 0, q.z);
    });
  });
  lines(ticks, 0.6);

  return {
    group,
    set(mix, time) {
      shared.uMix.value = mix;
      shared.uTime.value = time;
    },
    touch(weights) {
      touches.forEach((u, i) => (u.value = Math.min(1, Math.max(0, weights[i] ?? 0))));
    },
  };
}
