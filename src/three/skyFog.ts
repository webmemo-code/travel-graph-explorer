// Star fog (#88, V3): cloudy fog behind the stars that turns with them. The
// clouds used to be a CSS layer on the glass, so they stood still while the
// stars moved past as the camera orbited. As a sphere in the sky group (which
// follows the eye but never rotates), the clouds are fixed in world directions
// like the stars, so both turn together with no code to keep them in step.
// The complement of the globe's light: deep jade behind the readers' orange globe,
// warm ember behind the agents' jade globe, so fog and globe never share a colour.
//
// The cloud pattern is baked once into a small equirectangular texture, indexed
// by direction: per frame the sphere costs one texture read per pixel, not two
// four-octave noise fields (the sphere covers the whole viewport).
import * as THREE from 'three';

/** Between the star shell (520-580) and the photo sky (590). */
export const SKY_FOG_R = 586;
/** Baked texture size; the clouds are soft, so linear filtering hides the low resolution. */
export const BAKE_W = 384;
export const BAKE_H = 192;

const READER = new THREE.Color('#0b4a43'); // jade fog for the orange globe
const AGENT = new THREE.Color('#5a2408'); // ember fog for the jade globe

const fract = (x: number) => x - Math.floor(x);
function hash(x: number, y: number, z: number): number {
  x = fract(x * 0.3183099 + 0.1) * 17;
  y = fract(y * 0.3183099 + 0.1) * 17;
  z = fract(z * 0.3183099 + 0.1) * 17;
  return fract(x * y * z * (x + y + z));
}
function noise(x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let fx = x - ix, fy = y - iy, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  fz = fz * fz * (3 - 2 * fz);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => hash(ix + dx, iy + dy, iz + dz);
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), fx), l(c(0, 1, 0), c(1, 1, 0), fx), fy),
    l(l(c(0, 0, 1), c(1, 0, 1), fx), l(c(0, 1, 1), c(1, 1, 1), fx), fy),
    fz,
  );
}
const fbm = (x: number, y: number, z: number) =>
  0.5 * noise(x, y, z) + 0.25 * noise(x * 2.03, y * 2.03, z * 2.03) + 0.125 * noise(x * 4.01, y * 4.01, z * 4.01) + 0.0625 * noise(x * 8.02, y * 8.02, z * 8.02);

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Cloud density (0..1) seen in direction (x, y, z), unit length: billows plus long horizontal streaks. */
export function cloudDensity(x: number, y: number, z: number): number {
  const n = fbm(x * 2.4, y * 2.4, z * 2.4);
  const streak = fbm(x * 1.4, y * 9, z * 1.4);
  return Math.min(1, smooth(0.32, 0.85, n) * (0.55 + 0.7 * streak));
}

/** The density baked over the sphere: u is the longitude, v the latitude, as the shader reads them. */
function bake(): THREE.DataTexture {
  const data = new Uint8Array(BAKE_W * BAKE_H * 4);
  for (let j = 0; j < BAKE_H; j++) {
    const lat = ((j + 0.5) / BAKE_H - 0.5) * Math.PI;
    for (let i = 0; i < BAKE_W; i++) {
      const lon = ((i + 0.5) / BAKE_W - 0.5) * 2 * Math.PI;
      const d = Math.round(255 * cloudDensity(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)));
      data.set([d, d, d, 255], 4 * (j * BAKE_W + i));
    }
  }
  const tex = new THREE.DataTexture(data, BAKE_W, BAKE_H);
  tex.wrapS = THREE.RepeatWrapping;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function buildSkyFog(): {
  mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  /** Visitor light 0..1. */
  set(mix: number): void;
  dispose(): void;
} {
  const map = bake();
  const uniforms = {
    uMap: { value: map },
    uReader: { value: READER },
    uAgent: { value: AGENT },
    uMix: { value: 0 },
    uA: { value: 0.2 },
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
      uniform sampler2D uMap; uniform vec3 uReader; uniform vec3 uAgent; uniform float uMix; uniform float uA;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.1415927 + 0.5);
        gl_FragColor = vec4(mix(uReader, uAgent, uMix), uA * texture2D(uMap, uv).r);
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
    set(mix) {
      uniforms.uMix.value = mix;
    },
    dispose() {
      mesh.geometry.dispose();
      material.dispose();
      map.dispose();
    },
  };
}
