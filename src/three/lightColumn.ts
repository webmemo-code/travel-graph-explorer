// Light columns (#88): topic cylinders and country bars read as glow rising
// from the ground. A column is tapered (by its geometry), strongest at its foot
// and gone at its top, softer at its silhouette, ribbed around its axis and
// lightly grained. Only alpha changes, so colours, tints and flashes stay as
// they are. Chains an existing onBeforeCompile, like depthFade.
import * as THREE from 'three';

export interface LightColumnOptions {
  /**
   * How height along the column is read: 'uv' from the geometry's v (a
   * CylinderGeometry runs 0 at the foot to 1 at the top), 'unit' from local y
   * of a unit geometry centred on 0 (an EdgesGeometry carries no uv and no
   * normals, so 'unit' also skips the soft silhouette).
   */
  along: 'uv' | 'unit';
  /** Grain cycles per local unit; pick about one per column radius. */
  grain: number;
}

/** Shared clock for the grain drift; GraphScene advances it once per frame. */
export const columnTime = { value: 0 };

/** Ribs around the axis. */
export const RIBS = 22;

/**
 * Top fade as the shader computes it: full up to 5% of the height, gone at the
 * top. Exported so the curve is tested.
 */
export function columnFade(h: number): number {
  const t = Math.min(1, Math.max(0, (h - 0.05) / 0.95));
  return 1 - t * t * (3 - 2 * t);
}

/** A tapered column geometry with its foot at y 0 and its top at `height`; open unless `capped` (for picking). */
export function columnGeometry(footR: number, topR: number, height: number, segments = 24, capped = false): THREE.CylinderGeometry {
  const g = new THREE.CylinderGeometry(topR, footR, height, segments, 1, !capped);
  g.translate(0, height / 2, 0);
  return g;
}

export function withLightColumn(material: THREE.Material, o: LightColumnOptions) {
  const prev = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey();
  const grain = { value: o.grain };
  const height = o.along === 'uv' ? 'uv.y' : 'position.y + 0.5';
  material.onBeforeCompile = (shader, renderer) => {
    prev.call(material, shader, renderer);
    Object.assign(shader.uniforms, { uColTime: columnTime, uColGrain: grain });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vColP;\nvarying float vColH;\nvarying float vColEdge;')
      .replace(
        '#include <fog_vertex>',
        `vColP = position;
        vColH = ${height};
        vColEdge = ${o.along === 'uv' ? 'abs( dot( normalize( normalMatrix * normal ), normalize( -mvPosition.xyz ) ) )' : '1.0'};
        #include <fog_vertex>`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uColTime; uniform float uColGrain;
        varying vec3 vColP; varying float vColH; varying float vColEdge;
        float colHash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
        float colNoise( vec3 x ) {
          vec3 i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
          return mix( mix( mix( colHash( i ), colHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( colHash( i + vec3( 0, 1, 0 ) ), colHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
                      mix( mix( colHash( i + vec3( 0, 0, 1 ) ), colHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( colHash( i + vec3( 0, 1, 1 ) ), colHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
        }`,
      )
      .replace(
        '#include <tonemapping_fragment>',
        `float colEdge = 0.35 + 0.65 * pow( vColEdge, 1.3 );
        float colRib = 0.82 + 0.18 * cos( atan( vColP.z, vColP.x ) * ${RIBS}.0 );
        float colGrain = 0.7 + 0.6 * colNoise( vColP * uColGrain + vec3( 0.0, -uColTime * 0.6, 0.0 ) );
        float colFade = 1.0 - smoothstep( 0.05, 1.0, vColH );
        gl_FragColor.a *= colEdge * colRib * colGrain * colFade;
        gl_FragColor.rgb *= 1.0 + 1.8 * ( 1.0 - smoothstep( 0.0, 0.3, vColH ) ); // a hot foot that blooms
        #include <tonemapping_fragment>`,
      );
  };
  material.customProgramCacheKey = () => `${prevKey}|lightColumn:${o.along}`;
  material.needsUpdate = true;
}

/**
 * An open column has no top, so a ray from above passes through it. Let the
 * mesh pick against a capped twin of its shape instead; hits report the mesh.
 */
export function pickCapped(mesh: THREE.Mesh, capped: THREE.BufferGeometry) {
  const twin = new THREE.Mesh(capped);
  mesh.raycast = (raycaster, out) => {
    twin.matrixWorld.copy(mesh.matrixWorld);
    const from = out.length;
    twin.raycast(raycaster, out);
    for (let i = from; i < out.length; i++) out[i].object = mesh;
  };
}
