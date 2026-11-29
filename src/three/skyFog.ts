// Star fog (#88, V3): cloudy fog behind the stars that turns with them. The
// clouds used to be a CSS layer on the glass, so they stood still while the
// stars moved past as the camera orbited. As a sphere in the sky group (which
// follows the eye but never rotates), the clouds are fixed in world directions
// like the stars, so both turn together with no code to keep them in step.
// Warm ember in the readers' light, deep jade in the agents' light.
import * as THREE from 'three';

/** Between the star shell (520-580) and the photo sky (590). */
export const SKY_FOG_R = 586;

const READER = new THREE.Color('#5a2408');
const AGENT = new THREE.Color('#0b4a43');

export function buildSkyFog(): {
  mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  /** Visitor light 0..1 and the clock (0 holds the clouds still). */
  set(mix: number, time: number): void;
} {
  const uniforms = {
    uReader: { value: READER },
    uAgent: { value: AGENT },
    uMix: { value: 0 },
    uTime: { value: 0 },
    uA: { value: 0.42 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uReader; uniform vec3 uAgent; uniform float uMix; uniform float uTime; uniform float uA;
      varying vec3 vDir;
      float hs(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float vn(vec3 x) {
        vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hs(i), hs(i + vec3(1, 0, 0)), f.x), mix(hs(i + vec3(0, 1, 0)), hs(i + vec3(1, 1, 0)), f.x), f.y),
                   mix(mix(hs(i + vec3(0, 0, 1)), hs(i + vec3(1, 0, 1)), f.x), mix(hs(i + vec3(0, 1, 1)), hs(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }
      float fbm(vec3 p) { return 0.5 * vn(p) + 0.25 * vn(p * 2.03) + 0.125 * vn(p * 4.01) + 0.0625 * vn(p * 8.02); }
      void main() {
        vec3 d = normalize(vDir);
        // Billowing clouds, plus long horizontal streaks as in the mood image's light trails.
        float n = fbm(d * 2.4 + vec3(0.0, uTime * 0.004, 0.0));
        float streak = fbm(vec3(d.x * 1.4, d.y * 9.0, d.z * 1.4));
        float a = uA * smoothstep(0.32, 0.85, n) * (0.55 + 0.7 * streak);
        gl_FragColor = vec4(mix(uReader, uAgent, uMix), a);
      }`,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(SKY_FOG_R, 48, 32), material);
  mesh.renderOrder = -4; // behind the stars (-3)
  return {
    mesh,
    set(mix, time) {
      uniforms.uMix.value = mix;
      uniforms.uTime.value = time;
    },
  };
}
