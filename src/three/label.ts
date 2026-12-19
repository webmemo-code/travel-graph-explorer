// Labels: camera-facing text drawn at a constant pixel size, with overlap
// culling so a dense region shows its most important names instead of a smear.
// Priority decides who wins; the rest reappear as the camera moves.
//
// Level of detail: every label has a tier. Tier 0 (continents, the main
// countries, people, the most local topics) is a pill and always eligible;
// tier 1 (other countries, topics, companies) and tier 2 (regions, sights,
// trips) are plain text that only appear once the camera is near them, and
// every label fades with depth like the tiles behind it.
import * as THREE from 'three';
import type { Vec3 } from '../data/model';

const RES = 2; // canvas supersampling for crisp text on high-DPI screens

/** How near (world units) the camera must be for a tier to show. */
const REACH = [Infinity, 100, 55];
/** Full opacity and relative size per tier. */
const ALPHA = [1, 0.85, 0.7];
const SCALE = [1, 0.92, 0.85];

export function makeLabel(
  text: string,
  { color = '#ffffff', opacity = 1, plain = false }: { color?: string; opacity?: number; plain?: boolean } = {},
): THREE.Sprite {
  const size = 28 * RES;
  const font = `500 ${size}px "Segoe UI", system-ui, sans-serif`;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = font;
  const pad = size * 0.5;
  canvas.width = Math.ceil(ctx.measureText(text).width + pad * 2);
  canvas.height = Math.ceil(size * 1.6);
  ctx.font = font;
  if (plain) {
    // No pill: a soft shadow keeps the text readable over the tiles.
    ctx.shadowColor = 'rgba(0, 0, 0, 0.95)';
    ctx.shadowBlur = size * 0.25;
  } else {
    ctx.fillStyle = 'rgba(16, 16, 16, 0.28)';
    ctx.beginPath();
    ctx.roundRect(0, 0, canvas.width, canvas.height, canvas.height / 2);
    ctx.fill();
  }
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, pad, canvas.height / 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, opacity, depthTest: false, depthWrite: false, sizeAttenuation: false }),
  );
  sprite.center.set(0.5, 0);
  sprite.userData.aspect = canvas.width / canvas.height;
  return sprite;
}

interface Item {
  sprite: THREE.Sprite;
  text: string;
  pos: Vec3;
  priority: number;
  px: number;
  views: string[];
  /** Never culled: a few structural labels must always read. */
  always: boolean;
  tier: number;
  /** Wheel labels (#88): pushed down on a clash instead of hidden. */
  nudge: boolean;
  /** Anchor beside the label's point, on the side away from this pivot's screen position. */
  pivot: Vec3 | null;
  /** Where the last update placed it, in pixels; null when it was hidden. */
  rect: Rect | null;
}

/** How many times a nudged label may step down past a clash before it gives up. */
const NUDGES = 12;
/** Gap in pixels between a side-anchored label and its point. */
const SIDE_GAP = 7;

export class Labels {
  group = new THREE.Group();
  private items = new Map<string, Item>();
  private ndc = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private at = new THREE.Vector3();
  private pv = new THREE.Vector3();

  /** Create, update or (text = null) remove a label. */
  set(
    key: string,
    text: string | null,
    pos: Vec3,
    priority: number,
    opts: { px?: number; color?: string; views?: string[]; always?: boolean; tier?: number; nudge?: boolean; pivot?: Vec3 } = {},
  ) {
    const tier = opts.tier ?? 0;
    const old = this.items.get(key);
    if (old && (!text || old.text !== text || (old.tier === 0) !== (tier === 0))) {
      this.group.remove(old.sprite);
      old.sprite.material.map?.dispose();
      old.sprite.material.dispose();
      this.items.delete(key);
    }
    if (!text) return;
    const item = this.items.get(key);
    if (item) {
      item.pos = pos;
      item.priority = priority;
      if (opts.px) item.px = opts.px;
      item.tier = tier;
      item.nudge = !!opts.nudge;
      item.pivot = opts.pivot ?? null;
      return;
    }
    const sprite = makeLabel(text, { color: opts.color, plain: tier > 0 });
    // Hidden until update() first sizes and places it (#168): a new sprite sits at the origin at
    // full scale, which drew a huge stray label for up to one label pass.
    sprite.visible = false;
    this.group.add(sprite);
    this.items.set(key, { sprite, text, pos, priority, px: opts.px ?? 15, views: opts.views ?? [], always: !!opts.always, tier, nudge: !!opts.nudge, pivot: opts.pivot ?? null, rect: null });
  }

  /**
   * Labels shown first and whole whatever else is on screen, as if `always`: the agent's caption
   * during an interior shot (Codex on #142). Replaces the previous set.
   */
  hold(keys: string[]) {
    this.held = new Set(keys);
  }
  private held = new Set<string>();

  /** Change a label's pixel height without redrawing it. */
  resize(key: string, px: number) {
    const item = this.items.get(key);
    if (item) item.px = px;
  }

  move(key: string, pos: Vec3) {
    const item = this.items.get(key);
    if (item) item.pos = pos;
  }

  /** A label's anchor and its box in pixels at full emphasis, as update() sizes it; null when there is none. */
  box(key: string): { at: Vec3; w: number; h: number } | null {
    const it = this.items.get(key);
    if (!it) return null;
    const h = it.px * 1.6 * SCALE[it.tier];
    return { at: { ...it.pos }, w: h * it.sprite.userData.aspect, h: h + 6 };
  }

  /** The pixel box the last update placed a label in; null when it is hidden or missing. */
  placed(key: string): Rect | null {
    return this.items.get(key)?.rect ?? null;
  }

  keys(): string[] {
    return [...this.items.keys()];
  }

  /**
   * Size every label to its pixel height and hide the ones that would overlap,
   * that `hide` rejects, or whose tier the camera is too far away for. `fade`
   * is the dome's depth band: labels behind it dim like the tiles do.
   */
  update(
    camera: THREE.PerspectiveCamera,
    w: number,
    h: number,
    view: string,
    hide?: (key: string, pos: Vec3) => boolean,
    fade?: { from: number; far: number } | null,
    prominence = 1,
    // At most `max` placed labels for which `counts` is true; spent only on labels
    // that actually show, highest priority first.
    budget?: { counts: (key: string) => boolean; max: number },
    // Screen boxes no label may cover, such as the authors' portraits (#88).
    obstacles: Rect[] = [],
    // Labels that move around a clash instead of hiding (#158), placed only inside `bounds` (the HUD's free area).
    relocate?: { keys: (key: string) => boolean; bounds: Rect; avoid?: Rect },
  ) {
    const moved = new Set<string>();
    let spent = 0;
    const k = 2 / (camera.projectionMatrix.elements[5] * h); // sprite scale per pixel, sizeAttenuation off
    const placed: Rect[] = [...obstacles];
    camera.getWorldDirection(this.fwd);
    const rank = (key: string, it: Item) => it.priority + (this.held.has(key) ? 1e9 : 0);
    for (const [key, it] of [...this.items].sort((a, b) => rank(b[0], b[1]) - rank(a[0], a[1]))) {
      const s = it.sprite;
      const always = it.always || this.held.has(key);
      s.position.set(it.pos.x, it.pos.y, it.pos.z);
      const inView = !it.views.length || it.views.includes(view);
      this.ndc.set(it.pos.x, it.pos.y, it.pos.z).project(camera);
      this.at.set(it.pos.x, it.pos.y, it.pos.z).sub(camera.position);
      const tooFar = !always && this.at.length() > REACH[it.tier];
      if (!inView || tooFar || (!always && hide?.(key, it.pos)) || this.ndc.z > 1 || Math.abs(this.ndc.x) > 1.1 || Math.abs(this.ndc.y) > 1.1) {
        s.visible = false;
        it.rect = null;
        continue;
      }
      const depth = fade ? THREE.MathUtils.smoothstep(this.at.dot(this.fwd), fade.from, fade.far) : 0;
      const emphasis = always ? 1 : prominence;
      s.material.opacity = ALPHA[it.tier] * (1 - 0.6 * depth) * emphasis;
      const hPx = it.px * 1.6 * SCALE[it.tier] * THREE.MathUtils.lerp(0.85, 1, emphasis);
      const wPx = hPx * s.userData.aspect;
      const ax = ((this.ndc.x + 1) / 2) * w;
      const side = it.pivot ? this.sideOf(ax, it.pivot, camera, w) : 0;
      const x = side > 0 ? ax + SIDE_GAP : side < 0 ? ax - SIDE_GAP - wPx : ax - wPx / 2;
      const y = ((1 - this.ndc.y) / 2) * h - (side ? hPx / 2 : hPx + 6);
      const anchorY = ((1 - this.ndc.y) / 2) * h;
      const movable = !always && !side && !it.nudge && !!relocate?.keys(key);
      let rect: Rect | null;
      if (movable) {
        // Above its point if that is clear and inside the free area, else below, right, left (#158);
        // a slot already taken is kept while it still qualifies, so the label does not flip back and forth.
        const boxes = around(ax, anchorY, wPx, hPx, relocate!.avoid);
        const slot = pickSlot(boxes, placed, relocate!.bounds, this.slots.get(key));
        rect = slot === null ? null : boxes[slot];
        if (slot === null) this.slots.delete(key);
        else this.slots.set(key, slot);
        moved.add(key);
      } else rect = it.nudge && !always ? nudgeDown([x, y, x + wPx, y + hPx], placed, w, h) : ([x, y, x + wPx, y + hPx] as Rect);
      const clash = !always && !!rect && hits(rect, placed);
      const counted = !always && !!budget?.counts(key);
      const over = counted && spent >= budget!.max;
      s.visible = !!rect && !clash && !over;
      it.rect = s.visible ? rect : null;
      if (!rect || clash || over) continue;
      if (counted) spent++;
      placed.push(rect);
      s.scale.set(hPx * s.userData.aspect * k, hPx * k, 1);
      // The sprite's anchor point sits at `center` (0..1 of its box); shift it so the box lands on `rect`.
      s.center.set((ax - rect[0]) / wPx, (rect[3] - anchorY) / hPx);
    }
    // A label that stops relocating starts over from above its point next time.
    for (const k of [...this.slots.keys()]) if (!moved.has(k)) this.slots.delete(k);
  }

  /** Which slot (SLOTS) a relocated label took in the last update; null when it was not relocated or hidden. */
  slot(key: string): number | null {
    return this.slots.get(key) ?? null;
  }
  private slots = new Map<string, number>();

  /** +1 when the point lies right of the pivot on screen, -1 left, 0 near straight above or below it. */
  private sideOf(ax: number, pivot: Vec3, camera: THREE.PerspectiveCamera, w: number): number {
    const px = ((this.pv.set(pivot.x, pivot.y, pivot.z).project(camera).x + 1) / 2) * w;
    return Math.abs(ax - px) < 0.02 * w ? 0 : ax > px ? 1 : -1;
  }
}

export type Rect = [number, number, number, number];

/**
 * The screen box of what is drawn of the convex hull of `points` (#158): the part in front of the
 * near plane, cut there. Dropping the points behind it instead would under-count a shape the
 * camera is passing through, since its edges cross the plane between them. Null when all of it
 * lies behind. The camera's matrices must be current.
 */
export function screenRect(points: THREE.Vector3[], camera: THREE.PerspectiveCamera, w: number, h: number): Rect | null {
  const near = -camera.near;
  const view = points.map((p) => p.clone().applyMatrix4(camera.matrixWorldInverse));
  const front = view.filter((v) => v.z <= near);
  if (!front.length) return null;
  const drawn = [...front];
  // Every segment between two points lies in the hull, and every hull edge is one: their crossings bound the cut.
  for (const a of front) for (const b of view) if (b.z > near) drawn.push(a.clone().lerp(b, (near - a.z) / (b.z - a.z)));
  const xs: number[] = [];
  const ys: number[] = [];
  for (const v of drawn) {
    const n = v.applyMatrix4(camera.projectionMatrix);
    xs.push(((n.x + 1) / 2) * w);
    ys.push(((1 - n.y) / 2) * h);
  }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

const hits = (r: Rect, placed: Rect[]) => placed.some((o) => r[0] < o[2] && r[2] > o[0] && r[1] < o[3] && r[3] > o[1]);

/**
 * Step a box down below whatever it hits, up to NUDGES times. Null when it
 * still clashes, or when it does not fit inside the w x h viewport: an
 * off-screen label must not take a place or a budget slot from one that reads.
 */
export function nudgeDown(r: Rect, placed: Rect[], w = Infinity, h = Infinity): Rect | null {
  let box: Rect = [...r];
  const fits = (b: Rect) => b[0] >= 0 && b[1] >= 0 && b[2] <= w && b[3] <= h;
  for (let n = 0; n <= NUDGES; n++) {
    const hit = placed.find((o) => box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1]);
    if (!hit) return fits(box) ? box : null;
    const dy = hit[3] + 1 - box[1];
    box = [box[0], box[1] + dy, box[2], box[3] + dy];
  }
  return null;
}

/** The slots a relocated label tries (#158), in order: above its point (the usual place), below, right, left. */
export const SLOTS = ['above', 'below', 'right', 'left'] as const;

/**
 * A label box of w x h pixels in each of SLOTS around the point (ax, ay), in pixels. With `avoid`
 * (the stand-in's badge, #158), below, right and left start clear of that box: a point behind the
 * badge would otherwise leave every slot on it. Above stays the usual place.
 */
export function around(ax: number, ay: number, w: number, h: number, avoid?: Rect): Rect[] {
  const below = Math.max(ay + 6, avoid ? avoid[3] + 4 : -Infinity);
  const right = Math.max(ax + SIDE_GAP, avoid ? avoid[2] + 4 : -Infinity);
  const left = Math.min(ax - SIDE_GAP, avoid ? avoid[0] - 4 : Infinity);
  return [
    [ax - w / 2, ay - h - 6, ax + w / 2, ay - 6],
    [ax - w / 2, below, ax + w / 2, below + h],
    [right, ay - h / 2, right + w, ay + h / 2],
    [left - w, ay - h / 2, left, ay + h / 2],
  ];
}

/**
 * The slot a relocated label takes (#158): the one it held last frame while that still
 * qualifies, else the first in order that does. A slot qualifies when its box lies inside
 * `bounds` (the HUD's free area) and clear of every placed box. Null when none does.
 */
export function pickSlot(boxes: Rect[], placed: Rect[], bounds: Rect, prev?: number): number | null {
  const ok = (r: Rect) => r[0] >= bounds[0] && r[1] >= bounds[1] && r[2] <= bounds[2] && r[3] <= bounds[3] && !hits(r, placed);
  if (prev !== undefined && boxes[prev] && ok(boxes[prev])) return prev;
  const i = boxes.findIndex(ok);
  return i < 0 ? null : i;
}
