// Imperative three.js scene behind both views:
//   system - entities packed into the ontology cube under the publishing stack
//   graph  - the article dome, seen from the inside, with places on inner shells
// React owns the UI; this class owns WebGL and reports hover/select back.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { withDetailFade } from './detailFade';
import { columnTime, pickCapped, withLightColumn } from './lightColumn';
import { createBloomComposer, type BloomComposerResult } from './bloomComposer';
import { buildCoastline, coastlineFade, type Coastline } from './coastline';
import { clearAndDispose } from './disposeTree';
import { SceneClock, easeFor, frameDue, hiddenShift, pixelRatioFor } from './renderPacing';
import { Labels, screenRect, type Rect } from './label';
import { LiveLayer, SAT_HOVER, SAT_RADIUS, TIER_COLORS, TOUCH_COLOR, captionAnchor, hash } from './live';
import { VisitorLight, type Visitor } from './visitorLight';
import { headsFor, mayRefitLanded, rebaseFlight, samePose, syncShot, selectionRefit, type SelectionShot } from './refit';
import { BORDER_TINT_FLOOR, FlashQueue, borderEnvelope, envelope, flashOnArrival, sectorTouchAt, touchAt, touchTint, type FlashKind, type FlashRow } from './agentFlash';
import { DIVE_MS, DIVE_PAUSE_MS, beamToSkin, frameAgent, frameAgentInterior, placePlan, frameInward, framePair, framePlace, framePost, frameInterior, frameTopic, kf, outranks, pathAt, pathPolicy, proxyAnchor, type CameraKeyframe, type CameraOwner, type FrameOpts, type FlightResult, type PairFrame, type PathPolicy } from './camera';
import { agentTargets, brandColor, fetchResolver, listedFetches, tierOf, type LiveBySite } from '../data/live';
import { CUBE_Y, GHOST_SHELL, MINI, buildSystem, miniGlobePositions } from './system';
import { buildArticleLayer, type ArticleLayer } from './articles';
import type { AtlasIndex } from './dome';
import { haloTexture, makeEmblem, makePortrait } from './portrait';
import { DOME_R, clearWheel, domeDirection, domeLayout, orgOverlaps, orgsOverHeadquarters, postKey, spreadOrgs, topicsOverHotspots, type Headquarters } from '../data/globe';
import { FAMILY_PX, WHEEL_MAX, WHEEL_R, WHEEL_R0, articleRadius, familyPx, familyStats, onWheel, topicWheelLayout, wheelFar, wheelLod, wheelPoint, type WheelLod, type WheelSector } from '../data/topicWheel';
import { buildWheelFx, type WheelFx } from './wheelV2';
import { buildHub } from './hub';
import { eclipsing, type Disc } from './eclipse';
import { buildSkyFog } from './skyFog';
import { COUPLING_RADIUS, buildCouplingRing, couplingKind, couplingPoint, type CouplingKind } from './couplingRing';
import { SERVED_KEYS, servedText, type Served } from '../hud/derive';
import { destinationResolver } from '../hud/swissLens';
import { visitPulse } from './visitPulse';
import { footprints, liftByCountry, type Footprint } from '../data/footprint';
import type { Atlas } from '../data/atlas';
import { CLASS_COLORS, GHOST_COLOR, ancestorOfType, entityColor, cooccurring, descendants, labelFor, needOf, placeTree, postsFor, postsForNeed, slugTitle, statsFor, type PlaceTree, type Vec3 } from '../data/model';
import type { Graph, GraphNode, GraphPost, Perf, SiteMode, SiteStats } from '../data/types';
import type { Geometry } from 'geojson';

const GHOST_R = DOME_R * GHOST_SHELL;
const MAX_STEP = Math.cos((12 * Math.PI) / 180);
/** How it works turns once per 60 / this seconds (OrbitControls: 2π/60 rad per unit per second). */
const SYSTEM_SPIN = 0.4; // one turn per 150 s
const GRAPH_SPIN = 0.3;
const SPIN_IDLE_MS = 4000;
/** Live follow: between arrivals the camera circles the followed pair this fast (rad/s, ~1.1 deg/s). */
const DRIFT_SPEED = 0.02;
/** Tour drift at a stop: at most this far (rad, 8 deg), easing out over TOUR_DRIFT_S, so a long read ends in a settle. */
const TOUR_DRIFT = (8 * Math.PI) / 180;
const TOUR_DRIFT_S = 8;
const UP = new THREE.Vector3(0, 1, 0);
/** An agent flash's country border: line width in px and its opacity at the peak (#83). */
const BORDER_PX = 1.5;
const BORDER_PEAK = 0.8;
/** Rim glow strength per light and its falloff: a high exponent keeps the glow on the edge, off the face (#110). */
const RIM_A = { reader: 0.6, agent: 0.82 };
const RIM_POW = 6.6;

/** True borders on the same rotated globe, as line segments just inside the skin. */
function borderSegments(geometry: Geometry, out: number[]) {
  // A coastline mesh is a MultiLineString: treat each line as one ring.
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : geometry.type === 'MultiLineString' ? [geometry.coordinates] : [];
  for (const poly of polys) {
    for (const ring of poly) {
      let prev: [number, number, number] | null = null;
      for (const [lon, lat] of ring) {
        const d = domeDirection(lat, lon);
        // Guard against ring jumps (antimeridian-split polygons) drawing chords across the globe.
        if (prev && prev[0] * d[0] + prev[1] * d[1] + prev[2] * d[2] > MAX_STEP) {
          out.push(prev[0] * GHOST_R, prev[1] * GHOST_R, prev[2] * GHOST_R, d[0] * GHOST_R, d[1] * GHOST_R, d[2] * GHOST_R);
        }
        prev = d;
      }
    }
  }
}

export type View = 'system' | 'graph';

export type { CameraKeyframe } from './camera';
export const HOMES: Record<View, CameraKeyframe> = {
  system: kf([52, 62, 92], [-10, 12, 0]),
  // Outside, facing Switzerland: the view that reads like the globe we know.
  graph: kf([28, 30, -142], [0, 2, 0]),
};

const GLOW: Record<Perf, number> = { top10: 1.25, top25: 0.75, active: 0.45, seen: 0.22, none: 0.1 };
// Article dots: brightness and size rank by perf tier.
const DOT_LIGHT: Record<Perf, number> = { top10: 1.25, top25: 1.0, active: 0.8, seen: 0.6, none: 0.45 };
const DOT_SIZE: Record<Perf, number> = { top10: 1.5, top25: 1.25, active: 1.0, seen: 0.85, none: 0.7 };
const SITE_TINT = { travelmemo: new THREE.Color('#FF9000'), reisememo: new THREE.Color('#989898') };
const GOLD = new THREE.Color('#FFF1DC');
const GHOST = new THREE.Color(GHOST_COLOR);
const TRIP = new THREE.Color(CLASS_COLORS.trips);
const FACE_TINT = { person: new THREE.Color('#b8b8b8'), emblem: new THREE.Color('#c8c8c8') };

// Spotlight (#27): colour means focus. Entities are ghosts until the screen centre
// passes over them; angles from the view axis, full inside IN and gone by OUT.
const SPOT = { desk: [12, 24], phone: [9, 18] };
const SPOT_EASE = 0.1; // seconds; ~300 ms to settle
const LABEL_EVERY = 0.25; // seconds between label re-evaluations
const LABEL_SPOT = 0.35;
const GHOST_FILL = 0.1;
const GHOST_LINE = 0.28;
const GHOST_FACE = 0.18;
const GHOST_ROUGH = 0.9;
const LIT_ROUGH = 0.3;

/** A solid dot with a short soft rim, for a topic's agent flash (#80). */
function flashDotTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.5, 'rgba(255,255,255,1)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.3)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** The colour depthFade scales from; written here, so the spotlight and the depth cue share one source. */
function setBase(m: THREE.Material & { color: THREE.Color }, c: THREE.Color) {
  ((m.userData.base ??= new THREE.Color()) as THREE.Color).copy(c);
}

interface Box {
  mesh: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshStandardMaterial>;
  outline: THREE.LineSegments<THREE.EdgesGeometry, THREE.LineBasicMaterial>;
  halo: THREE.Sprite;
  face?: THREE.Sprite;
  base: Vec3;
  /** Diameter: articles carrying the entity. */
  size: number;
  /** Height: AI fetches of the entity when the snapshot has them, else the diameter. */
  height: number;
  detail: { value: number };
  /** How far the cylinder is raised so its base sits on the plane (topics on the wheel). */
  lift: number;
  /** Face saturation: 0 = grey ghost, 1 = full colour (set by paint). */
  sat: { value: number };
  /** What styleBox wants when fully lit; the spotlight blends from the ghost look towards it. */
  lit: {
    color: THREE.Color;
    emissive: number;
    fill: number;
    line: number;
    face: number;
    faceTint: THREE.Color;
    ghostFill: number;
    ghostLine: number;
    ghostFace: number;
    haloOn: boolean;
    haloOp: number;
  };
  /** Eased spotlight 0..1, the visit flicker, and the value last painted (-1 = repaint). */
  spot: number;
  flick: number;
  drawn: number;
  /** 1 = selection, neighbour or search hit (always lit); -1 = dimmed by them; 0 = free. */
  hold: number;
  labelled: boolean;
  labelPriority: number;
}

interface NodeView extends Box {
  key: string;
  node: GraphNode;
  pickable: boolean;
  /** A company is selected and this is not it (#161): painted as a ghost, no live colour, still labelled if held. */
  quiet: boolean;
  /** Drawn on top of the selected company (#161): hidden, unlabelled and unpickable while it is selected. */
  eclipsed: boolean;
}

export interface SceneCallbacks {
  onHover: (key: string | null, x: number, y: number) => void;
  onSelect: (key: string | null) => void;
  /** A sound cue (#170): a country's border flash starts drawing, or the camera sets off on a flight. */
  onCue?: (cue: 'country' | 'camera') => void;
}

/** A live row's rendered curve (LiveLayer.pathOf): origin first, and the entity an agent fetched. */
type LivePath = { points: THREE.Vector3[]; interior: boolean; entity?: string; sat?: string };

/** A live shot that shows an agent's entity from inside (#135): the row it frames, and when it was set. */
/** The selection's lines behind an interior shot: faint enough that the agent's beam reads first (Codex on #142). */
/** A landed interior shot refitted for a late HUD change (#158) moves there this fast. */
const LATE_REFIT_MS = 600;
/** Flights at least this long play the camera sound (#170): cuts and refit nudges stay silent. */
const CAMERA_CUE_MS = 800;
const INTERIOR_FOCUS_DIM = 0.25;

interface InteriorShot {
  entity: string;
  row: string;
  sat: THREE.Vector3;
  // The satellite's caption key, checked in shotReport.
  satLabel?: string;
  at: number;
  // The shot itself: a flight to it is cancelled if the row goes away mid-flight (Codex on #141).
  key?: CameraKeyframe;
  // The eye its candidates were scored from, kept for a refit so the result does not depend on when the HUD changed (Codex on #158).
  eye: THREE.Vector3;
}

/** What shotReport measures (dev only). */
type HudGeom = { top: number; right: number; bottom: number; left: number; cover: number | null };

export interface ShotReport {
  interior: boolean;
  entity: string | null;
  label: boolean;
  satInFrame: boolean;
  agentLabel: boolean;
  pair: { row: string; satInFrame: boolean; badgeInFrame: boolean | null; endInFrame: boolean; agentLabel: boolean; proxyInFrame: boolean | null } | null;
  /** The HUD geometry the last interior shot was fitted to, and now (#158 case 2): insets and the Lens' top. */
  geom: { fit: HudGeom | null; now: HudGeom };
  /** The last interior fit: 'fit', or 'none' when no interior shot fits and the caller fell back (Codex on #158). */
  interiorFit: 'fit' | 'none' | null;
  /**
   * What the last HUD refit of this row's shot did (Codex on #166): 'interior' moved to another interior
   * shot, 'exterior' took the outside fallback because none fits any more; null when none changed it.
   */
  refit: 'interior' | 'exterior' | null;
  /**
   * A drawn stand-in and its destination's label (#158), null when none: the whole badge and icon in
   * the free area, the label placed in it clear of the badge, the slot it took (label.ts SLOTS), and
   * the held agent caption, which skips collisions, clear of both.
   */
  standIn: {
    entity: string | null;
    badgeInFrame: boolean;
    label: boolean;
    labelClear: boolean;
    slot: number | null;
    captionClear: boolean;
    /** The boxes compared, in pixels: to tell a badge clash from a caption clash. */
    rects: { badge: Rect | null; label: Rect | null; caption: Rect | null };
  } | null;
}

export class GraphScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  // Drawn after the bloom pass so text stays crisp instead of glowing.
  private labelScene = new THREE.Scene();
  private labels = new Labels();
  private live = new LiveLayer(this.labels);
  private liveData: LiveBySite | null = null;
  /** Entities the listed agent rows fetch: kept at full detail from outside (#82). */
  private agentKeys = new Set<string>();
  /** New agent fetches flash their target (#80): queue and country border lines. */
  private flashes = new FlashQueue();
  private flashLines = new Map<string, {
    line: LineSegments2;
    segs: number[];
    mat: LineMaterial;
    positions: Float32Array;
    buffer: THREE.InterleavedBuffer;
    lastEye: THREE.Vector3;
    /** The flash start the sound cue last played for (#170): one cue per flash, once it is first drawn. */
    cuedAt: number | null;
  }>();
  /** Topics a flash showed last frame: repainted once their flash is gone. */
  private flashTopics = new Set<string>();
  private flashDots = new Map<string, THREE.Sprite>();
  private flashDotTex: THREE.CanvasTexture | null = null;
  private flashGroup = new THREE.Group();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private bloom: BloomComposerResult;
  private views = new Map<string, NodeView>();
  private layouts: Record<'graph' | 'system', Map<string, Vec3>>;
  /** Places at their true geographic directions, before the boxes are lifted clear of the wheel. */
  private geo = new Map<string, Vec3>();
  private articles: ArticleLayer;
  private postsByKey = new Map<string, GraphPost>();
  /** Whether the snapshot carries AI fetch weights; without them cylinders keep height = width. */
  private hasAi = false;
  /** AI fetch weight stretched over its class's own range, 0..1 (see applyStyle). */
  private aiSpan = new Map<string, number>();
  /** Entities an agent fetched in the live feed -> tier colour; their outline lights up. */
  private liveEntities = new Map<string, string>();
  /** Entities currently visited (bot entity hits, entities of articles read or fetched): they flicker. */
  private visited = new Set<string>();
  private lastT = 0;
  private lastLabels = 0;
  private narrow = false;
  private labelOn = new Set<string>();
  private linkLines!: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private tubes: { mesh: THREE.Mesh<THREE.TubeGeometry, THREE.MeshBasicMaterial>; key: string }[] = [];
  private fwd = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private tmpColor = new THREE.Color();
  private tmpColor2 = new THREE.Color();
  /** A flash's colour this frame: amber at its peak, the agent's colour as it settles (#88). */
  private flashTint = new THREE.Color();
  private touchAmber = new THREE.Color(TOUCH_COLOR);
  private tree: PlaceTree;
  private nodes: Map<string, GraphNode>;
  private atlas: Atlas | null = null;
  private ghost = new THREE.Group();
  private coastline: Coastline | null = null;
  private ghostFocus = new THREE.Group();
  private globeDetail = { value: 0 };
  /** The wheel's own detail: it fades with the globe's on the way out, then returns from afar (#88). */
  private wheelDetail = { value: 0 };
  /** Label keys of the wheel's family names, resized with distance. */
  private familyKeys: string[] = [];
  private photos: { tex: THREE.Texture; index: AtlasIndex } | null = null;
  // A blurred photo of the selection's best article, fading in over the sky.
  private photoSky!: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  /** The backdrop sphere behind everything; it, not scene.background, is what the night looks like. */
  private skyBall!: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  /** Background sphere, photo sky and stars; follows the camera (buildBackdrop). */
  private sky = new THREE.Group();
  /** Cloudy star fog in the sky group: it turns with the stars (#88, V3). */
  private skyFog = buildSkyFog();
  private photoSkyKey: string | null = null;
  private photoSkyTarget = 0;
  private links = new THREE.Group();
  private wheel = new THREE.Group();
  private wheelFx: WheelFx | null = null;
  /** Each topic's wheel sector, and this frame's amber weight per sector (#110). */
  private sectorOf = new Map<string, number>();
  private sectorTouch: number[] = [];
  /** What the wheel names at the camera's distance (#88). */
  private lod: WheelLod = 'inside';
  /** The outputs served, around the authors at the wheel's centre (#88). */
  private hub = buildHub();
  /** Two lights (#88): who arrived last colours the globe. */
  private visitor = new VisitorLight();
  private rim = rimGlow(DOME_R, '#FF9000');
  private rimColors = { reader: new THREE.Color('#FF9000'), agent: new THREE.Color(TIER_COLORS.training) };
  // Agent jade kept under the bloom threshold: long wheel lines that bloom veil the whole interior (V3).
  private wheelColors = { reader: new THREE.Color('#d4d4d4'), agent: new THREE.Color('#2A9C80') };
  /** Scene fog: the night, a touch of deep teal in the agents' light. */
  private fogColors = { reader: new THREE.Color('#101010'), agent: new THREE.Color('#060808') };
  /** The night behind the globe: near-black in the agents' light, for the mood image's contrast (V3). */
  private bgColors = { reader: new THREE.Color('#101010'), agent: new THREE.Color('#060808') };
  private fogMix = -1;
  /** The eased visitor light of this frame (0 readers, 1 agents). */
  private visitorMix = 0;
  private focusLinks = new THREE.Group();
  /** A selected portrait or emblem: its focus lines leave from coupling points on a ring, re-placed each frame (#88). */
  private focusFrom: { b: Box; targets: { kind: CouplingKind; to: Vec3 }[] } | null = null;
  // House orange on purpose: the ring belongs to a selection and its orange focus lines, not to an agent's touch.
  private couplingRing = buildCouplingRing('#FF9000');
  private focusCore: THREE.LineSegments | null = null;
  private focusGlow: LineSegments2 | null = null;
  /** Camera and portrait pose the focus lines were last laid out for; unchanged means no buffer upload. */
  private focusPose = new Float64Array(20).fill(NaN);
  private hotLines = new THREE.Group();
  private hotMats: LineMaterial[] = [];
  /** Footprints per site mode, computed on first use. */
  private fps = new Map<SiteMode, Map<string, Footprint>>();
  private system: ReturnType<typeof buildSystem>;
  private view: View = 'graph';
  private morph: { from: Map<string, Vec3>; t0: number; ms: number } | null = null;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private mode: SiteMode = 'both';
  private selected: string | null = null;
  private filter: Set<string> | null = null;
  private filterTop: string | null = null;
  private hovered: string | null = null;
  private flight: { from: CameraKeyframe; to: CameraKeyframe; t0: number; ms: number; owner: CameraOwner; path: PathPolicy; done: (r: FlightResult) => void } | null = null;
  // Home cameras fitted to the HUD's free rectangle; HOMES stays the unfitted reference.
  private homes: Record<View, CameraKeyframe> = { system: HOMES.system, graph: HOMES.graph };
  private insets = { top: 0, right: 0, bottom: 0, left: 0 };
  // True until the user orbits away from home; only then may a reframe move the camera.
  private atHome = true;
  private frame = 0;
  // Pauses while the tab is hidden, so time-based animations resume where they were (#163).
  private clock = new SceneClock();
  // Unattended pacing (#163): the last input anywhere on the page, and the last frame drawn.
  private inputAt = performance.now();
  private drawnAt = 0;
  private hiddenAt: number | null = null;
  private disposed = false;
  private downAt = { x: 0, y: 0 };
  // The How it works stack turns by the camera's own auto-rotate (so labels and
  // picking stay attached): paused while pressed, hovering or selected, and for
  // SPIN_IDLE_MS after the last touch; never under reduced motion. `matches` is
  // live, so a change of the preference applies at once.
  private pressed = false;
  /**
   * Slow motion while nothing flies: 'pair' circles a followed live pair;
   * 'tour' turns a little about the vertical through a tour stop's target,
   * toward the next stop. Any flight, selection or touch ends it.
   */
  private drift: { kind: 'pair' } | { kind: 'tour'; sign: number; t0: number; applied: number } | null = null;
  /** The guided tour owns the camera: no system spin, no live follow. */
  private touring = false;
  private touchedAt = 0;
  /** The follow shot that shows an agent's stand-in: its eye distance and when it was set (#82). */
  private proxyShot: { eyeR: number; at: number } | null = null;
  /** The entity a drawn stand-in fetches (#158): its label shows, and moves clear of the badge, until the stand-in is gone. */
  private standInKey: string | null = null;
  /** The live shot that shows an agent's entity from inside (#135): its label is held on until the viewer moves on. */
  private interiorShot: InteriorShot | null = null;
  private fitGeom: HudGeom | null = null;
  private interiorFitResult: 'fit' | 'none' | null = null;
  private refitResult: 'interior' | 'exterior' | null = null;
  private followStoppedAt = -Infinity;
  /** The last live row flown to, for shotReport (dev only). */
  private pairReport: { row: string } | null = null;
  /** An outside agent article shot being flown to (#158): refitted if the HUD's free area changes mid-flight. */
  /** The live agent shot a HUD change may refit (#158): its row, target, owner, flight sequence and start; a stand-in or an interior shot. */
  private agentShot: { row: string; key: CameraKeyframe; owner: CameraOwner; seq: number; at: number; eye: THREE.Vector3; standIn?: THREE.Vector3; interior?: boolean } | null = null;
  /**
   * The caption of the agent a live row's flight shows, held like an interior shot's
   * (Codex on #157): outside, agent captions are otherwise hidden (#88), so an article
   * fetch framed from outside would show the satellite unnamed.
   */
  private pairCaption: { key: string; row: string; at: number } | null = null;
  /** Top edge (viewport px) of a pop-up over the globe's lower part, such as the Lens; interior shots stay above it. */
  private coverTop: number | null = null;
  /** Bumped by every flight, by Follow off and by a tour: a pending dive (#135) that sees it change gives up. */
  private shotSeq = 0;
  private lastTick = 0;
  private reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  private graph: Graph;
  private container: HTMLElement;
  private cb: SceneCallbacks;

  constructor(container: HTMLElement, graph: Graph, cb: SceneCallbacks) {
    this.container = container;
    this.graph = graph;
    this.cb = cb;
    const { clientWidth: w, clientHeight: h } = container;
    this.narrow = w < 768 || h <= 520;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(pixelRatioFor(w, h, window.devicePixelRatio));
    this.renderer.setSize(w, h);
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(55, w / h, 0.1, 2000);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.setCamera(HOMES.graph);
    this.controls.enableDamping = true;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = GRAPH_SPIN;
    this.controls.minDistance = 0.5;
    this.controls.maxDistance = 260;
    this.controls.addEventListener('start', () => {
      // The user takes the camera: any flight in progress ends here, settled as cancelled.
      this.cancelFlight();
      this.drift = null;
      this.controls.autoRotate = false;
      this.atHome = false;
      this.touchedAt = performance.now();
    });
    this.controls.addEventListener('end', () => (this.touchedAt = performance.now())); // wheel zoom has no pointer events

    this.scene.background = new THREE.Color('#101010');
    this.scene.fog = new THREE.FogExp2('#101010', 0.003);
    this.scene.add(new THREE.AmbientLight('#ffffff', 0.6));
    const sun = new THREE.DirectionalLight('#ffffff', 1.0);
    sun.position.set(40, 80, 30);
    this.scene.add(sun);
    // A second light below the horizon: seen from slightly above, the cylinder walls
    // catch its reflection too, not only when looking up from underneath.
    const under = new THREE.DirectionalLight('#ffffff', 1.3);
    under.position.set(-40, -14, -28); // ~16 deg below: mirrors a camera ~16 deg above
    this.scene.add(under);

    this.bloom = createBloomComposer(this.renderer, this.scene, this.camera, { strength: 1.3, radius: 0.65, threshold: 0.62 });
    this.bloom.updateSize(w, h);

    this.tree = placeTree(graph);
    this.nodes = new Map(graph.nodes.map((n) => [n.key, n]));
    // Places keep their true geographic directions; articles are dots at the place they are about.
    const geo = domeLayout(graph);
    this.articles = buildArticleLayer(graph, geo, this.nodes, this.tree);
    // Topics and companies hang over where they are over-represented, judged
    // on both blogs; companies with a known headquarters move there once it loads.
    const globe = this.spread(topicsOverHotspots(graph, geo, this.footprintsFor('both'), ['organizations']));
    // Topics have no latitude: they sit on the wheel in the middle instead.
    const wheel = topicWheelLayout(graph);
    wheel.pos.forEach((p, k) => globe.set(k, p));
    // Place boxes near the wheel's plane hang clear of it; their true directions stay in geo.
    this.geo = geo;
    for (const n of graph.nodes) if (n.class === 'places' && globe.has(n.key)) globe.set(n.key, clearWheel(globe.get(n.key)!));
    this.layouts = {
      graph: globe,
      system: miniGlobePositions(globe),
    };
    graph.posts.forEach((p) => this.postsByKey.set(postKey(p), p));

    this.buildBackdrop();
    this.buildNodes();
    this.buildLinks();
    this.buildWheel(wheel.sectors);
    this.system =buildSystem(graph, graph.system ?? null, DOME_R);
    // The mini globe wears the globe view's article shell, at the same scale and turn.
    const shell = this.articles.mini();
    shell.scale.setScalar(MINI);
    shell.rotation.y = Math.PI;
    shell.position.y = CUBE_Y;
    this.system.group.add(shell);
    this.system.labels.forEach((l, i) => this.labels.set(`sys-label:${i}`, l.text, l.pos, l.priority, { px: l.px, color: l.color, views: ['system'], always: true }));
    this.articles.group.add(this.ghost, this.ghostFocus, this.flashGroup, this.rim);
    this.scene.add(this.articles.group, this.links, this.wheel, this.focusLinks, this.couplingRing.group, this.hotLines, this.system.group, this.live.group);
    this.labelScene.add(this.labels.group);
    this.showViewDecor();
    this.applyStyle();
    void this.loadImages();
    void this.loadHeadquarters();

    const el = this.renderer.domElement;
    el.addEventListener('pointermove', this.onPointerMove);
    el.addEventListener('pointerdown', this.onPointerDown);
    el.addEventListener('pointerup', this.onPointerUp);
    el.addEventListener('pointercancel', this.onPointerRelease);
    el.addEventListener('pointerleave', this.onPointerLeave);
    window.addEventListener('resize', this.onResize);
    for (const type of INPUT_EVENTS) window.addEventListener(type, this.onInput, { passive: true, capture: true });
    document.addEventListener('visibilitychange', this.onVisibility);
    this.loop();
  }

  /** Any input on the page, HUD included, brings back the full frame rate. */
  private onInput = () => {
    this.inputAt = performance.now();
  };

  /**
   * Hidden: stop the loop and the clock. Shown: one loop again, the clock where it stopped, and a
   * running flight or morph shifted by the gap, so neither ends in a jump (#163).
   */
  private onVisibility = () => {
    if (document.hidden) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.clock.pause();
      this.hiddenAt ??= performance.now();
      return;
    }
    if (this.disposed) return;
    this.clock.resume();
    // Each by the hidden time it lived through: a live feed can start a flight while hidden, and
    // shifting that one by the whole gap put its start in the future (Codex on #197).
    const from = this.hiddenAt;
    this.hiddenAt = null;
    if (from !== null) {
      const now = performance.now();
      if (this.flight) this.flight.t0 += hiddenShift(this.flight.t0, from, now);
      if (this.morph) this.morph.t0 += hiddenShift(this.morph.t0, from, now);
    }
    this.inputAt = performance.now();
    if (!this.frame) this.frame = requestAnimationFrame(this.loop);
  };

  // ---------- construction ----------

  /**
   * The sky (#40): background sphere, photo sky and stars, centred on the eye
   * every frame (loop), so they stay 520-600 from the camera however far the
   * HUD refit pulls it back, and no star can sit between the camera and the globe.
   */
  private buildBackdrop() {
    this.skyBall = new THREE.Mesh(
      new THREE.SphereGeometry(600, 48, 48),
      new THREE.MeshBasicMaterial({ side: THREE.BackSide, color: '#101010', fog: false }),
    );
    this.sky.add(this.skyBall);
    this.photoSky = new THREE.Mesh(
      new THREE.SphereGeometry(590, 48, 48),
      new THREE.MeshBasicMaterial({ side: THREE.BackSide, transparent: true, opacity: 0, depthWrite: false, fog: false, color: '#6f7a8c' }),
    );
    this.photoSky.renderOrder = -2;
    this.sky.add(this.photoSky, this.skyFog.mesh);
    // Stars: a thin shell just inside the photo sky, fixed pixel size. They draw
    // first in the transparent pass (-3, before the land and the photo sky at -2
    // and the article dots at -1) and write no depth, so every globe layer
    // blends over them.
    const stars = new Float32Array(1500 * 3);
    for (let i = 0; i < stars.length; i += 3) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(520 + Math.random() * 60);
      stars.set([v.x, v.y, v.z], i);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(stars, 3));
    const points = new THREE.Points(g, new THREE.PointsMaterial({ color: '#cfcfcf', size: 1.4, sizeAttenuation: false, transparent: true, opacity: 0.5, depthWrite: false, fog: false }));
    points.renderOrder = -3;
    this.sky.add(points);
    this.scene.add(this.sky);
  }

  private makeBox(node: GraphNode, box: THREE.CylinderGeometry, edges: THREE.EdgesGeometry, halo: THREE.Texture, base: Vec3, hit: THREE.CylinderGeometry): Box {
    const color = GHOST.clone(); // every entity starts as a ghost; applyStyle and the spotlight colour it
    const mesh = new THREE.Mesh(box, new THREE.MeshStandardMaterial({ color, emissive: color, transparent: true, depthWrite: false, metalness: 0.1, roughness: GHOST_ROUGH }));
    mesh.userData.key = node.key;
    pickCapped(mesh, hit); // the column is open at the top; picking still needs its lid
    const outline = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color, transparent: true }));
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    const face = node.class === 'people' ? makePortrait(node.id) : undefined;
    const detail = { value: 1 };
    withDetailFade(mesh.material, detail, 0.045);
    withDetailFade(outline.material, detail, 0.08);
    withDetailFade(glow.material, detail, 0.01, 0.15);
    withLightColumn(mesh.material, { along: 'uv', grain: 2 });
    withLightColumn(outline.material, { along: 'unit', grain: 2 });
    const sat = { value: 0 };
    if (face) withDetailFade(face.material, detail, 0.08, 0.45, sat);
    this.scene.add(mesh, outline, glow, ...(face ? [face] : []));
    const lit = { color: new THREE.Color(), emissive: 0, fill: 0, line: 0, face: 0, faceTint: new THREE.Color(), ghostFill: 0, ghostLine: 0, ghostFace: 0, haloOn: false, haloOp: 0 };
    return { mesh, outline, halo: glow, face, base: { ...base }, size: 1, height: 1, detail, sat, lift: 0, lit, spot: 0, flick: 0, drawn: -1, hold: 0, labelled: false, labelPriority: 0 };
  }

  private buildNodes() {
    // Entities are cylinders: width = articles, height = AI fetches (#394). Since #88 they are
    // light columns: tapered, open at the top, fading upward (lightColumn.ts).
    const box = new THREE.CylinderGeometry(0.32, 0.5, 1, 24, 1, true);
    const hit = new THREE.CylinderGeometry(0.32, 0.5, 1, 24);
    const edges = new THREE.EdgesGeometry(box, 30);
    this.hasAi = this.graph.nodes.some((n) => Object.values(n.sites).some((s) => s?.ai !== undefined));
    const halo = haloTexture();
    for (const node of this.graph.nodes) {
      const base = this.layouts.graph.get(node.key)!;
      const main = this.makeBox(node, box, edges, halo, base, hit);
      this.views.set(node.key, { key: node.key, node, pickable: true, quiet: false, eclipsed: false, ...main });
      this.place(main);
    }
  }

  private place(b: Box) {
    b.mesh.position.set(b.base.x, b.base.y + b.lift, b.base.z);
    b.outline.position.copy(b.mesh.position);
    b.halo.position.copy(b.mesh.position);
    b.face?.position.copy(b.mesh.position);
  }

  private buildLinks() {
    const pos = this.layouts.graph;
    const segs: number[] = [];
    for (const e of this.graph.edges) {
      const a = pos.get(e.from);
      const b = pos.get(e.to);
      if (a && b && e.rel === 'parent') segs.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3));
    this.linkLines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#989898', transparent: true, opacity: 0.25 }));
    this.linkLines.visible = false; // links only with intent: a selection or a filter
    this.links.add(this.linkLines);
    withDetailFade(this.linkLines.material, this.globeDetail, 0.06);

    // A trip is drawn as the route itself, stop by stop in itinerary order.
    for (const node of this.graph.nodes) {
      if (!node.route?.length) continue;
      const pts = [node.key, ...node.route].map((k) => pos.get(k)).filter(Boolean).map((p) => new THREE.Vector3(p!.x, p!.y, p!.z));
      if (pts.length < 2) continue;
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 160, 0.16, 6, false),
        new THREE.MeshBasicMaterial({ color: GHOST_COLOR, transparent: true, opacity: 0.1 }), // lit per frame, with its trip
      );
      this.tubes.push({ mesh: tube, key: node.key });
      tube.material.depthWrite = false;
      withDetailFade(tube.material, this.globeDetail, 0.06);
      this.links.add(tube);
    }
  }

  /** The topic wheel's rings, spokes, ticks and family labels; built once. */
  private buildWheel(sectors: WheelSector[]) {
    const R = WHEEL_R + 1;
    const circle = (r: number, n = 128) => {
      const s: number[] = [];
      for (let i = 0; i < n; i++) {
        const a = wheelPoint((2 * Math.PI * i) / n, r);
        const b = wheelPoint((2 * Math.PI * (i + 1)) / n, r);
        s.push(a.x, 0, a.z, b.x, 0, b.z);
      }
      return s;
    };
    const radial = (a: number, r0: number, r1: number) => {
      const p = wheelPoint(a, r0);
      const q = wheelPoint(a, r1);
      return [p.x, 0, p.z, q.x, 0, q.z];
    };
    const add = (segs: number[], opacity: number) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3));
      // Light grey and additive: just bright enough to catch a little bloom.
      const mat = new THREE.LineBasicMaterial({ color: '#d4d4d4', transparent: true, depthWrite: false, opacity, blending: THREE.AdditiveBlending });
      withDetailFade(mat, this.wheelDetail, 0.05);
      this.wheel.add(new THREE.LineSegments(g, mat));
    };
    add(circle(R), 0.9);
    // The article scale as a flat disc of fading bands instead of rings: each step of
    // each decade (1-2, 2-3 ... 9-10) fades in towards its end, the decades more
    // strongly, and the whole disc brightens towards the rim (more articles). The bands
    // narrow towards every decade's end, like log paper. Decades are labelled.
    this.wheel.add(articleDisc(WHEEL_R0, articleRadius(WHEEL_MAX), WHEEL_MAX, this.wheelDetail));
    for (let d = 1; d <= WHEEL_MAX; d *= 10)
      this.labels.set(`wheel-scale:${d}`, d === WHEEL_MAX ? `${d} articles` : `${d}`, { ...wheelPoint(0, articleRadius(d)), y: 0.3 }, 2400, { px: 10, color: '#9D9C9A', views: ['graph'] });
    add(sectors.flatMap((s) => radial(s.from - 0.03, WHEEL_R0, R)), 0.55);
    // V2 (#88): fog sectors, rim band, dashed ring and one rim tick per tagged place.
    this.wheelFx = buildWheelFx(sectors, familyStats(this.graph, sectors), WHEEL_R0, R, this.wheelDetail);
    this.wheel.add(this.wheelFx.group, this.hub.group);
    this.familyKeys = sectors.map((s) => `wheel:${s.name}`);
    this.sectorOf = new Map(sectors.flatMap((s, i) => s.keys.map((k): [string, number] => [k, i])));
    this.sectorTouch = sectors.map(() => 0);
    for (const s of sectors) {
      this.labels.set(`wheel:${s.name}`, s.name.toUpperCase(), { ...wheelPoint(s.mid, WHEEL_R + 4), y: 0.6 }, 2500, { px: FAMILY_PX[0], color: '#BDBDBD', views: ['graph'], nudge: true, pivot: WHEEL_CENTRE });
    }
  }

  // ---------- styling ----------

  setMode(mode: SiteMode) {
    this.mode = mode;
    this.articles.setMode(mode);
    this.applyStyle();
    this.refreshFocus();
    this.refreshLive();
  }

  /** The most recent visitor (#88, #107): the globe takes its light at once and keeps it until a different one arrives. */
  showVisitor(visitor: Visitor) {
    this.visitor.show(visitor);
  }

  /** Whose light the globe is in, or turning to (#107). */
  get visitorLight(): Visitor {
    return this.visitor.target === 1 ? 'agent' : 'reader';
  }

  /** Per frame: ease the visitor light and apply it to the rim, the land, the bars and the wheel. */
  private applyVisitorLight(dt: number) {
    // Gated on the feed itself, not on live.group.visible (that follows the view): live off means readers' light.
    const m = this.visitor.step(dt, this.reduced.matches) * (this.view === 'graph' && this.liveData ? 1 : 0);
    this.visitorMix = m;
    const u = this.rim.material.uniforms;
    u.uColor.value.copy(this.rimColors.reader).lerp(this.rimColors.agent, m);
    // Both lights: a thin, bright edge, nothing over the face of the globe, so the grey land dots read (V3, #110).
    // Jade reads darker than orange under additive blending, so it gets the stronger edge.
    u.uA.value = RIM_A.reader + (RIM_A.agent - RIM_A.reader) * m;
    u.uPow.value = RIM_POW;
    this.articles.setVisitorMix(m);
    // The fog layers over the canvas (App's .fog) read --visitor; write it only when it moves.
    if (Math.abs(m - this.fogMix) > 0.002 || (m !== this.fogMix && (m === 0 || m === 1))) {
      this.fogMix = m;
      this.container.parentElement?.style.setProperty('--visitor', m.toFixed(3));
      (this.scene.fog as THREE.FogExp2).color.copy(this.fogColors.reader).lerp(this.fogColors.agent, m);
      (this.scene.background as THREE.Color).copy(this.bgColors.reader).lerp(this.bgColors.agent, m);
      this.skyBall.material.color.copy(this.bgColors.reader).lerp(this.bgColors.agent, m);
    }
    this.wheel.traverse((c) => {
      if (c instanceof THREE.LineSegments) (c.material as THREE.LineBasicMaterial).color.copy(this.wheelColors.reader).lerp(this.wheelColors.agent, m);
    });
    this.wheelFx?.set(m, this.reduced.matches ? 0 : this.clock.elapsed());
    this.skyFog.set(m);
    this.hub.tick(this.camera, m, this.clock.elapsed(), this.reduced.matches);
    for (const k of SERVED_KEYS) {
      const at = this.hub.labelAt(k);
      if (at) this.labels.move(`hub:${k}`, at);
    }
  }

  /** What was served in the live window for the blog filter `scope` (null: Live off); the hub rises and flushes with it. */
  setServed(served: Served | null, scope?: string) {
    this.hub.setServed(served, this.clock.elapsed(), scope);
    for (const k of SERVED_KEYS) {
      const at = this.hub.labelAt(k);
      this.labels.set(`hub:${k}`, served && at ? `${k} · ${servedText(k, served[k])}` : null, at ?? { x: 0, y: 0, z: 0 }, 2300, { px: 11, color: '#BDBDBD', views: ['graph'] });
    }
  }

  setLive(data: LiveBySite | null) {
    if (!data) this.visitor.reset(); // a new live session starts in the readers' light
    this.liveData = data;
    this.refreshLive();
  }

  /**
   * Agent fetches new since the last poll flash their target (#80): a topic its
   * cylinder, a place its country's border. The first poll counts every fetch
   * as new; the queue staggers them. Targets no fetch points at any more go.
   * Runs on every poll and blog switch: a row the switch brings into the panel flashes.
   */
  private queueFlashes() {
    const rows: FlashRow[] = [];
    // Exactly the rows the AI agents panel lists, by the same selector: no flash without a row (#83).
    for (const { id, site, bot: b } of listedFetches(this.liveData, this.mode, fetchResolver(this.postsByKey, this.nodes))) {
      if (b.kind !== 'entity' || !b.entity) continue;
      const target = this.flashTarget(b.entity);
      // A border takes the operator's brand colour; a topic keeps the tier colour of the agent markers.
      const color = (target?.[1] === 'country' && brandColor(b.bot)) || TIER_COLORS[tierOf(b.bot)];
      if (target) rows.push({ id, key: target[0], kind: target[1], color, site, age: b.seconds_ago });
    }
    this.flashes.sync(rows);
  }

  /** What an agent fetch of `entity` flashes: a topic itself, a place its country's border; null for anything else. */
  private flashTarget(entity: string): [string, FlashKind] | null {
    const node = this.nodes.get(entity);
    if (node?.class === 'topics') return [entity, 'topic'];
    const country = node?.class === 'places' ? ancestorOfType(this.tree, this.nodes, entity, 'Country') : null;
    return country ? [country, 'country'] : null;
  }

  /** A flight to a live row's pair ended: an agent's target flashes now, in front of the camera (#85). */
  private flashOnLanding(row: string, result: FlightResult) {
    const entity = this.live.pathOf(row)?.entity;
    const target = entity ? this.flashTarget(entity) : null;
    flashOnArrival(this.flashes, target?.[0] ?? null, result, this.clock.elapsed());
  }

  /**
   * Per frame: start queued flashes and draw them, in the globe view only. A
   * topic flashes from anywhere, its wheel sector with it (#110); a country
   * border sits on the skin, so it waits until the camera is outside.
   */
  private drawFlashes(t: number) {
    const outside = this.camera.position.length() > DOME_R;
    const on = this.view === 'graph' && this.live.group.visible;
    if (on) this.flashes.update(t, (f) => outside || f.kind === 'topic');
    const shown = new Set<string>();
    this.sectorTouch.fill(0);
    for (const f of this.flashes.flashes.values()) {
      const color = this.mode === 'both' ? f.color : f.siteColors.get(this.mode);
      if (!on || f.start === null || !color || (f.kind === 'country' && !outside)) continue;
      const e = f.kind === 'country' ? borderEnvelope(t - f.start) : envelope(t - f.start, this.reduced.matches);
      const touch = f.kind === 'country' ? touchTint(e, BORDER_TINT_FLOOR) : touchAt(t - f.start, this.reduced.matches);
      const tint = this.flashTint.set(color).lerp(this.touchAmber, touch);
      const sector = f.kind === 'topic' ? this.sectorOf.get(f.key) : undefined;
      if (sector !== undefined) this.sectorTouch[sector] = Math.max(this.sectorTouch[sector], sectorTouchAt(t - (f.sectorStart ?? f.start), this.reduced.matches));
      shown.add(f.key);
      if (f.kind === 'country') {
        let fl = this.flashLines.get(f.key);
        const feat = this.atlas?.byNode.get(f.key);
        if (!fl && feat) {
          const segs: number[] = [];
          borderSegments(feat.geometry, segs);
          if (!segs.length) continue;
          const { clientWidth: w, clientHeight: h } = this.container;
          // Thin and additive: the bright core crosses the bloom threshold at the peak and the glow shrinks away with the fade.
          const mat = new LineMaterial({ color, linewidth: BORDER_PX, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
          mat.resolution.set(w, h);
          const positions = new Float32Array(segs);
          // Allocate once, with bounds that cover the full border. Only the
          // instances in the visible prefix are drawn.
          const geometry = new LineSegmentsGeometry().setPositions(positions);
          const buffer = (geometry.getAttribute('instanceStart') as THREE.InterleavedBufferAttribute).data;
          buffer.setUsage(THREE.DynamicDrawUsage);
          fl = { line: new LineSegments2(geometry, mat), segs, mat, positions, buffer, lastEye: new THREE.Vector3(), cuedAt: null };
          this.flashLines.set(f.key, fl);
          this.flashGroup.add(fl.line);
        }
        if (fl) {
          // Camera motion changes which segments face the eye. Reuse the
          // instance buffer and upload only when the visible prefix changes.
          const eye = this.camera.position;
          if (!fl.lastEye.equals(eye)) {
            fl.lastEye.copy(eye);
            const { segs, positions, line, buffer } = fl;
            const r2 = GHOST_R * GHOST_R;
            const facing = (i: number) => segs[i] * eye.x + segs[i + 1] * eye.y + segs[i + 2] * eye.z > r2;
            let count = 0;
            let changed = false;
            for (let i = 0; i < segs.length; i += 6) {
              if (!facing(i) || !facing(i + 3)) continue;
              for (let j = 0; j < 6; j++) {
                const value = Math.fround(segs[i + j]);
                if (positions[count] !== value) {
                  positions[count] = value;
                  changed = true;
                }
                count++;
              }
            }
            line.geometry.instanceCount = count / 6;
            if (changed) buffer.needsUpdate = true;
          }
          fl.mat.color.copy(tint).lerp(this.tmpColor.set(0xffffff), 0.35);
          fl.mat.opacity = BORDER_PEAK * e;
          fl.line.visible = e > 0.003 && fl.line.geometry.instanceCount > 0;
          // The sound plays when the border is first actually drawn (Codex on #174): not for a far-side
          // country with nothing facing the eye, but when the camera turns it into view.
          if (fl.line.visible && fl.cuedAt !== f.start) {
            fl.cuedAt = f.start;
            this.cb.onCue?.('country');
          }
        }
      } else {
        // The cylinder shows through the skin in amber, then settles faint in the agent's colour.
        const v = this.views.get(f.key);
        if (!v) continue;
        // Beside a selected company a topic keeps its ghost look: the end-of-flash cleanup restores it (#161).
        if (v.quiet) {
          shown.delete(f.key);
          continue;
        }
        this.flashTopics.add(f.key);
        v.detail.value = Math.max(v.detail.value, e);
        v.mesh.material.color.lerp(tint, Math.min(1, e * 1.5));
        // Compose with the unflashed opacity, so the descending envelope
        // can undo a previous peak even if spotlight paint has not run again.
        const { lit, drawn } = v;
        const fill = THREE.MathUtils.lerp(lit.ghostFill, lit.fill, drawn);
        const outline = this.liveEntities.has(v.key) ? 1 : THREE.MathUtils.lerp(lit.ghostLine, lit.line, drawn);
        v.mesh.material.opacity = Math.max(fill, 0.85 * e);
        v.outline.material.opacity = Math.max(outline, e);
        // Most topics are small and sit deep inside: a solid dot in the agent's
        // colour, drawn over the skin, carries the flash to the outside view.
        let dot = this.flashDots.get(f.key);
        if (!dot) {
          dot = new THREE.Sprite(new THREE.SpriteMaterial({ map: (this.flashDotTex ??= flashDotTexture()), transparent: true, depthTest: false, depthWrite: false, fog: false }));
          dot.renderOrder = 5;
          this.flashDots.set(f.key, dot);
          this.flashGroup.add(dot);
        }
        dot.position.copy(v.mesh.position);
        dot.scale.setScalar(Math.max(3, v.size * 2));
        dot.material.color.copy(tint);
        dot.material.opacity = e;
        dot.visible = outside && e > 0.003; // inside, the cylinder itself is in view
      }
    }
    this.wheelFx?.touch(this.sectorTouch);
    for (const [key, fl] of this.flashLines) {
      if (shown.has(key)) continue;
      fl.line.visible = false;
      if (!this.flashes.flashes.has(key)) {
        this.flashGroup.remove(fl.line);
        fl.line.geometry.dispose();
        fl.mat.dispose();
        this.flashLines.delete(key);
      }
    }
    // A topic whose flash ended gets its own styling back.
    for (const key of this.flashTopics) {
      if (shown.has(key)) continue;
      const v = this.views.get(key);
      if (v) this.paint(v, v.drawn);
      this.flashTopics.delete(key);
    }
    for (const [key, dot] of this.flashDots) {
      if (shown.has(key)) continue;
      dot.visible = false;
      if (!this.flashes.flashes.has(key)) {
        this.flashGroup.remove(dot);
        dot.material.dispose();
        this.flashDots.delete(key);
      }
    }
  }

  private refreshLive() {
    this.queueFlashes();
    this.agentKeys = agentTargets(listedFetches(this.liveData, this.mode, fetchResolver(this.postsByKey, this.nodes)));
    const data =this.liveData && this.mode !== 'both' ? { [this.mode]: this.liveData[this.mode] } : this.liveData;
    // Where the article is set, by the Swiss lens's rule (#186): its photo point, else its named
    // place, else its country's centroid; never its cartogram patch.
    const resolve = this.atlas ? destinationResolver(this.postsByKey, this.nodes, this.tree, this.atlas) : null;
    this.live.set(data, {
      atlas: this.atlas,
      tile: (site, id) => this.articles.at(`post:${site}:${id}`)?.clone() ?? null,
      destination: (site, id) => {
        const d = resolve?.(site, id);
        return d ? new THREE.Vector3(...domeDirection(d.lat, d.lon)).multiplyScalar(DOME_R * 1.015) : null;
      },
      entity: (key) => this.layouts.graph.get(key) ?? null,
      name: ({ site, post, entity }) => {
        if (post) {
          const p = this.postsByKey.get(`post:${site}:${post}`);
          return p ? this.titleOf(p) : null;
        }
        const n = entity ? this.nodes.get(entity) : undefined;
        return n ? labelFor(n, site) : null;
      },
    });
    this.liveEntities = new Map(this.live.entityHits);
    for (const k of this.visited) {
      const v = this.views.get(k);
      if (v) v.flick = 0;
    }
    this.visited = new Set(this.liveEntities.keys());
    const addPost = (site: string, id: number | null | undefined) => {
      for (const e of (id ? this.postsByKey.get(`post:${site}:${id}`)?.entities : undefined) ?? []) this.visited.add(e);
    };
    for (const [site, snap] of Object.entries(data ?? {})) {
      for (const r of snap?.readers ?? []) addPost(site, r.post);
      for (const b of snap?.bots ?? []) if (b.kind === 'post') addPost(site, b.post);
    }
    if (this.views.size) this.applyStyle();
  }

  /** How an article is named on the globe; the app swaps in real titles once they load. */
  titleOf: (post: GraphPost) => string = (p) => slugTitle(p.url);

  /** Re-label the live layer, e.g. after real titles loaded. */
  refreshLiveNames() {
    this.refreshLive();
  }

  /** Search: dim all but `keys`; `top` (what Enter would pick) also lights its articles. */
  setFilter(keys: Set<string> | null, top: string | null = null) {
    this.filter = keys;
    this.filterTop = top;
    this.applyStyle();
  }

  /**
   * A company mark's widest size on the globe, whatever the blog filter, so
   * spreadOrgs gives the same layout for each: styleBox's logo size at the
   * article count of both blogs together.
   */
  private orgDiameter = (key: string) => {
    const posts = statsFor(this.nodes.get(key)!, 'both')?.posts ?? 0;
    return Math.max(2.2, Math.min(0.7 + 0.32 * Math.sqrt(posts), 3.6) * 1.5);
  };

  /** Company marks parted (#161); pairs still overlapping are reported, so a denser snapshot is noticed. */
  private spread(pos: Map<string, Vec3>): Map<string, Vec3> {
    const out = spreadOrgs(this.graph, pos, this.orgDiameter);
    const left = orgOverlaps(this.graph, out, this.orgDiameter);
    if (left.length) console.warn('company marks still overlap:', left.map((p) => p.join(' / ')).join(', '));
    return out;
  }

  /** Flags, logos and the article photo atlas arrive after first paint; the scene works without them. */
  /** Companies move over their headquarters; one without stays on its footprint. */
  private async loadHeadquarters() {
    try {
      const hq: Record<string, Headquarters> = await fetch('identity/hq.json').then((r) => r.json());
      const before = this.layouts.graph;
      this.layouts.graph = this.spread(orgsOverHeadquarters(this.graph, this.layouts.graph, hq));
      if (this.view !== 'graph') return;
      this.refitSelection(before);
      if (this.morph) return;
      const from = new Map([...this.views.values()].map((v) => [v.key, { ...v.base }]));
      this.morph = { from, t0: performance.now(), ms: 1200 };
    } catch {
      // no headquarters file: companies keep their footprint position
    }
  }

  private async loadImages() {
    try {
      const credits: Record<string, { image: string; kind?: 'flag' | 'logo' | 'arms' }> = await fetch('identity/credits.json').then((r) => r.json());
      for (const v of this.views.values()) {
        const c = credits[v.key];
        if (!c || v.face) continue;
        const kind = c.kind ?? (v.node.type === 'Country' ? 'flag' : 'logo');
        v.face = makeEmblem(c.image, kind, entityColor(v.node));
        withDetailFade(v.face.material, v.detail, v.node.type === 'Country' ? 0.09 : 0.035, 0.45, v.sat);
        v.drawn = -1; // a new emblem was never painted: force its ghost look on the next frame
        v.face.position.copy(v.mesh.position);
        this.scene.add(v.face);
      }
      this.applyStyle();
    } catch (e) {
      console.warn('identity images:', e);
    }
    try {
      const index: AtlasIndex = await fetch('atlas/articles.json').then((r) => r.json());
      // The index names its own texture: a hashed file, so a cached old JPEG can never pair with a new index.
      const tex = await new THREE.TextureLoader().loadAsync(`atlas/${index.image ?? 'articles.jpg'}`);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      this.photos = { tex, index };
      this.applyStyle();
    } catch (e) {
      console.warn('photo atlas:', e);
    }
  }

  /** Fade the best lit article's photo, blurred, into the sky behind the globe. */
  private updatePhotoSky(lit: Set<string> | null) {
    const rank = { top10: 0, top25: 1, active: 2, seen: 3, none: 4 };
    const best = this.view === 'graph' && lit && this.photos
      ? [...lit]
          .map((k) => this.postsByKey.get(k)!)
          .filter((p) => p && this.photos!.index.index[postKey(p)])
          .sort((a, b) => rank[a.perf] - rank[b.perf] || b.id - a.id)[0]
      : undefined;
    // A hint of the place's mood, not a wallpaper: bright snow photos would wash the scene out.
    this.photoSkyTarget = best ? 0.14 : 0;
    if (!best || postKey(best) === this.photoSkyKey) return;
    this.photoSkyKey = postKey(best);
    const { index, tex } = this.photos!;
    const cell = index.index[this.photoSkyKey];
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.filter = 'blur(14px) saturate(1.2)';
    const sx = (cell % index.cols) * index.cell;
    const sy = Math.floor(cell / index.cols) * index.cell;
    ctx.drawImage(tex.image as CanvasImageSource, sx + 2, sy + 2, index.cell - 4, index.cell - 4, -40, -40, 592, 336);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    // Mirrored twice round the sphere: a single wrap leaves a hard seam where the photo's edges meet.
    map.wrapS = THREE.MirroredRepeatWrapping;
    map.repeat.x = 2;
    this.photoSky.material.map?.dispose();
    this.photoSky.material.map = map;
    this.photoSky.material.needsUpdate = true;
    // Turn the photo towards where the viewer is looking.
    const dir = new THREE.Vector3().subVectors(this.controls.target, this.camera.position);
    this.photoSky.rotation.y = Math.atan2(dir.x, dir.z) + Math.PI / 2;
  }

  /** The dotted land and the continents' contour, both on the true map. */
  setAtlas(atlas: Atlas) {
    this.atlas = atlas;
    clearAndDispose(this.ghost);
    this.articles.setAtlas(atlas);
    // Outside, a soft coastline keeps the continents readable when the agents' light hides the land dots (#236).
    // No country borders: only a selection or a flash outlines one.
    const coast: number[] = [];
    borderSegments(atlas.coast, coast);
    this.coastline = buildCoastline(coast, GHOST_R);
    this.ghost.add(this.coastline);
    this.system.setLand(atlas.features);
    this.refreshGhostFocus();
    this.refreshLive(); // readers are placed by country, which needs the atlas
  }

  /** The selection's country, traced in gold along its true border. */
  private refreshGhostFocus() {
    clearAndDispose(this.ghostFocus); // a new outline per selection: free the last one's buffers
    if (!this.atlas || !this.selected) return;
    const post = this.postsByKey.get(this.selected);
    const keys = post ? post.entities : [this.selected];
    const countries = new Set(keys.map((k) => ancestorOfType(this.tree, this.nodes, k, 'Country')).filter(Boolean) as string[]);
    const segs: number[] = [];
    for (const c of countries) {
      const f = this.atlas.byNode.get(c);
      if (f) borderSegments(f.geometry, segs);
    }
    if (!segs.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3));
    this.ghostFocus.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#FF9000', transparent: true, opacity: 0.95, depthWrite: false })));
  }

  /** The top search hit lights its articles, so it shows where it lives; all hits would flood the globe. */
  private filterPosts(): Set<string> | null {
    if (!this.filter || !this.filterTop) return null;
    const under = descendants(this.tree, this.filterTop);
    return new Set(postsFor(this.graph, this.mode).filter((p) => p.entities.some((e) => under.has(e))).map(postKey));
  }

  private footprintsFor(mode: SiteMode): Map<string, Footprint> {
    let fp = this.fps.get(mode);
    if (!fp) this.fps.set(mode, (fp = footprints(this.graph, postsFor(this.graph, mode))));
    return fp;
  }

  /** The selected topic's or company's footprint, for the lens; null for anything else. */
  private selectedFootprint(): Footprint | null {
    const n = this.selected ? this.nodes.get(this.selected) : undefined;
    if (!n || (n.class !== 'topics' && n.class !== 'organizations')) return null;
    return this.footprintsFor(this.mode).get(n.key) ?? null;
  }

  /**
   * A company selected before hq.json arrived (a ?select= link) was framed at its old spot:
   * move that shot to the new one, but only while it still owns the camera (Codex on #179).
   */
  private refitSelection(before: Map<string, Vec3>) {
    const s = this.selectShot;
    const a = s && before.get(s.entity);
    const b = s && this.layouts.graph.get(s.entity);
    const moved = !!a && !!b && Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > 1e-3;
    const now = { selected: this.selected, moved, touring: this.touring, flightTo: this.flight?.to ?? null, seq: this.shotSeq, touchedAt: this.touchedAt };
    const how = selectionRefit(s, now);
    const next = how && this.shotFor(s!.entity);
    if (!next) return;
    if (how === 'retarget') {
      const f = this.flight!;
      Object.assign(f, rebaseFlight(f, kf(this.camera.position.toArray(), this.controls.target.toArray()), next, performance.now(), true));
    } else {
      void this.flyTo(next, this.reduced.matches ? 1 : 1200, s!.owner);
      s!.seq = this.shotSeq;
    }
    s!.key = next;
  }
  private selectShot: SelectionShot | null = null;

  /** The selected company in the globe view, or null (#161). Articles, places and topics keep their own contextual look. */
  private soloOrg(): string | null {
    const n = this.selected ? this.nodes.get(this.selected) : undefined;
    return this.view === 'graph' && n?.class === 'organizations' && this.views.has(n.key) ? n.key : null;
  }

  /** The agent colour an entity's outline takes, if any: none in How it works, or beside a selected company (#161). */
  private liveTint(v: NodeView): string | undefined {
    return this.view === 'graph' && !v.quiet ? this.liveEntities.get(v.key) : undefined;
  }

  /**
   * Hide what covers the selected company on screen, so its logo neither shines through nor
   * takes the click (#161). Judged from where the camera is heading while it flies, so marks do
   * not pop in and out on the way, and from the camera itself once it is there or moved by hand.
   */
  private eclipse(solo: string | null) {
    const sel = solo ? this.views.get(solo) : undefined;
    const hidden = sel ? this.eclipsingNow(sel) : new Set<string>();
    this.eclipsed = hidden;
    for (const v of this.views.values()) {
      v.eclipsed = hidden.has(v.key);
      if (!v.eclipsed) continue;
      v.mesh.visible = v.outline.visible = v.halo.visible = false;
      if (v.face) v.face.visible = false;
      v.pickable = false;
      v.labelled = false;
      this.labels.set(v.key, null, this.anchor(v), v.labelPriority, {});
    }
  }
  private eclipsed = new Set<string>();
  private probe = new THREE.PerspectiveCamera();

  private eclipsingNow(sel: NodeView): Set<string> {
    const f = this.flight;
    const cam = f ? this.probe.copy(this.camera) : this.camera;
    if (f) {
      cam.position.set(f.to.position.x, f.to.position.y, f.to.position.z);
      cam.lookAt(f.to.target.x, f.to.target.y, f.to.target.z);
      cam.updateMatrixWorld();
    }
    const { clientWidth: w, clientHeight: h } = this.container;
    const right = this.tmpUp.setFromMatrixColumn(cam.matrixWorld, 0).normalize();
    const disc = (v: NodeView): Disc | null => {
      const at = v.face?.position ?? v.mesh.position;
      const c = this.tmpC.copy(at).project(cam);
      if (c.z > 1) return null; // behind the eye
      const r = v.face ? Math.max(v.face.scale.x, v.face.scale.y) / 2 : Math.max(v.size, v.height) / 2;
      const e = this.tmpE.copy(at).addScaledVector(right, r).project(cam);
      return { key: v.key, x: ((c.x + 1) / 2) * w, y: ((1 - c.y) / 2) * h, r: (Math.hypot(e.x - c.x, e.y - c.y) / 2) * w };
    };
    const me = disc(sel);
    if (!me) return new Set();
    const others: Disc[] = [];
    for (const v of this.views.values()) {
      const d = v === sel ? null : disc(v);
      if (d) others.push(d);
    }
    return eclipsing(me, others, this.eclipsed);
  }

  /** Per label tick: the camera moved, so what covers the selection may have changed. Restyle only on a change. */
  private checkEclipse() {
    const solo = this.soloOrg();
    const sel = solo ? this.views.get(solo) : undefined;
    const next = sel ? this.eclipsingNow(sel) : new Set<string>();
    if (next.size !== this.eclipsed.size || [...next].some((k) => !this.eclipsed.has(k))) this.applyStyle();
  }

  /** Entities and articles to keep lit for the current selection. */
  private highlight(sel = this.selected): { entities: Set<string>; posts: Set<string> } | null {
    if (!sel) return null;
    const post = this.postsByKey.get(sel);
    if (post) return { entities: new Set(post.entities), posts: new Set([sel]) };
    // A need lights its articles only: it is a search intent, not a place on the globe (#152).
    const need = needOf(sel);
    if (need) return { entities: new Set(), posts: new Set(postsForNeed(this.graph, this.mode, need).map(postKey)) };
    if (!this.views.has(sel)) return null;
    const entities = new Set([sel]);
    for (const e of this.graph.edges) {
      if (e.from === sel) entities.add(e.to);
      if (e.to === sel) entities.add(e.from);
    }
    const scoped = postsFor(this.graph, this.mode);
    for (const [k] of cooccurring(scoped, sel, 12)) entities.add(k);
    // A place owns the articles of everything inside it: Italy lights Tuscany's too.
    const under = descendants(this.tree, sel);
    return { entities, posts: new Set(scoped.filter((p) => p.entities.some((e) => under.has(e))).map(postKey)) };
  }

  private styleBox(b: Box, node: GraphNode, s: SiteStats | null, dim: boolean, maxSize: number) {
    const present = !!s;
    const orphan = !s || s.status === 'orphan';
    // Topics crowd the small wheel in the middle: a slimmer scale so they barely overlap.
    const topic = node.class === 'topics' && this.view === 'graph';
    b.size = !present ? 0.5 : topic ? Math.min(0.5 + 0.17 * Math.sqrt(s!.posts), 2) : Math.min(0.7 + 0.32 * Math.sqrt(s!.posts), maxSize);
    // Height is the AI fetch weight alone (log scale 0..1, never a count), on
    // its own scale (0.4..5 units), so a big
    // topic is not tall just for being big; no fetches = a flat disc.
    const ai = s?.ai ?? 0;
    // The weights bunch (all topics sit between 0.63 and 1), so a 0..1 map read as one
    // height: stretch the class's own range over the full height, linearly, so similar
    // weights keep similar heights and the most fetched stand tallest.
    const k = this.aiSpan.get(node.key) ?? 0;
    b.height = !this.hasAi || !present ? b.size : ai > 0 ? 0.3 + 6.2 * k : 0.2;
    // On the wheel, cylinders stand on the grid like bars instead of floating around it.
    b.lift = topic ? b.height / 2 : 0;
    this.place(b);
    scaleBox(b, 1);
    const L = b.lit;
    L.color.set(entityColor(node));
    // Authors sit on every article, so their tier says little; keep them from outshining the map.
    L.emissive = orphan ? 0 : GLOW[s!.perf] * (node.class === 'people' ? 0.45 : node.class === 'topics' ? 0.4 : 1); // topics stand apart on the wheel now (#28), but full glow still blooms neighbours together
    // Orphans are outlines only: in the ontology, no article yet.
    L.fill = b.face || orphan ? 0 : dim ? 0.07 : 0.85;
    L.line = b.face ? 0 : !present ? 0.1 : dim ? 0.08 : orphan ? 0.45 : 0.9;
    // Ghosts: the same shapes, nearly gone; orphans fainter still.
    L.ghostFill = Math.min(L.fill, GHOST_FILL);
    L.ghostLine = Math.min(L.line, orphan ? 0.12 : GHOST_LINE);
    const tier = present && !orphan && !dim && !b.face ? s!.perf : 'none';
    L.haloOn = (tier === 'top10' || tier === 'top25') && this.view !== 'system' && node.class !== 'topics';
    L.haloOp = tier === 'top10' ? 0.6 : 0.3;
    b.halo.scale.setScalar(b.size * (tier === 'top10' ? 3.4 : 2.4));
    if (b.face) {
      const person = node.class === 'people';
      const f = this.view === 'system' ? 1.3 : person ? 3.4 : Math.max(2.2, b.size * (node.type === 'Country' ? 1.05 : node.class === 'places' ? 1.25 : 1.5));
      b.face.scale.set(f * (b.face.userData.aspect ?? 1), f, 1);
      // Emblems stay a little see-through; an orphan's flag or logo fades like its outline would.
      // With one entity selected, every other flag, logo and face steps back,
      // so a crowded shot reads (#54).
      const other = !!this.selected && this.selected !== node.key;
      L.face = other ? 0.12 : this.soloOrg() === node.key ? 1 : dim || !present ? 0.2 : orphan ? 0.4 : person ? 1 : 0.7;
      L.faceTint.copy(person ? FACE_TINT.person : FACE_TINT.emblem);
      L.ghostFace = Math.min(L.face, GHOST_FACE);
    }
    return present;
  }

  private applyStyle() {
    // AI fetch weight -> 0..1 between the lowest and highest weight in each class.
    this.aiSpan.clear();
    const byClass = new Map<string, { key: string; ai: number }[]>();
    for (const n of this.graph.nodes) {
      const ai = statsFor(n, this.mode)?.ai ?? 0;
      if (ai > 0) (byClass.get(n.class) ?? byClass.set(n.class, []).get(n.class)!).push({ key: n.key, ai });
    }
    for (const list of byClass.values()) {
      const lo = Math.min(...list.map((e) => e.ai));
      const hi = Math.max(...list.map((e) => e.ai));
      for (const e of list) this.aiSpan.set(e.key, hi > lo ? (e.ai - lo) / (hi - lo) : 1);
    }
    const hl = this.highlight();
    const maxSize = this.view === 'system' ? 1.1 : 3.6;
    const ranked = [...this.graph.nodes].sort((a, b) => (statsFor(b, this.mode)?.posts ?? 0) - (statsFor(a, this.mode)?.posts ?? 0));
    const rank = new Map(ranked.map((n, i) => [n.key, i]));
    // Label tiers (see label.ts): the main countries and the most local topics read from afar.
    const topCountries = new Set(ranked.filter((n) => n.type === 'Country').slice(0, 8).map((n) => n.key));
    const topTopics = new Set(
      [...this.footprintsFor('both')]
        .filter(([k]) => this.nodes.get(k)?.class === 'topics')
        .sort((a, b) => b[1].concentration - a[1].concentration)
        .slice(0, 5)
        .map(([k]) => k),
    );
    const tierOf = (n: GraphNode) =>
      n.class === 'people' || topCountries.has(n.key) || topTopics.has(n.key) || (n.class === 'places' && n.depth === 0)
        ? 0
        : n.type === 'Country' || n.class === 'topics' || n.class === 'organizations'
          ? 1
          : 2;

    // A selected company is the only coloured entity (#161): the rest, its neighbours
    // included, paint as ghosts. Articles keep their own lit look as quieter context.
    const solo = this.soloOrg();
    for (const node of this.graph.nodes) {
      const v = this.views.get(node.key)!;
      v.quiet = !!solo && node.key !== solo;
      const dim = !!((hl && !hl.entities.has(node.key)) || (this.filter && !this.filter.has(node.key)));
      const s = statsFor(node, this.mode);
      // In "How it works" the mini globe is one object among the floors: its
      // article shell says enough, and 200 boxes inside it made the scene too busy.
      const noBox = this.view === 'system';
      const present = this.styleBox(v, node, s, dim, maxSize);
      v.pickable = (present || !dim) && !noBox;
      // A face replaces the box; an invisible box would still write depth and hide it.
      // An agent's fetch lights the outline up in its colour, even around a flag or logo.
      const fetched = this.liveTint(v);
      v.mesh.visible = !v.face && !noBox;
      v.outline.visible = (!v.face || !!fetched) && !noBox;
      if (v.face) v.face.visible = !noBox;
      // Selection, neighbours and search hits stay lit wherever they are; what they dim is a ghost.
      v.hold = hl?.entities.has(node.key) || this.filter?.has(node.key) ? 1 : dim ? -1 : 0;
      if (this.view !== 'graph') v.spot = 1; // How it works keeps its full look
      this.paint(v, Math.max(v.spot, v.flick));
      if (noBox) v.halo.visible = false;

      // Labels: every entity is a candidate; priority decides who survives the overlap cull.
      const orphan = !s || s.status === 'orphan';
      const bonus = node.class === 'people' ? 400 : node.class === 'trips' ? 300 : node.depth === 0 && node.class === 'places' ? 250 : 0;
      // A main country beats its continent: Europe hangs right in front of Switzerland.
      let priority = 1000 - (rank.get(node.key) ?? 999) + bonus + (topCountries.has(node.key) ? 300 : 0) - (orphan ? 800 : 0);
      if (this.filter?.has(node.key)) priority += 4000;
      if (hl?.entities.has(node.key)) priority += 5000;
      // The interior shot's entity, or the destination of a drawn stand-in (#158): shown, tier 0, the selection's priority.
      const focus = node.key === this.interiorShot?.entity || node.key === this.standInKey;
      if (node.key === this.selected || focus) priority += 20000;
      const showMain = this.view !== 'system' && (focus || (!(dim && !this.filter?.has(node.key)) && (present || this.filter?.has(node.key))));
      const onWheel = node.class === 'topics' && this.view === 'graph';
      // Close to the wheel a topic also names its article count (#88).
      // The held label of an interior shot names it too, whatever the distance, so framing measures its final width.
      const text = onWheel && (this.lod === 'close' || focus) && s ? `${labelFor(node, this.mode)} · ${s.posts}` : labelFor(node, this.mode);
      // The selection, its neighbours and search hits always read, whatever their tier.
      const tier = hl?.entities.has(node.key) || this.filter?.has(node.key) || focus ? 0 : tierOf(node);
      // The held label sits centred above its anchor, where frameAgentInterior made room for it: no nudge, no side placement.
      const wheelPlace = onWheel && !focus ? { nudge: true, pivot: WHEEL_CENTRE } : {};
      this.labels.set(node.key, showMain ? text : null, this.anchor(v), priority, { px: node.key === this.selected ? 18 : 14, tier, ...wheelPlace });
      v.labelled = !!showMain && !!text;
      v.labelPriority = priority;
    }
    this.eclipse(solo);
    this.refreshLabels();

    // The grey entity links appear only with intent; trip tubes colour with their trip (spotlight()).
    this.linkLines.visible = !!(hl || this.filter);
    this.linkLines.material.opacity = 0.07;
    // Articles filed inside the selection's own country patch light fully;
    // ones that merely mention it but were filed elsewhere stay dim amber.
    const home = this.selected && this.views.has(this.selected) ? ancestorOfType(this.tree, this.nodes, this.selected, 'Country') : null;
    const fp = this.selectedFootprint();
    this.paintArticles(hl?.posts ?? this.filterPosts(), home, fp ? liftByCountry(fp) : null);
    this.updatePhotoSky(hl?.posts ?? null);
  }

  /**
   * `lens` (a topic or company selected): country -> lift. Its articles light
   * by how over-represented it is in their country, and the rest of a hotspot
   * country's patch gets a faint wash, so the patch reads as a heat region.
   */
  private paintArticles(lit: Set<string> | null, home: string | null = null, lens: Map<string, number> | null = null) {
    const tmp = new THREE.Color();
    const v4 = (c: THREE.Color, a: number) => [c.r, c.g, c.b, a];
    // Kept under the bloom threshold: a place's lit dots sit close together and would burn into one blob.
    const crowd = !!lit && lit.size > 12;
    const gold = { rgba: v4(tmp.copy(GOLD).multiplyScalar(crowd ? 0.58 : 0.8), 1), size: crowd ? 1.35 : 1.7 };
    const dimAmber = { rgba: [0.55, 0.36, 0.12, 0.7], size: 1.1 };
    this.articles.paint((post) => {
      if (this.mode !== 'both' && post.site !== this.mode) return null;
      const key = postKey(post);
      const country = this.articles.countryOf(key);
      const lift = lens ? lens.get(country ?? '') ?? 0 : 0;
      const isLit = !!lit && lit.has(key);
      if (isLit && lens && lift < 1.5) return dimAmber; // tagged, but no more than the blog's usual share here
      if (isLit && lens) return gold;
      if (lit && lens && lift >= 1.5) return { rgba: [0.4, 0.25, 0.08, 0.5], size: 0.9 };
      if (isLit) return home && country !== home ? dimAmber : gold; // filed under another country: dim amber
      if (lit) return { rgba: v4(tmp.copy(SITE_TINT[post.site]).multiplyScalar(0.3), 0.35), size: 0.8 };
      return { rgba: v4(tmp.copy(SITE_TINT[post.site]).multiplyScalar(DOT_LIGHT[post.perf]), 0.95), size: DOT_SIZE[post.perf] };
    });
  }

  /**
   * Blend one entity between its ghost look and its lit look (`lit`, from styleBox).
   * Colours go into userData.base/emissive, which depthFade scales each frame.
   */
  private paint(v: NodeView, s: number) {
    const L = v.lit;
    v.drawn = s;
    const c = this.tmpColor.copy(GHOST).lerp(L.color, s);
    const m = v.mesh.material;
    setBase(m, c);
    ((m.userData.emissive ??= new THREE.Color()) as THREE.Color).copy(c);
    m.emissiveIntensity = L.emissive * s;
    // Glass like the How it works tiles once lit (#33): low roughness lets the
    // under-light's streak cross the bloom threshold; ghosts stay matte and calm.
    m.roughness = THREE.MathUtils.lerp(GHOST_ROUGH, LIT_ROUGH, s);
    m.opacity = THREE.MathUtils.lerp(L.ghostFill, L.fill, s);
    const o = v.outline.material;
    const fetched = this.liveTint(v);
    if (fetched) {
      // An agent's visit keeps the outline in its tier colour (breathing, see loop).
      setBase(o, this.tmpColor2.set(fetched));
      o.opacity = 1;
    } else {
      setBase(o, c);
      o.opacity = THREE.MathUtils.lerp(L.ghostLine, L.line, s);
    }
    v.halo.visible = L.haloOn && s > 0.5 && !v.eclipsed;
    setBase(v.halo.material, c);
    v.halo.material.opacity = L.haloOp * s;
    if (v.face) {
      setBase(v.face.material, this.tmpColor2.copy(GHOST).lerp(L.faceTint, s));
      v.face.material.opacity = THREE.MathUtils.lerp(L.ghostFace, L.face, s);
      v.sat.value = s; // flags and logos turn grey as ghosts, not just dimmer
    }
  }

  /** Globe view, per frame: ease every entity's spotlight towards the view axis, flicker visits, repaint what moved. */
  private spotlight(t: number) {
    const dt = Math.min(0.1, Math.max(0, t - this.lastT));
    this.lastT = t;
    if (this.view !== 'graph') return;
    const inside = this.camera.position.length() < DOME_R;
    const [inA, outA] = this.narrow ? SPOT.phone : SPOT.desk;
    const cosIn = Math.cos(THREE.MathUtils.degToRad(inA));
    const cosOut = Math.cos(THREE.MathUtils.degToRad(outA));
    const k = 1 - Math.exp(-dt / SPOT_EASE);
    this.camera.getWorldDirection(this.fwd);
    const eye = this.camera.position;
    for (const v of this.views.values()) {
      let target = 0;
      if (v.quiet) target = 0; // beside a selected company, even its neighbours stay grey (#161)
      else if (v.hold) target = v.hold > 0 ? 1 : 0;
      else if (inside) {
        // Aim at the rendered centre: a topic stands lift units above its wheel point.
        const d = this.tmp.set(v.base.x - eye.x, v.base.y + v.lift - eye.y, v.base.z - eye.z);
        const len = d.length();
        target = len < 1e-3 ? 1 : THREE.MathUtils.smoothstep(d.dot(this.fwd) / len, cosOut, cosIn);
      }
      v.spot += (target - v.spot) * k;
      if (Math.abs(target - v.spot) < 0.004) v.spot = target;
    }
    // Visits flash at full colour whatever the spotlight says, inside the globe only.
    const flick = this.live.group.visible && inside;
    for (const key of this.visited) {
      const v = this.views.get(key);
      if (v) v.flick = flick && !v.quiet ? visitPulse(t, hash(key), this.reduced.matches) : 0;
    }
    for (const v of this.views.values()) {
      const s = Math.max(v.spot, v.flick);
      if (Math.abs(s - v.drawn) > 0.01 || (s !== v.drawn && (s === 0 || s === 1))) this.paint(v, s);
    }
    // A trip's route takes its colour with the trip.
    for (const { mesh, key } of this.tubes) {
      const s = this.views.get(key)?.spot ?? 0;
      mesh.material.color.copy(GHOST).lerp(TRIP, s);
      mesh.material.opacity = THREE.MathUtils.lerp(0.1, 0.6, s);
    }
  }

  /**
   * Whisper: only lit entities (or the selection, its neighbours, search hits) may
   * carry a label. The 8 / 5 budget is spent in Labels.update, on labels that pass its
   * distance, viewport and overlap checks, so a rejected label never takes a slot.
   */
  private refreshLabels() {
    this.labelOn.clear();
    if (this.view !== 'graph') return;
    for (const v of this.views.values()) if (v.labelled && (v.hold > 0 || v.spot > LABEL_SPOT)) this.labelOn.add(v.key);
    if (this.interiorShot) this.labelOn.add(this.interiorShot.entity);
  }

  /** Labels.update budget: spotlight labels count towards the cap; overrides (hold) and non-entity labels never do. */
  private budgeted = (key: string) => this.view === 'graph' && key !== this.standInKey && (this.views.get(key)?.hold ?? 1) <= 0;

  /** Labels.update hook outside the globe: the wheel's family names, and the selected entity's name (Codex on #105). */
  private outsideHide = (key: string) => !key.startsWith('wheel:') && key !== this.selected && key !== this.standInKey;

  /** Labels.update hook: in the globe view an entity label shows only while it is in labelOn. */
  private hideLabel = (key: string) =>
    (this.view === 'graph' && this.views.has(key) && !this.labelOn.has(key) && key !== this.standInKey) || (key.startsWith('hub:') && this.hub.faded());

  /** Globe view: entities behind the photo band dim like the dome tiles, so the near side reads first. */
  private depthFade(range: { from: number; far: number } | null) {
    const fwd = this.camera.getWorldDirection(new THREE.Vector3());
    const at = new THREE.Vector3();
    // Outside: geography first. Countries regain colour before cantons/sights
    // as the camera approaches their own shell; other views retain full detail.
    const overview = this.view === 'graph'
      ? 1 - THREE.MathUtils.smoothstep(this.camera.position.length(), DOME_R * 0.9, DOME_R * 1.9)
      : 1;
    this.globeDetail.value = overview;
    this.wheelDetail.value = this.view === 'graph' ? Math.max(overview, wheelFar(this.camera.position.length(), DOME_R)) : 1;
    const tint = (m: THREE.Material & { color: THREE.Color }, f: number) => {
      m.color.copy((m.userData.base ??= m.color.clone()) as THREE.Color).multiplyScalar(f);
    };
    for (const v of this.views.values()) {
      for (const b of [v]) {
        const focus = this.selected === v.key || this.filter?.has(v.key) || (this.live.group.visible && this.agentKeys.has(v.key));
        const reach = v.node.class === 'places' && v.node.depth > 1 ? 55 : 90;
        const local = 1 - THREE.MathUtils.smoothstep(this.camera.position.distanceTo(b.mesh.position), reach * 0.45, reach);
        b.detail.value = this.view !== 'graph' || focus ? 1 : Math.min(overview, local);
        let f = 1;
        if (range && this.view === 'graph') {
          const depth = at.copy(b.mesh.position).sub(this.camera.position).dot(fwd);
          f = 1 - 0.7 * THREE.MathUtils.smoothstep(depth, range.from, range.far);
        }
        const m = b.mesh.material;
        tint(m, f);
        m.emissive.copy((m.userData.emissive ??= m.emissive.clone()) as THREE.Color).multiplyScalar(f);
        tint(b.outline.material, f);
        tint(b.halo.material, f);
        if (b.face) tint(b.face.material, f);
      }
    }
  }

  private anchor(b: Box): Vec3 {
    if (b.face) {
      // Above the portrait as seen on screen: along the camera's up, not world y, so a steep
      // view from above cannot push the name into its own face (Codex on #101).
      const up = this.tmpUp.setFromMatrixColumn(this.camera.matrixWorld, 1).normalize();
      const p = b.face.position;
      const r = b.face.scale.y / 2;
      return { x: p.x + up.x * r, y: p.y + up.y * r, z: p.z + up.z * r };
    }
    const lift = b.lift ? 2 * b.lift + 0.4 : b.size / 2;
    return { x: b.base.x, y: b.base.y + lift, z: b.base.z };
  }
  private tmpUp = new THREE.Vector3();

  /** A selected topic or company: bold lines to its top three hotspot countries, weighted by share. */
  private refreshHotLines() {
    this.hotLines.children.forEach((c) => (c as LineSegments2).geometry.dispose());
    this.hotLines.clear();
    this.hotMats.forEach((m) => m.dispose());
    this.hotMats = [];
    const fp = this.selectedFootprint();
    const from = this.selected ? this.views.get(this.selected)?.base : undefined;
    if (this.view !== 'graph' || !fp || !from) return;
    const { clientWidth: w, clientHeight: h } = this.container;
    for (const hot of fp.hotspots.slice(0, 3)) {
      const to = this.views.get(hot.country)?.base;
      if (!to) continue;
      const mat = new LineMaterial({ color: 0xff9000, linewidth: 1.5 + 5 * hot.share, transparent: true, opacity: 0.9, depthWrite: false });
      mat.resolution.set(w, h);
      this.hotMats.push(mat);
      this.hotLines.add(new LineSegments2(new LineSegmentsGeometry().setPositions([from.x, from.y, from.z, to.x, to.y, to.z]), mat));
    }
    this.dimFocus();
  }

  private refreshFocus() {
    this.clearFocusLines();
    this.refreshGhostFocus();
    this.refreshHotLines();
    if (this.view !== 'graph' || !this.selected) return;
    const segs: number[] = [];
    const post = this.postsByKey.get(this.selected);
    if (post) {
      // Rays from the article dot to the entities it is tagged with.
      const at = this.articles.at(this.selected);
      if (!at) return;
      const c = at.clone().multiplyScalar(0.995);
      for (const k of post.entities) {
        const b = this.views.get(k)?.base;
        if (b) segs.push(c.x, c.y, c.z, b.x, b.y, b.z);
      }
      this.drawFocusLines(segs);
      return;
    }
    const v = this.views.get(this.selected);
    if (!v) return; // a system tile
    const targets: { kind: CouplingKind; to: Vec3 }[] = [];
    for (const [k] of cooccurring(postsFor(this.graph, this.mode), v.key, 12)) {
      const b = this.views.get(k);
      if (b) targets.push({ kind: couplingKind(b.node.class), to: b.base });
    }
    // ...and from the entity out to each of its articles on the skin (not for a topic: hundreds).
    for (const p of v.node.class === 'topics' ? [] : postsFor(this.graph, this.mode)) {
      if (!p.entities.includes(v.key)) continue;
      const c = this.articles.at(postKey(p));
      if (c) targets.push({ kind: 'articles', to: c });
    }
    if (v.face) {
      // A face never anchors a line: each leaves from its kind's coupling point, placed per frame.
      this.focusFrom = { b: v, targets };
      this.drawFocusLines(new Array(targets.length * 6).fill(0));
      this.layoutFocus();
      return;
    }
    const a = v.base;
    for (const t of targets) segs.push(a.x, a.y, a.z, t.to.x, t.to.y, t.to.z);
    this.drawFocusLines(segs);
  }

  /** Focus lines as a thin core over a wide, faint glow, so they sit in the fog instead of cutting through it. */
  private drawFocusLines(segs: number[]) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3));
    this.focusCore = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#FF9000', transparent: true, opacity: 0.5, depthWrite: false }));
    // Normal blending, and fainter the more lines there are: hundreds meeting at one coupling point
    // must not add up into a blown-out bloom.
    const n = Math.max(1, segs.length / 6);
    const glowMat = new LineMaterial({ color: 0xff9000, linewidth: 5, transparent: true, opacity: THREE.MathUtils.clamp(0.4 / Math.sqrt(n), 0.025, 0.12), depthWrite: false });
    glowMat.resolution.set(this.container.clientWidth, this.container.clientHeight);
    this.focusGlow = new LineSegments2(new LineSegmentsGeometry().setPositions(segs.length ? segs : [0, 0, 0, 0, 0, 0]), glowMat);
    this.focusLinks.add(this.focusGlow, this.focusCore);
    this.dimFocus();
  }

  private clearFocusLines() {
    this.focusCore?.geometry.dispose();
    (this.focusCore?.material as THREE.Material | undefined)?.dispose();
    this.focusGlow?.geometry.dispose();
    this.focusGlow?.material.dispose();
    this.focusCore = this.focusGlow = null;
    this.focusFrom = null;
    this.focusPose.fill(NaN);
    this.focusLinks.clear();
    this.couplingRing.group.visible = false;
  }

  /** A visible author portrait on screen: centre and radius in pixels, or null when off screen. */
  private faceOnScreen(v: NodeView, w: number, h: number): { x: number; y: number; r: number } | null {
    if (v.node.class !== 'people' || !v.face?.visible) return null;
    const c = this.tmpC.copy(v.face.position).project(this.camera);
    if (c.z > 1) return null;
    const right = this.tmpUp.setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
    const e = this.tmpE.copy(v.face.position).addScaledVector(right, v.face.scale.y / 2).project(this.camera);
    return { x: ((c.x + 1) / 2) * w, y: ((1 - c.y) / 2) * h, r: (Math.abs(e.x - c.x) / 2) * w };
  }
  private tmpC = new THREE.Vector3();
  private tmpE = new THREE.Vector3();

  /** Screen boxes of the visible portraits: labels keep out of the faces (#88). */
  private faceRects(w: number, h: number): Rect[] {
    const rects: Rect[] = [];
    for (const v of this.views.values()) {
      const f = this.faceOnScreen(v, w, h);
      if (f) rects.push([f.x - f.r, f.y - f.r, f.x + f.r, f.y + f.r]);
    }
    return rects;
  }

  /** Per frame while a portrait is selected: move the ring and its lines' starts with the camera. */
  private layoutFocus() {
    const f = this.focusFrom;
    if (!f || !f.b.face || !this.focusCore || !this.focusGlow) return;
    const face = f.b.face;
    const radius = (face.scale.y / 2) * COUPLING_RADIUS;
    // Only when the camera or the portrait moved: a still frame uploads nothing.
    const pose = [...this.camera.matrixWorld.elements, face.position.x, face.position.y, face.position.z, radius];
    if (pose.every((x, i) => x === this.focusPose[i])) return;
    this.focusPose.set(pose);
    const pos = this.focusCore.geometry.attributes.position as THREE.BufferAttribute;
    const p = new THREE.Vector3();
    const used = new Set<CouplingKind>();
    f.targets.forEach((t, i) => {
      couplingPoint(face.position, radius, t.kind, this.camera, p);
      pos.setXYZ(2 * i, p.x, p.y, p.z);
      pos.setXYZ(2 * i + 1, t.to.x, t.to.y, t.to.z);
      used.add(t.kind);
    });
    pos.needsUpdate = true;
    this.focusCore.geometry.computeBoundingSphere();
    // Update the glow's existing instanced buffer in place: setPositions would allocate a new GL buffer.
    const glow = (this.focusGlow.geometry.getAttribute('instanceStart') as THREE.InterleavedBufferAttribute).data;
    (glow.array as Float32Array).set(pos.array as Float32Array);
    glow.needsUpdate = true;
    this.focusGlow.geometry.computeBoundingSphere();
    this.couplingRing.place(face.position, radius, this.camera, used);
  }

  // ---------- selection & camera ----------

  /**
   * Select an entity or article and, with `fly`, frame it. `pair` is a live
   * reading-list row id: several rows can share one destination, so the row
   * says which origin -> destination curve to frame. `owner` is who flies:
   * the tour passes 'tour', so its next stop can replace this flight.
   */
  select(key: string | null, fly = true, { pair, owner = 'select' }: { pair?: string; owner?: CameraOwner } = {}) {
    this.selected = key;
    this.selectShot = null;
    if (key) this.drift = null;
    this.pairCaption = null;
    this.holdLabels();
    this.applyStyle();
    this.refreshFocus();
    if (!fly) return;
    // Nothing selected and already home (e.g. on load): no flight, so live follow is not blocked.
    if (!key) return this.atHome && !this.flight ? undefined : this.flyHome(1600, owner);
    const path = pair && this.view === 'graph' && this.live.group.visible ? this.live.pathOf(pair) : null;
    if (path) return void this.flyPair(path, pair!, owner, 1900);
    this.pairReport = null;
    this.live.setProxy(null);
    this.setInteriorShot(null);
    const shot = this.shotFor(key);
    if (!shot) return;
    void this.flyTo(shot, this.postsByKey.has(key) ? 1900 : this.view === 'system' ? 1600 : 1800, owner);
    // Remembered so a late anchor move can follow it while it still owns the camera (#161).
    if (this.flight?.to === shot) this.selectShot = { entity: key, key: shot, owner, seq: this.shotSeq, at: performance.now() };
  }

  /**
   * Where the camera goes to show `key` in `view` (camera.ts), from the layout
   * of that view, not the current morph, so a tour can work its shots out up
   * front. `prevEye` picks the side, for shots that follow one another.
   */
  private shotFor(key: string, view: View = this.view, prevEye?: THREE.Vector3): CameraKeyframe | null {
    const at = (k: string) => {
      const p = this.layouts[view].get(k);
      return p ? new THREE.Vector3(p.x, p.y, p.z) : null;
    };
    const post = this.postsByKey.get(key);
    if (post && view === 'graph') {
      const c = this.articles.at(key);
      // From inside, a dot is easy to miss: step outside instead.
      return c ? framePost(c, post.entities.map(at).filter((e): e is THREE.Vector3 => !!e), prevEye) : null;
    }
    const v = this.views.get(key);
    const p = at(key);
    if (!v || !p) return null;
    if (view === 'system') return kf([p.x + 18, p.y + 10, p.z + 22], [p.x, p.y, p.z]);
    if (v.node.class === 'places') return framePlace(p, v.node.depth === 0 ? 2.3 : v.node.type === 'Country' ? 1.9 : 1.45, prevEye);
    if (v.node.class === 'topics') return frameTopic(p);
    // Inside the dome, behind the entity on the line from its articles. Not all of them fit, and need not.
    const tiles = [...(this.highlight(key)?.posts ?? [])].map((k) => this.articles.at(k)).filter((c): c is THREE.Vector3 => !!c);
    return frameInterior(p, tiles, prevEye);
  }

  // ---------- guided tour ----------

  /** While on, the tour alone moves the camera. Off ends a tour flight and its drift where they are: Close keeps the shot. */
  setTour(on: boolean) {
    this.touring = on;
    this.shotSeq++;
    if (on) return;
    if (this.flight?.owner === 'tour') this.cancelFlight();
    if (this.drift?.kind === 'tour') this.drift = null;
  }

  /**
   * A stop's canonical arrival shot: its authored camera, else the framing of
   * its selection in the graph view, on the side nearer the previous stop's
   * shot. The same every time, so Back lands where Next did.
   */
  tourShot(stop: { select?: string; camera?: CameraKeyframe; inside?: string }, prev?: CameraKeyframe): CameraKeyframe {
    if (stop.camera) return stop.camera;
    const eye = prev ? new THREE.Vector3(prev.position.x, prev.position.y, prev.position.z) : undefined;
    const inner = stop.inside && this.layouts.graph.get(stop.inside);
    if (inner) return frameInward(new THREE.Vector3(inner.x, inner.y, inner.z), eye);
    return (stop.select && this.shotFor(stop.select, 'graph', eye)) || this.homes.graph;
  }

  /**
   * One tour transition: switch the view without its own flight home and fly
   * straight to the shot, so there is no join to stop at. A view change swings
   * round the centre (orbit) while the layout morphs: the shots on either side
   * face different ways, and a straight line would pass through its target.
   * Reduced motion: a cut.
   */
  tourFly(view: View, shot: CameraKeyframe): Promise<FlightResult> {
    const changing = view !== this.view;
    // Every tour step is a click (start, Next, Back): it takes over whatever
    // flies, a selection's flight included, so its shot always starts.
    this.cancelFlight();
    this.setView(view, 'tour', false);
    return this.flyTo(shot, this.reduced.matches ? 1 : changing ? 2200 : 2000, 'tour', changing ? 'orbit' : undefined);
  }

  /** Drift at a tour stop, turning toward the next stop's eye; none under reduced motion. */
  tourDrift(next?: CameraKeyframe) {
    if (this.reduced.matches) return;
    let sign = 1;
    if (next) {
      const q = this.camera.position.clone().sub(this.controls.target);
      const n = new THREE.Vector3(next.position.x, next.position.y, next.position.z).sub(this.controls.target);
      sign = new THREE.Vector3().crossVectors(q, n).y < 0 ? -1 : 1;
    }
    this.drift = { kind: 'tour', sign, t0: this.clock.elapsed(), applied: 0 };
  }

  /**
   * Live follow: fly to a reading-list row's origin -> destination pair as
   * owner 'follow', then circle it slowly until something else moves the
   * camera. False when the user is busy (pressing, touched in the last
   * SPIN_IDLE_MS, a selection, the other view, a higher flight) or the row draws
   * no curve. Reduced motion: a jump cut, no circling. 'busy' means try
   * again later; 'none' means this row can never be framed.
   */
  followPair(row: string): 'started' | 'busy' | 'none' {
    // touchedAt starts at 0: only a real touch counts, not the first seconds after load.
    const touched = this.touchedAt > 0 && performance.now() - this.touchedAt < SPIN_IDLE_MS;
    if (this.view !== 'graph' || this.touring || this.selected || this.pressed || touched) return 'busy';
    if (this.flight && outranks(this.flight.owner, 'follow')) return 'busy';
    const path = this.live.pathOf(row);
    if (!path) return 'none';
    const reduced = this.reduced.matches;
    this.followSettled = null;
    void this.flyPair(path, row, 'follow', reduced ? 1 : 2400).then((r) => {
      // Landed, or ended early: either way the next queued row may count its dwell from now (#138).
      this.followSettled = performance.now();
      // Inside, circling would swing the eye into the wheel or the shells: the interior shot holds still.
      if (r === 'done' && !reduced && !this.interiorShot) this.drift = { kind: 'pair' };
    });
    return 'started';
  }

  /**
   * When the last live-follow sequence ended, a place's dive included
   * (performance.now()); null while it still runs, -Infinity before the first (#138).
   */
  get followSettledAt(): number | null {
    return this.followSettled;
  }
  private followSettled: number | null = -Infinity;

  /**
   * Fly to a live row's pair as `owner` and flash its target on landing.
   * Resolves with the last flight's result.
   *
   * A place fetch is one cancellable sequence (Codex on #135): the outside
   * shot, where the country border flashes on landing, a pause while it
   * registers, then the dive to the interior shot. If no interior shot fits,
   * it ends outside. Live follow with the camera already inside goes straight
   * to the interior shot; reduced motion cuts to the final shot. Any flight,
   * a touch, Follow off, a tour or the row going away before the dive cancels it.
   */
  private flyPair(path: LivePath, row: string, owner: CameraOwner, ms: number): Promise<FlightResult> {
    if (import.meta.env.DEV) this.pairReport = { row };
    this.refitResult = null;
    this.pairCaption = path.sat ? { key: path.sat, row, at: performance.now() } : null;
    this.holdLabels();
    const flashed = (r: FlightResult) => (this.flashOnLanding(row, r), r);
    if (!this.isPlace(path)) {
      const shot = this.pairShot(path, row);
      const flight = this.flyTo(shot, ms, owner);
      // Every agent shot, an interior row's outside fallback included: a later free area may admit the interior shot.
      const interior = this.interiorShot?.key === shot;
      this.trackShot(path.sat || interior ? { row, key: shot, owner, interior } : null);
      return flight.then(flashed);
    }
    const plan = placePlan({ reduced: this.reduced.matches, eyeInside: this.camera.position.length() < DOME_R, owner });
    // Direct to the interior shot: the outside shot is built only if that fails, since
    // building it can raise a stand-in satellite the interior shot does not use (Codex on #141).
    if (plan !== 'reveal') {
      this.live.setProxy(null);
      this.proxyShot = null;
      const inside = this.insideShot(path, row);
      if (inside) {
        const flight = this.flyTo(inside, plan === 'cut' ? 1 : ms, owner);
        this.trackShot({ row, key: inside, owner, interior: true });
        return flight;
      }
    }
    const outside = this.pairShot(path, row);
    if (plan === 'cut') return this.flyTo(outside, 1, owner).then(flashed);
    const flight = this.flyTo(outside, ms, owner);
    // A stand-in's outside shot is refitted too if the free area changes on the way (#158).
    const standIn = this.live.proxyAt;
    this.trackShot(standIn ? { row, key: outside, owner, standIn: standIn.clone() } : null);
    const seq = this.shotSeq;
    return flight.then(async (r) => {
      flashed(r);
      if (r !== 'done') return r;
      const landed = performance.now();
      await new Promise((wait) => setTimeout(wait, DIVE_PAUSE_MS));
      const stale = seq !== this.shotSeq || this.touchedAt > landed || this.touring || this.view !== 'graph';
      if (stale || !this.live.group.visible || !this.live.pathOf(row)) return 'cancelled';
      this.live.setProxy(null);
      this.proxyShot = null;
      const inside = this.insideShot(path, row);
      if (!inside) return 'done';
      const dive = this.flyTo(inside, DIVE_MS, owner);
      this.trackShot({ row, key: inside, owner, interior: true });
      return dive;
    });
  }

  /** Whether a live path ends at a place: shown outside first, where its country flashes (#85, #135). */
  private isPlace(path: LivePath): boolean {
    return path.interior && !!path.entity && this.nodes.get(path.entity)?.class === 'places';
  }

  /**
   * The interior shot of an agent's entity (#135), with its label held so it
   * is measured as it will render: tier 0, full text, centred above its
   * anchor. Null, and no hold, when none fits.
   */
  private insideShot(path: LivePath, row: string, eye = this.camera.position.clone()): CameraKeyframe | null {
    if (!path.entity) return null;
    const sat = path.points[0];
    this.setInteriorShot({ entity: path.entity, row, sat: sat.clone(), satLabel: path.sat, at: performance.now(), eye });
    const shot = this.interiorFit(path, eye);
    if (!shot) this.setInteriorShot(null);
    else if (this.interiorShot) this.interiorShot.key = shot.key;
    return shot?.key ?? null;
  }

  /**
   * An interior shot of `path` for the current free area, scored from `eye` (#135, #158): the
   * entity's label as it will render, the agent's caption at its fixed anchor through the whole
   * hover, the whole badge, and all of them above an open pop-up. Changes no shot state.
   */
  private interiorFit(path: LivePath, eye: THREE.Vector3): PairFrame | null {
    if (!path.entity) return null;
    const sat = path.points[0];
    const entity = path.points[path.points.length - 1];
    const box = path.sat ? this.labelShare(path.sat) : undefined;
    const agentLabel = box && { w: box.w, h: box.h, at: captionAnchor(sat) };
    if (import.meta.env.DEV) this.fitGeom = { ...this.insets, cover: this.coverTop };
    const obstacles = this.faceObstacles(path.entity);
    const shot = frameAgentInterior(sat, entity, { ...this.frameTans(), eye, label: this.labelShare(path.entity), agentLabel, badge: { r: SAT_RADIUS, hover: SAT_HOVER }, floor: this.coverFloor(), obstacles });
    this.interiorFitResult = shot ? 'fit' : 'none';
    return shot;
  }

  /** Every shown entity face but `except`'s, as a ball an interior shot must see past (#202): half the sprite's shorter side, so a face only grazing the sight line passes. */
  private faceObstacles(except: string): { c: THREE.Vector3; r: number }[] {
    const out: { c: THREE.Vector3; r: number }[] = [];
    for (const [k, v] of this.views) {
      if (k === except || !v.face?.visible) continue;
      out.push({ c: v.face.getWorldPosition(new THREE.Vector3()), r: 0.5 * Math.min(v.face.scale.x, v.face.scale.y) });
    }
    return out;
  }

  /** Record the live agent shot just flown to, for a HUD change to refit (#158); null for none. */
  private trackShot(a: { row: string; key: CameraKeyframe; owner: CameraOwner; standIn?: THREE.Vector3; interior?: boolean } | null) {
    // The eye the flight starts from (it has not moved yet): a later interior fit is scored from it too.
    this.agentShot = a && { ...a, seq: this.shotSeq, at: performance.now(), eye: this.camera.position.clone() };
  }

  /**
   * Close details (#170): the camera stays where it is. Ends the flight in progress at its
   * current pose and invalidates the selection's pending work: a scheduled dive (shotSeq)
   * and any HUD refit of its live shot (agentShot), so the sheet releasing its inset can't
   * move the camera either.
   */
  holdCamera() {
    this.shotSeq++;
    this.cancelFlight();
    this.drift = null;
    this.agentShot = null;
  }

  /** Follow switched off: end a follow flight and the drift where they are; other flights carry on. */
  stopFollow() {
    this.followStoppedAt = performance.now();
    this.shotSeq++;
    if (this.flight?.owner === 'follow' || this.flight?.owner === 'drift') this.cancelFlight();
    if (this.drift?.kind === 'pair') this.drift = null;
    this.live.setProxy(null);
  }

  /**
   * The first shot for a live row. Readers and article fetches frame their
   * whole curve from outside. An agent fetching a topic or another entity
   * inside the dome is seen from inside (#135): the entity in front, the beam
   * leading to the satellite behind it (frameAgentInterior). A place, or an
   * entity no interior shot fits, gets the outside shot: over the agent's
   * shoulder onto the skin, or the beam down to where it enters the skin.
   * A place then dives inside (flyPair).
   */
  private pairShot(path: LivePath, row?: string): CameraKeyframe {
    this.live.setProxy(null);
    this.proxyShot = null;
    this.setInteriorShot(null);
    const o = { ...this.frameTans(), eye: this.camera.position };
    // An agent's article fetch keeps its whole badge and caption in frame too (#158); reader arcs as before.
    if (!path.interior) return framePair(path.points, path.sat ? { ...o, ...this.agentFit(path.sat, path.points[0]) } : o).key;
    const sat = path.points[0];
    const entity = path.points[path.points.length - 1];
    // A place is shown outside first, where its country flashes on the skin (#85); flyPair dives in after.
    if (row && !this.isPlace(path)) {
      const inside = this.insideShot(path, row);
      if (inside) return inside;
    }
    // Over its shoulder onto the skin above its target (#82). Topics on the
    // wheel (or anything near the centre) have no place on the skin: frame the beam.
    if (entity.length() <= DOME_R * 0.5 || onWheel(entity)) return framePair(beamToSkin(path.points), o).key;
    // Real marker below the target's horizon: frame a stand-in instead, shown for this shot only.
    const proxy = row ? proxyAnchor(sat, entity) : null;
    // A stand-in is framed whole, badge and icon, not just its anchor (Codex on #158).
    const shot = frameAgent(proxy ?? sat, entity, proxy ? { ...o, badge: { r: SAT_RADIUS, hover: SAT_HOVER } } : o);
    if (proxy && shot.full) {
      this.live.setProxy(row!, proxy);
      const p = shot.key.position;
      this.proxyShot = { eyeR: Math.hypot(p.x, p.y, p.z), at: performance.now() };
    }
    return proxy && !shot.full ? frameAgent(sat, entity, o).key : shot.key;
  }

  /**
   * The stand-in fades once the viewer takes the camera or zooms well out of
   * the shot (#82): the real marker over the headquarters is what remains.
   */
  private checkProxy() {
    this.checkInteriorShot();
    const c = this.pairCaption;
    // Let go of the caption as the interior shot lets go of its own: touched, a tour, another view, or the row gone.
    if (c && (this.touchedAt > c.at || this.touring || this.view !== 'graph' || !this.live.group.visible || !this.live.pathOf(c.row))) {
      this.pairCaption = null;
      this.holdLabels();
    }
    if (!this.proxyShot || !this.live.proxyShown) return;
    const touched = this.touchedAt > this.proxyShot.at;
    // Zoomed out: judged only once the flight has landed, since it starts from wherever the camera was.
    const zoomedOut = !this.flight && this.camera.position.length() > this.proxyShot.eyeR * 1.3;
    if (touched || zoomedOut || this.view !== 'graph') {
      this.live.setProxy(null);
      this.proxyShot = null;
    }
  }

  /** A pop-up over the globe's lower part (the Lens) opened at `top` viewport px, or (null) closed. */
  setCover(top: number | null) {
    if (top === this.coverTop) return;
    this.coverTop = top;
    this.refitAgentShot();
  }

  /** FrameOpts.floor for an open pop-up: its top edge in free-rectangle y, with a little room; undefined when none. */
  private coverFloor(): number | undefined {
    if (this.coverTop === null) return undefined;
    const { top, bottom } = this.insets;
    const fh = Math.max(this.container.clientHeight - top - bottom, 1);
    const y = 1 - (2 * (this.coverTop - top)) / fh;
    // Unclamped (Codex on #158): a tall pop-up's true edge, so nothing passes behind it; no fit is a fallback.
    return y > -1 ? y + 0.05 : undefined;
  }

  /**
   * The badge and caption an outside agent shot fits (#158). The caption's size is measured as
   * rendered; its anchor is the satellite's fixed anchor lifted as the renderer lifts it, not the
   * label's current, hovering position, so the shot does not depend on the hover's phase (Codex on #160).
   */
  private agentFit(key: string, anchor: THREE.Vector3): Pick<FrameOpts, 'agentLabel' | 'badge'> {
    const box = this.labelShare(key);
    return { agentLabel: box && { w: box.w, h: box.h, at: captionAnchor(anchor) }, badge: { r: SAT_RADIUS, hover: SAT_HOVER } };
  }

  /** An entity's label for FrameOpts.label: its anchor, and its box as shares of the free rectangle's half-sizes. */
  private labelShare(key: string): { w: number; h: number; at: THREE.Vector3 } | undefined {
    const box = this.labels.box(key);
    if (!box) return undefined;
    const { clientWidth: w, clientHeight: h } = this.container;
    const { top, right, bottom, left } = this.insets;
    const at = new THREE.Vector3(box.at.x, box.at.y, box.at.z);
    return { at, w: box.w / Math.max(w - left - right, 1), h: (2 * box.h) / Math.max(h - top - bottom, 1) };
  }

  /**
   * Hold an entity's label and its agent's caption on for an interior shot, or (null) let them
   * go; labels restyle on a change. The selection's lines fade back meanwhile, so the beam
   * reads first (Codex on #142).
   */
  private setInteriorShot(shot: InteriorShot | null) {
    const changed = shot?.entity !== this.interiorShot?.entity;
    const held = !!shot !== !!this.interiorShot;
    this.interiorShot = shot;
    this.holdLabels();
    if (changed) this.applyStyle();
    if (held) this.dimFocus();
  }

  /** Captions shown first and whole: the interior shot's agent, and the agent of the live row flown to. */
  private holdLabels() {
    const keys = [this.interiorShot?.satLabel, this.pairCaption?.key].filter((k): k is string => !!k);
    this.labels.hold([...new Set(keys)]);
  }

  /** The selection's focus and hotspot lines at full strength, or faded back behind an interior shot's beam. */
  private dimFocus() {
    const k = this.interiorShot ? INTERIOR_FOCUS_DIM : 1;
    for (const g of [this.focusLinks, this.hotLines])
      g.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (!m || Array.isArray(m)) return;
        m.userData.opacity ??= m.opacity;
        m.opacity = m.userData.opacity * k;
      });
  }

  /**
   * The held label lets go once the viewer takes the camera, a tour starts,
   * the camera is back outside, or its live row is gone (Live off, a poll
   * dropped it, the blog filter left it out). The camera stays where it is:
   * a flight still heading for the shot stops there (Codex on #141).
   */
  private checkInteriorShot() {
    const s = this.interiorShot;
    if (!s) return;
    const gone = !this.live.group.visible || !this.live.pathOf(s.row);
    if (gone && headsFor(this.flight, s)) this.cancelFlight();
    const outside = !this.flight && this.camera.position.length() > DOME_R;
    if (this.touchedAt > s.at || this.touring || this.view !== 'graph' || outside || gone) this.setInteriorShot(null);
  }

  /**
   * Dev check for the interior shot (#135): whether one is held, whether its
   * entity's label rendered wholly inside the HUD's free rectangle, whether
   * the satellite is inside it, and whether the agent's caption rendered
   * wholly inside it too (Codex on #142), from the current camera. `pair`
   * checks the last live row flown to from any shot, outside ones included
   * (Codex on #157): whether both ends and the caption are in frame, and a
   * stand-in when one is shown (null when none).
   */
  shotReport(): ShotReport {
    const { clientWidth: w, clientHeight: h } = this.container;
    const { top, right, bottom, left } = this.insets;
    const floor = Math.min(h - bottom, this.coverTop ?? Infinity); // above an open pop-up too
    const inFrame = (p: THREE.Vector3) => {
      const n = p.clone().project(this.camera);
      const x = ((n.x + 1) / 2) * w;
      const y = ((1 - n.y) / 2) * h;
      return n.z < 1 && x >= left && x <= w - right && y >= top && y <= floor;
    };
    const inFree = (r: [number, number, number, number] | null) => !!r && r[0] >= left && r[2] <= w - right && r[1] >= top && r[3] <= floor;
    // The last live pair flown to, whatever shot it got (#154): both ends, the agent's caption, a stand-in.
    const q = this.pairReport;
    const path = q ? this.live.pathOf(q.row) : null;
    const proxy = this.live.proxyAt;
    const pair = path
      ? {
          row: q!.row,
          satInFrame: inFrame(path.points[0]),
          // The badge as rendered now (hover and spin included), every vertex in the free rectangle (#158); null for a reader.
          badgeInFrame: path.sat ? (this.live.satCorners(path.sat)?.every(inFrame) ?? false) : null,
          endInFrame: inFrame(path.points[path.points.length - 1]),
          agentLabel: !!path.sat && inFree(this.labels.placed(path.sat)),
          proxyInFrame: proxy ? inFrame(proxy) : null,
        }
      : null;
    // The stand-in as drawn (#158): every vertex and icon corner, against its destination's placed label.
    const corners = this.live.proxyCorners(this.camera);
    let standIn: ShotReport['standIn'] = null;
    if (corners) {
      // Only what lies in front of the near plane is drawn, cut there as the dive passes the stand-in (Codex on #165).
      this.camera.updateMatrixWorld();
      const badge = screenRect(corners, this.camera, w, h);
      const over = (a: Rect | null, b: Rect | null) => !!a && !!b && a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
      const key = this.standInKey;
      const lab = key ? this.labels.placed(key) : null;
      const cap = path?.sat ? this.labels.placed(path.sat) : null;
      standIn = {
        entity: key,
        badgeInFrame: corners.every(inFrame),
        label: inFree(lab),
        labelClear: inFree(lab) && !over(lab, badge),
        slot: key ? this.labels.slot(key) : null,
        captionClear: !over(cap, badge) && !over(cap, lab),
        rects: { badge, label: lab, caption: cap },
      };
    }
    const s = this.interiorShot;
    const geom = { fit: this.fitGeom, now: { ...this.insets, cover: this.coverTop } };
    const interiorFit = this.interiorFitResult;
    const refit = this.refitResult;
    if (!s) return { interior: false, entity: null, label: false, satInFrame: false, agentLabel: false, pair, standIn, geom, interiorFit, refit };
    const label = inFree(this.labels.placed(s.entity));
    const agentLabel = !!s.satLabel && inFree(this.labels.placed(s.satLabel));
    return { interior: true, entity: s.entity, label, satInFrame: inFrame(s.sat), agentLabel, pair, standIn, geom, interiorFit, refit };
  }

  /** The HUD's free rectangle in pixels, above an open pop-up too: where shotReport checks, and where a relocated label may go (#158). */
  private freeRect(w: number, h: number): Rect {
    const { top, right, bottom, left } = this.insets;
    return [left, top, w - right, Math.min(h - bottom, this.coverTop ?? Infinity)];
  }

  /**
   * A screen box that holds a ball of radius `r` around `c` (#158): the cube around it as drawn,
   * cut at the near plane, plus a little room. Null when it all lies behind the camera.
   */
  private ballRect(c: THREE.Vector3, r: number, w: number, h: number): Rect | null {
    const cube: THREE.Vector3[] = [];
    for (const a of [-1, 1]) for (const b of [-1, 1]) for (const d of [-1, 1]) cube.push(new THREE.Vector3(c.x + a * r, c.y + b * r, c.z + d * r));
    const box = screenRect(cube, this.camera, w, h);
    const pad = 4;
    return box && [box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad];
  }

  /** Half-angle tangents of the HUD's free rectangle, for framing (one focal length for both axes). */
  private frameTans() {
    const { clientWidth: w, clientHeight: h } = this.container;
    const { top, right, bottom, left } = this.insets;
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    return { tanV: (t * Math.max(h - top - bottom, 1)) / h, tanH: (t * Math.max(w - left - right, 1)) / h };
  }

  private setCamera(k: CameraKeyframe) {
    this.camera.position.set(k.position.x, k.position.y, k.position.z);
    this.controls.target.set(k.target.x, k.target.y, k.target.z);
  }

  /**
   * Fly to a keyframe. Resolves 'done' on landing, or 'cancelled' when the user
   * or a later flight takes over; a flight cannot replace one with a higher
   * owner (camera.ts), and then resolves 'refused' without moving.
   */
  flyTo(to: CameraKeyframe, ms = 1600, owner: CameraOwner = 'select', path?: PathPolicy): Promise<FlightResult> {
    if (this.flight && outranks(this.flight.owner, owner)) return Promise.resolve('refused');
    this.shotSeq++;
    this.cancelFlight();
    this.drift = null;
    this.controls.autoRotate = false;
    if (to !== this.homes[this.view]) this.atHome = false;
    const from = { position: this.camera.position.clone(), target: this.controls.target.clone() };
    // A real flight, not a cut or a late refit nudge (#170).
    if (ms >= CAMERA_CUE_MS) this.cb.onCue?.('camera');
    return new Promise((done) => {
      this.flight = { from, to, t0: performance.now(), ms, owner, path: path ?? pathPolicy(from, to, this.view === 'graph'), done };
    });
  }

  /** End the flight in progress, if any; its promise settles as 'cancelled'. */
  private cancelFlight() {
    const f = this.flight;
    this.flight = null;
    f?.done('cancelled');
  }

  /** Back to the current view's home, even with nothing selected (select(null) alone is a no-op then). */
  resetView() {
    this.flyHome(1600);
  }

  /** Fly to the fitted home of the current view; afterwards a reframe may move the camera again. */
  private flyHome(ms: number, owner: CameraOwner = 'select') {
    void this.flyTo(this.homes[this.view], ms, owner).then((r) => {
      if (r === 'done' && !this.selected) this.atHome = true;
    });
  }

  /** Pixels of the viewport the HUD covers; the globe is framed in what is left. */
  setSafeArea(insets: { top: number; right: number; bottom: number; left: number }) {
    this.insets = { ...insets };
    this.applyProjection();
    this.refit();
    this.refitAgentShot();
  }

  /**
   * A tap on an agent row opens the details sheet as the flight starts, which changes the free
   * area the shot was fitted to (Codex on #158). A shot still in flight is fitted again and the
   * flight turns toward it from where the camera is, keeping its time and owner. An interior shot
   * is refitted after landing too, while it still owns the camera: the sheet can settle just
   * after a short or reduced-motion flight.
   */
  private refitAgentShot() {
    const a = this.agentShot;
    if (!a) return;
    const flying = !!this.flight && this.flight.to === a.key;
    const path = this.live.pathOf(a.row);
    if (!path) return;
    if (a.interior) {
      const s = this.interiorShot;
      if (!s || s.key !== a.key) return;
      if (!flying && (this.flight || !mayRefitLanded(a, { seq: this.shotSeq, touchedAt: this.touchedAt, following: this.followStoppedAt <= a.at }))) return;
      // Scored from the shot's own starting eye: the same final free area gives the same shot, whenever it arrived.
      const shot = this.interiorFit(path, s.eye);
      if (!shot) {
        this.lateExterior(path, a, flying);
        return;
      }
      if (samePose(shot.key, a.key)) return;
      if (flying) this.retarget(shot.key, s);
      else {
        void this.flyTo(shot.key, this.reduced.matches ? 1 : LATE_REFIT_MS, a.owner);
        a.seq = this.shotSeq;
        syncShot(null, s, a, shot.key);
      }
      this.refitResult = 'interior';
      return;
    }
    // An interior row that took the outside fallback (a pop-up was in the way when it was fitted): the new free
    // area may admit the interior shot, scored from the same starting eye, so the same final HUD gives the same shot.
    if (!a.standIn && path.interior && !this.isPlace(path)) {
      if (!flying && (this.flight || !mayRefitLanded(a, { seq: this.shotSeq, touchedAt: this.touchedAt, following: this.followStoppedAt <= a.at }))) return;
      const inside = this.insideShot(path, a.row, a.eye);
      if (!inside) return; // still none: the outside shot stays
      if (flying) this.retarget(inside, this.interiorShot);
      else {
        void this.flyTo(inside, this.reduced.matches ? 1 : LATE_REFIT_MS, a.owner);
        a.seq = this.shotSeq;
        a.key = inside;
      }
      a.interior = true;
      this.refitResult = 'interior';
      return;
    }
    if (!flying || !path.sat) return;
    let next: CameraKeyframe;
    if (a.standIn) {
      // The same stand-in, framed again whole for the new free area; it is not raised anew, so it does not flicker.
      const shot = frameAgent(a.standIn, path.points[path.points.length - 1], { ...this.frameTans(), eye: this.camera.position, badge: { r: SAT_RADIUS, hover: SAT_HOVER } });
      if (!shot.full) return;
      next = shot.key;
    } else if (!path.interior) next = this.pairShot(path, a.row);
    else return;
    this.retarget(next, null);
  }

  /**
   * No interior shot fits the new free area (a tall pop-up arrived late, Codex on #166): take the
   * outside shot a fresh flight would have taken, rather than land on or hold a composition the
   * fit has just rejected. The hold on the entity's label is let go; the flight turns from where
   * it is, or a landed shot moves there, as the same owner.
   */
  private lateExterior(path: LivePath, a: NonNullable<GraphScene['agentShot']>, flying: boolean) {
    const outside = this.pairShot(path, a.row); // clears the interior hold; may raise a stand-in, as a fresh flight would
    if (flying) {
      const f = this.flight!;
      const pose = kf(this.camera.position.toArray(), this.controls.target.toArray());
      Object.assign(f, rebaseFlight(f, pose, outside, performance.now(), this.view === 'graph'));
    } else void this.flyTo(outside, this.reduced.matches ? 1 : LATE_REFIT_MS, a.owner);
    const standIn = this.live.proxyAt;
    this.agentShot = { row: a.row, key: outside, owner: a.owner, seq: this.shotSeq, at: a.at, eye: a.eye, standIn: standIn?.clone() };
    this.refitResult = 'exterior';
  }

  /** Turn the flight in progress toward `next` from the pose shown now, and move every record of the shot with it. */
  private retarget(next: CameraKeyframe, held: InteriorShot | null) {
    const f = this.flight!;
    const pose = kf(this.camera.position.toArray(), this.controls.target.toArray());
    Object.assign(f, rebaseFlight(f, pose, next, performance.now(), this.view === 'graph'));
    syncShot(null, held, this.agentShot!, next);
  }

  /** Shift the projection centre to the middle of the free rectangle. */
  private applyProjection() {
    const { clientWidth: w, clientHeight: h } = this.container;
    const { top, right, bottom, left } = this.insets;
    this.camera.aspect = w / h;
    if (top || right || bottom || left) this.camera.setViewOffset(w, h, (right - left) / 2, (bottom - top) / 2, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  /** Fit the globe view's home distance to the free rectangle, keeping its direction. */
  private refit() {
    const { clientWidth: w, clientHeight: h } = this.container;
    const { top, right, bottom, left } = this.insets;
    const prev = this.homes.graph;
    let next = HOMES.graph;
    if (top || right || bottom || left) {
      const { position: p, target: t } = HOMES.graph;
      const dir = new THREE.Vector3(p.x - t.x, p.y - t.y, p.z - t.z);
      const base = dir.length();
      // One focal length for both axes: the free rectangle spans tan(fov/2) scaled by its share of the canvas.
      const tanHalf = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) * Math.min(Math.max(h - top - bottom, 1), Math.max(w - left - right, 1)) / h;
      // Sphere of radius R (globe + bars + glow) fits when distance >= R / sin(half angle).
      const dist = Math.max(base, ((DOME_R * 1.15) / Math.sin(Math.atan(tanHalf))) * 1.03);
      dir.setLength(dist);
      next = kf([t.x + dir.x, t.y + dir.y, t.z + dir.z], [t.x, t.y, t.z]);
      this.controls.maxDistance = Math.max(260, dist);
    } else {
      this.controls.maxDistance = 260;
    }
    this.homes = { ...this.homes, graph: next };
    if (this.flight?.to === prev) this.flight.to = next;
    if (this.atHome && !this.selected && !this.flight && this.view === 'graph') this.setCamera(next);
  }

  private showViewDecor() {
    const v = this.view;
    this.articles.group.visible = this.links.visible = this.wheel.visible = this.hotLines.visible = this.live.group.visible = v === 'graph';
    this.system.group.visible = v === 'system';
  }

  /** Switch views; the camera flies home as `owner` (the tour passes 'tour'). */
  setView(view: View, owner: CameraOwner = 'select', fly = true) {
    if (view === this.view) return;
    this.view = view;
    this.controls.autoRotateSpeed = view === 'system' ? SYSTEM_SPIN : GRAPH_SPIN;
    const from = new Map([...this.views.values()].map((v) => [v.key, { ...v.base }]));
    // Reduced motion: the layout cuts with the camera instead of morphing.
    this.morph = { from, t0: performance.now(), ms: this.reduced.matches ? 1 : 2200 };
    this.showViewDecor();
    this.clearFocusLines();
    this.applyStyle();
    if (fly) this.flyHome(2200, owner);
  }

  getCamera(): CameraKeyframe {
    const r = (v: THREE.Vector3) => ({ x: +v.x.toFixed(1), y: +v.y.toFixed(1), z: +v.z.toFixed(1) });
    return { position: r(this.camera.position), target: r(this.controls.target) };
  }

  setAutoRotate(on: boolean) {
    this.controls.autoRotate = on;
  }

  /** Viewport pixel of an entity's spot on the skin; null when hidden behind the globe or off screen. */
  screenPoint(key: string): { x: number; y: number } | null {
    // A place's marker sits on the skin in its true direction, not above its lifted box.
    const base = (this.nodes.get(key)?.class === 'places' ? this.geo.get(key) : undefined) ?? this.views.get(key)?.base;
    if (!base) return null;
    const p = new THREE.Vector3(base.x, base.y, base.z).normalize().multiplyScalar(DOME_R);
    const eye = this.camera.position;
    if (eye.length() > DOME_R && p.dot(eye) <= 0) return null;
    p.project(this.camera);
    if (p.z > 1 || Math.abs(p.x) > 1.05 || Math.abs(p.y) > 1.05) return null;
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  }

  // ---------- events ----------

  private pick(ev: PointerEvent): string | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    // Portraits draw in front of everything, so they also win a click inside their round photo,
    // whatever the depth order says (Codex on #101).
    const px = ev.clientX - rect.left;
    const py = ev.clientY - rect.top;
    for (const v of this.views.values()) {
      if (!v.pickable) continue;
      const f = this.faceOnScreen(v, rect.width, rect.height);
      if (f && Math.hypot(px - f.x, py - f.y) <= f.r) return v.key;
    }
    const targets: THREE.Object3D[] = [];
    for (const v of this.views.values()) if (v.pickable) targets.push(v.face ?? v.mesh);
    if (this.view === 'system') targets.push(...this.system.pickables);
    if (this.view === 'graph') targets.push(this.articles.points, ...this.articles.bars);
    this.raycaster.params.Points = { threshold: 0.7 };
    const outside = this.camera.position.length() > DOME_R;
    const hits = this.raycaster.intersectObjects(targets, false);
    for (const hit of hits) {
      if (hit.object === this.articles.points) {
        const post = hit.index === undefined ? undefined : this.articles.posts[hit.index];
        if (!post || !this.articles.isVisible(hit.index!)) continue; // hidden dot: look further along the ray
        if (outside && hit.point.dot(this.camera.position) <= 0) continue; // far hemisphere
        return postKey(post);
      }
      if (!hit.object.visible && this.articles.bars.includes(hit.object as THREE.Mesh)) continue; // culled bar
      const key = (hit.object.userData.key as string | undefined) ?? this.faceOwner(hit.object);
      if (key) return key;
    }
    return null;
  }

  private faceOwner(o: THREE.Object3D): string | null {
    for (const v of this.views.values()) if (v.face === o) return v.key;
    return null;
  }

  private onPointerMove = (ev: PointerEvent) => {
    const key = this.pick(ev);
    if (key !== this.hovered) {
      this.hovered = key;
      this.touchedAt = performance.now();
      this.renderer.domElement.style.cursor = key ? 'pointer' : 'grab';
    }
    this.cb.onHover(key, ev.clientX, ev.clientY);
  };

  private onPointerDown = (ev: PointerEvent) => {
    this.downAt = { x: ev.clientX, y: ev.clientY };
    this.pressed = true;
  };

  /** Pointer up or a cancelled touch: the idle clock for the spin starts here. */
  private onPointerRelease = () => {
    this.pressed = false;
    this.touchedAt = performance.now();
  };

  /** A finger lifting or the mouse leaving the canvas: nothing is hovered any more. */
  private onPointerLeave = (ev: PointerEvent) => {
    if (!this.hovered) return;
    this.hovered = null;
    this.touchedAt = performance.now();
    this.cb.onHover(null, ev.clientX, ev.clientY);
  };

  private onPointerUp = (ev: PointerEvent) => {
    this.onPointerRelease();
    if (Math.hypot(ev.clientX - this.downAt.x, ev.clientY - this.downAt.y) > 5) return; // a drag, not a click
    this.cb.onSelect(this.pick(ev));
  };

  private onResize = () => {
    const { clientWidth: w, clientHeight: h } = this.container;
    this.narrow = w < 768 || h <= 520;
    this.applyProjection();
    this.refit();
    const ratio = pixelRatioFor(w, h, window.devicePixelRatio);
    if (ratio !== this.renderer.getPixelRatio()) {
      this.renderer.setPixelRatio(ratio);
      this.bloom.composer.setPixelRatio(ratio);
    }
    this.renderer.setSize(w, h);
    this.bloom.updateSize(w, h);
    this.hotMats.forEach((m) => m.resolution.set(w, h));
    this.focusGlow?.material.resolution.set(w, h);
    this.flashLines.forEach((fl) => fl.mat.resolution.set(w, h));
  };

  private stepMorph() {
    const m = this.morph!;
    const k = Math.min(1, (performance.now() - m.t0) / m.ms);
    const to = this.layouts[this.view];
    const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
    let i = 0;
    const n = this.views.size;
    for (const v of this.views.values()) {
      // Stagger so the boxes stream into place instead of jumping together.
      const delay = 0.3 * (i++ / n);
      const e = ease(Math.min(1, Math.max(0, (k - delay) / 0.7)));
      const lerp = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e, z: a.z + (b.z - a.z) * e });
      v.base = lerp(m.from.get(v.key)!, to.get(v.key)!);
      this.place(v);
      this.labels.move(v.key, this.anchor(v));
    }
    if (k === 1) {
      this.morph = null;
      this.applyStyle();
      this.refreshFocus();
    }
  }

  private loop = () => {
    this.frame = requestAnimationFrame(this.loop);
    const now = performance.now();
    if (!frameDue(now, this.drawnAt, this.inputAt, !!this.flight || !!this.morph || this.pressed)) return;
    this.drawnAt = now;
    const t = this.clock.elapsed();
    columnTime.value = this.reduced.matches ? 0 : t; // the column grain drifts; it stands still under reduced motion
    if (this.flight) {
      const f = this.flight;
      const k = Math.min(1, (performance.now() - f.t0) / f.ms);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; // cubic in-out, as in the Cube
      const at = pathAt(f.from, f.to, e, f.path);
      this.camera.position.copy(at.position);
      this.controls.target.copy(at.target);
      if (k === 1) {
        this.flight = null;
        f.done('done');
      }
    }
    if (this.morph) this.stepMorph();
    if (this.system.group.visible) {
      const key = this.hovered ?? this.selected;
      this.system.animate(t, key, this.reduced.matches);
    }
    this.checkProxy();
    if (this.live.group.visible) this.live.tick(t, this.camera.position, this.reduced.matches);
    const fade = this.articles.group.visible ? this.articles.update(this.camera) : null;
    this.spotlight(t);
    if (t - this.lastLabels > LABEL_EVERY) {
      this.lastLabels = t;
      this.checkEclipse();
      this.refreshLabels();
    }
    this.depthFade(fade);
    const sky = this.photoSky.material;
    // The photo sky recedes in the agents' near-black (V3); eased by time, as frames are paced (#163).
    sky.opacity += (this.photoSkyTarget * (1 - 0.9 * this.visitorMix) - sky.opacity) * easeFor(0.04, Math.min(0.1, Math.max(0, t - this.lastTick)));
    const v = this.selected ? this.views.get(this.selected) : undefined;
    if (v && !v.face) {
      scaleBox(v, 1 + 0.12 * Math.sin(t * 4));
      v.mesh.rotation.y = v.outline.rotation.y = t * 0.8;
    }
    if (this.coastline) coastlineFade(this.coastline, this.camera.position.length());
    this.drawFlashes(t);
    // Entities an agent is fetching: the outline breathes in the agent's colour.
    if (this.live.group.visible)
      for (const key of this.liveEntities.keys()) {
        const b = this.views.get(key);
        if (!b || b === v || b.quiet) continue;
        b.outline.scale.set(b.size, b.height, b.size).multiplyScalar(1.04 * (1.05 + 0.15 * Math.sin(t * 3)));
        b.outline.material.opacity = 0.65 + 0.35 * Math.sin(t * 3);
      }
    // One mechanism for the spin: the camera's auto-rotate, time-based here.
    const dt = Math.min(0.1, t - this.lastTick);
    this.lastTick = t;
    this.applyVisitorLight(dt);
    if (this.view === 'system')
      this.controls.autoRotate = !this.reduced.matches && !this.touring && !this.flight && !this.pressed && !this.hovered && !this.selected && performance.now() - this.touchedAt > SPIN_IDLE_MS;
    // Drift: turn the eye about the line from the globe centre through the
    // target, so its distance from the centre never changes and it cannot dip
    // into the globe; the pair stays in the middle of the frame.
    const d = this.drift;
    if (d && !this.flight && !this.reduced.matches) {
      if (d.kind === 'pair' && this.view === 'graph' && this.controls.target.lengthSq() > 1)
        this.camera.position.applyAxisAngle(this.tmp.copy(this.controls.target).normalize(), DRIFT_SPEED * dt);
      if (d.kind === 'tour') {
        // About the vertical through the target, bounded and easing out.
        const a = TOUR_DRIFT * (1 - Math.exp(-(t - d.t0) / TOUR_DRIFT_S));
        const q = this.tmp.copy(this.camera.position).sub(this.controls.target).applyAxisAngle(UP, d.sign * (a - d.applied));
        d.applied = a;
        this.camera.position.copy(this.controls.target).add(q);
      }
    }
    // Time-based in both views: per call, the spin slowed with the frame rate when idle frames are paced (Codex on #197).
    this.controls.update(dt);
    this.layoutFocus();
    // Author names follow the camera's up, so they stay above their portraits from any angle.
    for (const v of this.views.values()) if (v.face && v.node.class === 'people') this.labels.move(v.key, this.anchor(v));
    const { clientWidth: w, clientHeight: h } = this.container;
    // Labels anchor to the interior entity shells, not the geographic surface. Outside the
    // globe only the wheel's family names read, growing with distance so they stay legible (#88).
    const lod = this.view === 'graph' ? wheelLod(this.camera.position.length(), DOME_R) : 'inside';
    if ((lod === 'close') !== (this.lod === 'close')) {
      this.lod = lod;
      this.applyStyle(); // topic labels gain or drop their counts
    }
    this.lod = lod;
    // controls.update() can leave the view matrix from before its lookAt(); the labels refresh it, so
    // refresh it here too, for every screen box below to share one camera (Codex on #165).
    this.camera.updateMatrixWorld();
    const faces = this.faceRects(w, h);
    // A drawn stand-in (#158): its destination's label shows and moves clear of its badge, a box
    // that holds the badge through the whole hover and stays reserved until the fade-out ends.
    const si = this.live.group.visible ? this.live.standIn : null;
    if ((si?.entity ?? null) !== this.standInKey) {
      this.standInKey = si?.entity ?? null;
      this.applyStyle();
    }
    const siBox = si ? this.ballRect(si.c, si.r, w, h) : null;
    if (siBox) faces.push(siBox);
    const relocate = this.standInKey ? { keys: (k: string) => k === this.standInKey, bounds: this.freeRect(w, h), avoid: siBox ?? undefined } : undefined;
    if (lod === 'middle' || lod === 'far') {
      const px = familyPx(wheelFar(this.camera.position.length(), DOME_R));
      for (const k of this.familyKeys) this.labels.resize(k, px);
      this.labels.update(this.camera, w, h, this.view, this.outsideHide, fade, 1, undefined, faces, relocate);
    } else {
      for (const k of this.familyKeys) this.labels.resize(k, FAMILY_PX[0]);
      this.labels.update(this.camera, w, h, this.view, this.hideLabel, fade, this.view === 'graph' ? THREE.MathUtils.lerp(0.62, 1, this.globeDetail.value) : 1, { counts: this.budgeted, max: this.narrow ? 5 : 8 }, faces, relocate);
    }
    // The ring's names (#181) go after the ordinary labels and keep clear of the selected name. Not of the portraits:
    // another author's face box can sit unseen behind the selected one and would hide a name for nothing.
    const named = this.selected ? this.labels.placed(this.selected) : null;
    this.couplingRing.layoutLabels(this.camera, w, h, this.freeRect(w, h), named ? [named] : []);
    this.sky.position.copy(this.camera.position);
    this.bloom.composer.render();
    this.renderer.autoClear = false;
    this.renderer.clearDepth();
    this.renderer.render(this.labelScene, this.camera);
    this.renderer.autoClear = true;
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    for (const type of INPUT_EVENTS) window.removeEventListener(type, this.onInput, { capture: true });
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.cancelFlight();
    const el = this.renderer.domElement;
    el.removeEventListener('pointermove', this.onPointerMove);
    el.removeEventListener('pointerdown', this.onPointerDown);
    el.removeEventListener('pointerup', this.onPointerUp);
    el.removeEventListener('pointercancel', this.onPointerRelease);
    el.removeEventListener('pointerleave', this.onPointerLeave);
    window.removeEventListener('resize', this.onResize);
    for (const { line, mat } of this.flashLines.values()) {
      line.geometry.dispose();
      mat.dispose();
    }
    for (const dot of this.flashDots.values()) dot.material.dispose();
    this.skyFog.dispose();
    this.couplingRing.dispose();
    this.flashDotTex?.dispose();
    this.flashDotTex = null;
    this.flashGroup.clear();
    this.flashLines.clear();
    this.flashDots.clear();
    this.flashTopics.clear();
    this.controls.dispose();
    this.bloom.dispose();
    this.renderer.dispose();
    el.remove();
  }
}

/** Size a cylinder: diameter b.size, height b.height, times k; the outline sits just outside. */
function scaleBox(b: Box, k: number) {
  b.mesh.scale.set(b.size * k, b.height * k, b.size * k);
  b.outline.scale.copy(b.mesh.scale).multiplyScalar(1.04);
}

const WHEEL_CENTRE: Vec3 = { x: 0, y: 0, z: 0 };
/** Page input that counts as attended viewing (#163). */
const INPUT_EVENTS = ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchstart'] as const;
/** From outside the globe only the wheel's family names read (#88). */

/** The topic wheel's article scale: a flat disc whose bands fade in along a log10 scale (#27). */
function articleDisc(r0: number, r1: number, max: number, detail: { value: number }): THREE.Mesh {
  const geo = new THREE.RingGeometry(r0, r1, 160, 1);
  geo.rotateX(-Math.PI / 2);
  const material = new THREE.ShaderMaterial({
    uniforms: { uR0: { value: r0 }, uR1: { value: r1 }, uLogMax: { value: Math.log10(1 + max) }, uDetail: detail, uColor: { value: new THREE.Color('#d4d4d4') } },
    vertexShader: `
      varying vec2 vXZ;
      void main() {
        vXZ = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
      }`,
    fragmentShader: `
      uniform float uR0; uniform float uR1; uniform float uLogMax; uniform float uDetail; uniform vec3 uColor;
      varying vec2 vXZ;
      void main() {
        float t = clamp( ( length( vXZ ) - uR0 ) / ( uR1 - uR0 ), 0.0, 1.0 );
        float v = max( pow( 10.0, t * uLogMax ) - 1.0, 1.0 );
        float lg = log( v ) / log( 10.0 );
        float decade = fract( lg );                      // 0 at 1, 10, 100 ... rising to the next
        float step = fract( v / pow( 10.0, floor( lg ) ) ); // 0 at each 1, 2, 3 ... of the decade
        float a = ( 0.008 + 0.026 * t ) * ( 0.25 + 0.45 * decade + 0.3 * step );
        gl_FragColor = vec4( uColor, a * mix( 0.15, 1.0, uDetail ) );
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const disc = new THREE.Mesh(geo, material);
  disc.position.y = -0.02; // just under the grid lines and the cylinder bases
  disc.renderOrder = -1;
  return disc;
}

/** A glow that brightens toward the globe's edge (orange, jade in the agents' light); front faces only, so it vanishes once the camera is inside. */
function rimGlow(radius: number, color: string): THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  const material = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uA: { value: RIM_A.reader }, uPow: { value: RIM_POW } },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        vec4 mv = modelViewMatrix * vec4( position, 1.0 );
        vNormal = normalize( normalMatrix * normal );
        vView = normalize( -mv.xyz );
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uA;
      uniform float uPow;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        // Clamped: the dot of two unit vectors can round past 1, and pow() of a negative base
        // is NaN, which the bloom pass smears over the whole frame (a one-frame black blink).
        float rim = pow( clamp( 1.0 - dot( normalize( vNormal ), normalize( vView ) ), 0.0, 1.0 ), uPow );
        gl_FragColor = vec4( uColor, rim * uA );
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 96, 64), material);
  mesh.renderOrder = -3;
  return mesh;
}
