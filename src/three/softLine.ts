// Soft connection lines (#88): a blurred halo under each reader arc and agent
// beam. GL lines are one pixel wide, so the halo is a thin tube: its edge fades
// with the angle to the eye, it brightens towards its leading end, it carries a
// faint drifting grain, and on the far side of the globe it sinks into the fog.
// Additive and depth-blind, so it only ever adds light under the crisp core line.
import * as THREE from 'three';

const NOISE = /* glsl */ `
float hs(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hs(i), hs(i + vec3(1, 0, 0)), f.x), mix(hs(i + vec3(0, 1, 0)), hs(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hs(i + vec3(0, 0, 1)), hs(i + vec3(1, 0, 1)), f.x), mix(hs(i + vec3(0, 1, 1)), hs(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}`;

export interface SoftLineOptions {
  /** Which end is brighter: 'end' for an arc landing on its article, 'start' for a beam leaving its satellite. */
  lead: 'start' | 'end';
  /** Overall strength, 0..1. */
  opacity?: number;
  /** Colour the line turns into towards its leading end (defaults to its own colour). */
  head?: THREE.ColorRepresentation;
}

/**
 * The halo material. `along` is the uv axis that runs along the line: x for a
 * TubeGeometry, y for the unit cylinder of a straight beam.
 */
export function softLineMaterial(color: THREE.ColorRepresentation, along: 'x' | 'y', o: SoftLineOptions): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uHead: { value: new THREE.Color(o.head ?? color) }, uA: { value: o.opacity ?? 0.5 }, uTime: { value: 0 } },
    defines: { ALONG: along === 'x' ? 'vUv.x' : 'vUv.y', LEAD_END: o.lead === 'end' ? 1 : 0 },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying float vF;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vF = dot(normalize(wp.xyz), normalize(cameraPosition - wp.xyz));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform vec3 uHead; uniform float uA; uniform float uTime;
      varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying float vF;
      ${NOISE}
      void main() {
        float s = ALONG;
        #if LEAD_END == 0
          s = 1.0 - s;
        #endif
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.0);
        float lead = 0.35 + 0.65 * smoothstep(0.0, 1.0, s);
        float ends = smoothstep(0.0, 0.06, s) * smoothstep(0.0, 0.03, 1.0 - s);
        float grain = 0.6 + 0.8 * vn(vec3(s * 18.0 - uTime * 0.8, vUv.x * 3.0 + vUv.y * 3.0, 1.7));
        float far = mix(0.08, 1.0, smoothstep(-0.2, 0.15, vF));
        vec3 col = mix(uColor, uHead, smoothstep(0.72, 0.97, s));
        gl_FragColor = vec4(col, uA * edge * lead * ends * grain * far);
      }`,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
}

/** A soft halo along a curved path (a reader arc). */
export function softArc(points: THREE.Vector3[], radius: number, color: THREE.ColorRepresentation, opacity = 0.5, head?: THREE.ColorRepresentation): THREE.Mesh<THREE.TubeGeometry, THREE.ShaderMaterial> {
  const curve = new THREE.CatmullRomCurve3(points);
  return new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(16, points.length), radius, 6, false), softLineMaterial(color, 'x', { lead: 'end', opacity, head }));
}

/** Unit beam: an open cylinder from y 0 to y 1, placed per frame by placeBeam. */
const BEAM = (() => {
  const g = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
  g.translate(0, 0.5, 0);
  return g;
})();
const UP = new THREE.Vector3(0, 1, 0);

/** A soft halo for a straight beam; shares one geometry, so dispose only its material. */
export function softBeam(color: THREE.ColorRepresentation, opacity = 0.45): THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial> {
  return new THREE.Mesh(BEAM, softLineMaterial(color, 'y', { lead: 'start', opacity }));
}

/** Stretch a beam from `a` to `b` with the given radius. */
export function placeBeam(mesh: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, radius: number) {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  mesh.position.copy(a);
  mesh.scale.set(radius, Math.max(len, 1e-6), radius);
  if (len > 1e-6) mesh.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
}
