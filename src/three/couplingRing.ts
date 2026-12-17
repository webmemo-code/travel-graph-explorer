// Coupling ring (#88): a selected portrait or emblem no longer sends its focus
// lines from the middle of the face. Soft rings surround it, always facing the
// camera, as in the game interface the idea comes from: a segmented inner ring,
// a ticked middle ring and a wide translucent band. On the band sit the coupling
// points, one per kind of target, each a dark disc with a blurred halo; every
// line leaves from its kind's point: articles from the bottom (they lie on the
// skin), places left, topics top-left, the other author top, companies
// top-right, trips right. Nothing is a crisp line, so the fog stays.
// Each point carries a small name outside the band (#181), so the layout needs no memory.
import * as THREE from 'three';
import { CLASS_NAMES } from '../data/model';
import { makeLabel } from './label';

export type CouplingKind = 'articles' | 'places' | 'topics' | 'people' | 'organizations' | 'trips';

/** Screen angle of each kind's point on the ring, counter-clockwise from the right. */
export const COUPLING_ANGLE: Record<CouplingKind, number> = {
  trips: 0,
  organizations: Math.PI / 4,
  people: Math.PI / 2,
  topics: (3 * Math.PI) / 4,
  places: Math.PI,
  articles: -Math.PI / 2,
};

/** The coupling points sit this far out, in portrait radii: on the wide band, clear of the face. */
export const COUPLING_RADIUS = 1.75;

/** The kind of target a focus line runs to, from its entity class (a post key is an article). */
export function couplingKind(cls: string | undefined): CouplingKind {
  return cls === 'places' || cls === 'topics' || cls === 'people' || cls === 'organizations' || cls === 'trips' ? cls : 'articles';
}

/** What each point's label says. */
export const COUPLING_NAME: Record<CouplingKind, string> = {
  articles: 'Articles',
  places: CLASS_NAMES.places,
  topics: CLASS_NAMES.topics,
  people: CLASS_NAMES.people,
  organizations: CLASS_NAMES.organizations,
  trips: CLASS_NAMES.trips,
};

/** Label text height in pixels. */
const LABEL_PX = 18;
/** Below this ring radius on screen (pixels) the names would crowd the face: hide them. */
export const LABEL_MIN_RING_PX = 45;

/**
 * Sprite anchor of `kind`'s label: the corner or edge midpoint nearest the ring, so the text
 * reads outward from its point (right of trips, below articles, up-left of topics).
 */
export function couplingLabelAnchor(kind: CouplingKind): [number, number] {
  const a = COUPLING_ANGLE[kind];
  return [0.5 - 0.5 * Math.round(Math.cos(a)), 0.5 - 0.5 * Math.round(Math.sin(a))];
}

const right = new THREE.Vector3();
const up = new THREE.Vector3();

/** Where `kind`'s point sits on a camera-facing ring of `radius` around `center`. */
export function couplingPoint(center: THREE.Vector3, radius: number, kind: CouplingKind, camera: THREE.Camera, out = new THREE.Vector3()): THREE.Vector3 {
  right.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
  up.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
  const a = COUPLING_ANGLE[kind];
  return out.copy(center).addScaledVector(right, Math.cos(a) * radius).addScaledVector(up, Math.sin(a) * radius);
}

const VERT = /* glsl */ `
varying vec2 vP;
void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

// Radii in units of the coupling radius (the band's middle is 1.0).
const RINGS_FRAG = /* glsl */ `
uniform vec3 uColor; uniform float uA;
varying vec2 vP;
float band(float r, float a, float b, float soft) { return smoothstep(a - soft, a + soft, r) * (1.0 - smoothstep(b - soft, b + soft, r)); }
void main() {
  float r = length(vP);
  float ang = atan(vP.y, vP.x);
  // segmented inner ring hugging the portrait
  float seg = smoothstep(0.15, 0.35, abs(fract(ang / 6.2832 * 12.0) - 0.5) * 2.0);
  float inner = band(r, 0.63, 0.69, 0.02) * (0.35 + 0.65 * seg);
  // thin middle ring with soft ticks
  float tick = smoothstep(0.7, 1.0, abs(fract(ang / 6.2832 * 48.0) - 0.5) * 2.0);
  float mid = band(r, 0.775, 0.79, 0.012) * 0.8 + band(r, 0.75, 0.815, 0.01) * tick * 0.35;
  // the wide translucent band the coupling points sit on
  float wide = band(r, 0.88, 1.12, 0.06) * 0.32;
  float glow = exp(-pow((r - 1.0) / 0.22, 2.0)) * 0.12;
  float edge = 1.0 - smoothstep(1.05, 1.18, r); // nothing reaches the quad's edge
  gl_FragColor = vec4(uColor, uA * edge * (inner * 0.75 + mid + wide + glow));
}`;

const POINT_FRAG = /* glsl */ `
uniform vec3 uColor; uniform vec3 uCore; uniform float uOn; uniform float uA;
varying vec2 vP;
void main() {
  float r = length(vP);
  float halo = exp(-pow(r / 0.36, 2.0)) * (0.15 + 0.4 * uOn) * (1.0 - smoothstep(0.38, 0.5, r));
  float rim = exp(-pow((r - 0.3) / 0.05, 2.0)) * (0.35 + 0.5 * uOn);
  float core = 1.0 - smoothstep(0.24, 0.3, r);
  vec3 col = mix(uColor, uCore, core * (1.0 - 0.6 * uOn));
  col *= 1.0 + 2.0 * uOn * (1.0 - core); // a point with lines glows past the bloom threshold
  float a = max(core * 0.8, halo + rim);
  gl_FragColor = vec4(col, uA * min(1.0, a));
}`;

/** The rings and points, drawn as one soft billboard; `place` moves it each frame. */
export function buildCouplingRing(color: THREE.ColorRepresentation, core: THREE.ColorRepresentation = '#141414'): {
  group: THREE.Group;
  /** `viewH` is the viewport height in pixels: the labels keep a constant text size. */
  place(center: THREE.Vector3, radius: number, camera: THREE.Camera, used: Set<CouplingKind>, viewH: number): void;
} {
  const group = new THREE.Group();
  group.visible = false;
  const tint = new THREE.Color(color);
  const soft = (frag: string, uniforms: Record<string, THREE.IUniform>) =>
    new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: frag, transparent: true, depthTest: false, depthWrite: false });
  const rings = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4), soft(RINGS_FRAG, { uColor: { value: new THREE.Color('#B3A89A') }, uA: { value: 0.5 } }));
  rings.renderOrder = 20;
  group.add(rings);
  const disc = new THREE.PlaneGeometry(1, 1);
  const points = (Object.keys(COUPLING_ANGLE) as CouplingKind[]).map((kind) => {
    const mat = soft(POINT_FRAG, { uColor: { value: tint }, uCore: { value: new THREE.Color(core) }, uOn: { value: 0 }, uA: { value: 1 } });
    const m = new THREE.Mesh(disc, mat);
    m.position.set(Math.cos(COUPLING_ANGLE[kind]), Math.sin(COUPLING_ANGLE[kind]), 0.001);
    m.scale.setScalar(0.34);
    m.renderOrder = 21;
    group.add(m);
    // The name sits just past the disc, anchored on its side away from the ring.
    const label = makeLabel(COUPLING_NAME[kind], { color: '#F3E7D3', plain: true });
    const a = COUPLING_ANGLE[kind];
    label.position.set(Math.cos(a) * 1.2, Math.sin(a) * 1.2, 0.002);
    label.center.set(...couplingLabelAnchor(kind));
    label.renderOrder = 22;
    group.add(label);
    return { kind, mat, label };
  });
  const toCam = new THREE.Vector3();
  return {
    group,
    place(center, radius, camera, used, viewH) {
      group.visible = true;
      group.position.copy(center);
      group.quaternion.copy(camera.quaternion);
      group.scale.setScalar(radius);
      // A kind with lines glows; the others stay as dim discs on the band.
      // Labels: sizeAttenuation is off, so a sprite's world scale maps to a fixed pixel height;
      // divide out the group's scale. Hidden while the ring is too small to hold them.
      const p11 = camera.projectionMatrix.elements[5];
      const dist = Math.max(toCam.setFromMatrixPosition(camera.matrixWorld).distanceTo(center), 1e-6);
      const ringPx = ((radius * p11) / dist) * (viewH / 2);
      const k = 2 / (p11 * Math.max(viewH, 1)) / radius;
      for (const p of points) {
        const on = used.has(p.kind);
        p.mat.uniforms.uOn.value = on ? 1 : 0;
        p.mat.uniforms.uA.value = on ? 0.85 : 0.35;
        p.label.visible = ringPx >= LABEL_MIN_RING_PX;
        p.label.material.opacity = on ? 0.95 : 0.45;
        p.label.scale.set(LABEL_PX * p.label.userData.aspect * k, LABEL_PX * k, 1);
      }
    },
  };
}
