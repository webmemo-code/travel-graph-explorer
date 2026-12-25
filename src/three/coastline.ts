// The continents' contour on the outside of the globe (#236): a soft grey line
// along the coast. In the agents' light the land dots are gone, and without it
// nothing says which side of the world you are looking at. Its strength follows
// the camera's distance only, so it holds steady while the visitor light turns.
import * as THREE from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { DOME_R } from '../data/globe';
import { withHorizonCull } from './depthFade';

export type Coastline = LineSegments2;

const COLOR = '#9aa0a6';
/** Whole width in CSS px, soft edges included. */
const WIDTH_PX = 4;
const OPACITY = 0.045;
/** Camera distance, in globe radii: gone at the skin, full by the nearest outside shots (1.75, camera.ts). */
const FADE = [1.02, 1.4];

/** The line's opacity with the camera `distance` from the globe's centre: 0 inside. */
export function coastlineOpacity(distance: number): number {
  return OPACITY * THREE.MathUtils.smoothstep(distance, DOME_R * FADE[0], DOME_R * FADE[1]);
}

/** Per frame: fade the line as the camera nears the skin; inside it is not drawn at all. */
export function coastlineFade(line: Coastline, distance: number) {
  line.material.opacity = coastlineOpacity(distance);
  line.visible = line.material.opacity > 0.003;
}

/** Fade a screen-space line from its centre to its edge, round caps included, so the blur stays in the stroke. */
function withSoftEdge(material: LineMaterial) {
  const prev = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    prev.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <tonemapping_fragment>',
      `float past = max( abs( vUv.y ) - 1.0, 0.0 ); // how far into a cap
      gl_FragColor.a *= 1.0 - smoothstep( 0.0, 1.0, length( vec2( vUv.x, past ) ) );
      #include <tonemapping_fragment>`,
    );
  };
  material.customProgramCacheKey = () => `${prevKey}|softEdge`;
}

/** The coastline from line segments (x, y, z pairs) on a sphere of `radius`. */
export function buildCoastline(segments: number[], radius: number): Coastline {
  const material = new LineMaterial({
    color: COLOR,
    linewidth: WIDTH_PX,
    transparent: true,
    depthWrite: false,
    // The brightest wins instead of adding up: thousands of short segments overlap along
    // fjords and at every joint, and would otherwise pile up into bright blobs.
    blending: THREE.CustomBlending,
    blendEquation: THREE.MaxEquation,
    premultipliedAlpha: true, // MAX ignores blend factors, so the colour must carry its alpha
  });
  withHorizonCull(material, radius);
  withSoftEdge(material);
  const line = new LineSegments2(new LineSegmentsGeometry().setPositions(segments), material);
  line.renderOrder = -1.5; // over the land dots (-2), under the article dots (-1)
  coastlineFade(line, 0);
  return line;
}
