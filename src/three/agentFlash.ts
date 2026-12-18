// A new AI agent fetch flashes what it retrieves (#80). From outside the globe
// the entity is out of sight, so its country's border (places) or its cylinder
// (topics) flickers in the agent's colour, then fades to a faint glow that
// stays while the agent is in the feed. Pure timing and queueing here; the
// drawing lives in GraphScene.

/** Seconds of flicker, then of fade down to the floor. */
export const FLICKER_S = 1.2;
export const FADE_S = 1.5;
/** What stays visible while the agent is still around. */
export const FLOOR = 0.15;
/** Flashes at once; more wait their turn. */
export const MAX_ACTIVE = 4;
/** Seconds between two starts, so a batch (e.g. on load) flashes one after another. */
export const STAGGER_S = 0.4;

// The HUD's former row flick (before #170): opacity steps at these fractions.
const STEPS: [number, number][] = [[0, 0.2], [0.2, 1], [0.35, 0.45], [0.55, 1], [0.7, 0.75], [1, 1]];

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Opacity factor `s` seconds after a flash started (negative: not yet). Reduced motion: a plain fade-in to the floor. */
export function envelope(s: number, reduced = false): number {
  if (s < 0) return 0;
  if (reduced) return FLOOR * smoothstep(0, 0.6, s);
  if (s < FLICKER_S) {
    const f = s / FLICKER_S;
    let v = STEPS[0][1];
    for (const [at, o] of STEPS) if (f >= at) v = o;
    return v;
  }
  return 1 - (1 - FLOOR) * smoothstep(0, FADE_S, s - FLICKER_S);
}

/**
 * How amber a flash is at envelope value `e` (#88): fully amber at the peak, none
 * at `floor`, so a topic settles into its tier colour; a border (floor
 * BORDER_TINT_FLOOR) shows the operator's brand colour for the second half of its fade.
 */
export function touchTint(e: number, floor = FLOOR): number {
  return Math.min(1, Math.max(0, (e - floor) / (1 - floor)));
}

/** Seconds a topic's amber cue takes to settle under reduced motion. */
export const TOUCH_REDUCED_S = 1.5;

/**
 * A topic flash's amber weight `s` seconds after it started (#88). With motion it
 * follows the flicker envelope (touchTint). Under reduced motion the opacity only
 * rises to the floor, where touchTint is zero, so the tint gets its own plain
 * fade: amber at the start, the tier colour after TOUCH_REDUCED_S.
 */
export function touchAt(s: number, reduced = false): number {
  if (s < 0) return 0;
  if (reduced) return 1 - smoothstep(0, TOUCH_REDUCED_S, s);
  return touchTint(envelope(s));
}

/** Seconds a wheel sector's amber takes to come in under reduced motion. */
export const SECTOR_ONSET_S = 0.4;

/** The reduced-motion sector cue's peak: as bright as before #193, no brighter (Codex on #194). */
export const REDUCED_SECTOR_PEAK = 0.83;

/** Seconds a wheel sector's amber takes to swell in with motion (#193). */
export const SECTOR_RISE_S = 0.25;

/**
 * A wheel sector's amber weight `s` seconds after its topic's flash started (#110).
 * The sector is a large cue and draws the strongest of its topics' cues, so it never
 * steps (#193): stepped cues starting 0.4-0.6 s apart added up to four rises in about
 * a second (Codex on #191). With motion it swells in over SECTOR_RISE_S, holds while
 * the topic flickers, then fades with it; a cue starting during another's hold adds no
 * rise. Under reduced motion it never jumps to full amber: it comes in over
 * SECTOR_ONSET_S and settles with the topic by TOUCH_REDUCED_S.
 */
export function sectorTouchAt(s: number, reduced = false): number {
  if (s < 0) return 0;
  // Reduced motion: up to REDUCED_SECTOR_PEAK over SECTOR_ONSET_S, a short hold, down by
  // TOUCH_REDUCED_S with the topic; the hold keeps cues 0.4 s apart from each adding a rise.
  if (reduced)
    return REDUCED_SECTOR_PEAK * (s < SECTOR_ONSET_S ? smoothstep(0, SECTOR_ONSET_S, s) : 1 - smoothstep(SECTOR_ONSET_S + 0.2, TOUCH_REDUCED_S, s));
  return s < FLICKER_S ? smoothstep(0, SECTOR_RISE_S, s) : touchAt(s);
}

/** Border envelope value below which a border shows its brand colour without amber. */
export const BORDER_TINT_FLOOR = 0.5;

/** A country border fades out over this many seconds, to nothing. */
export const BORDER_FADE_S = 2;

/**
 * Border opacity `s` seconds after its flash started (#83): a half cosine from 1
 * down to 0, flat at both ends so it neither lingers at the top nor snaps off at
 * the bottom. No flicker, no floor.
 */
export function borderEnvelope(s: number): number {
  if (s < 0 || s >= BORDER_FADE_S) return 0;
  return 0.5 * (1 + Math.cos(Math.PI * (s / BORDER_FADE_S)));
}

/**
 * A follow flight to an agent's target ended (#85): only one that arrived
 * restarts the target's flash, so the border fades in front of the camera
 * instead of during the 2.4 s flight. A cancelled or refused flight leaves the
 * queue alone: no late flash. Returns whether it restarted.
 */
export function flashOnArrival(queue: FlashQueue, key: string | null, result: 'done' | 'cancelled' | 'refused', now: number): boolean {
  return result === 'done' && key !== null && queue.restart(key, now);
}

export type FlashKind = 'country' | 'topic';

export interface FlashRow {
  id: string;
  key: string;
  kind: FlashKind;
  color: string;
  site: string;
  age: number;
}

export interface Flash {
  key: string;
  kind: FlashKind;
  /** The freshest current fetch, overall and per blog. */
  color: string;
  siteColors: Map<string, string>;
  start: number | null;
  /**
   * When the wheel sector's cue started (#193): a camera landing restarts `start` for
   * the cylinder but leaves a running sector cue alone, so the sector never snaps off
   * and back on (Codex on #194).
   */
  sectorStart: number | null;
  pending: boolean;
}

/** How long a sector cue runs: swell and hold through the flicker, then the fade. */
export const SECTOR_LIFE_S = FLICKER_S + FADE_S;

/** Coalesce new rows by target, then stagger the flashes as slots free up. */
export class FlashQueue {
  readonly flashes = new Map<string, Flash>();
  private previousRows = new Set<string>();
  private lastStart = -Infinity;

  /** Feed membership and colors reflect this snapshot. Animation timing persists independently. */
  sync(rows: FlashRow[]) {
    const current = new Map<string, FlashRow[]>();
    for (const row of rows) {
      const group = current.get(row.key);
      if (group) group.push(row);
      else current.set(row.key, [row]);
    }
    for (const key of this.flashes.keys()) if (!current.has(key)) this.flashes.delete(key);
    for (const [key, group] of current) {
      group.sort((a, b) => a.age - b.age);
      const { kind, color } = group[0];
      const siteColors = new Map<string, string>();
      for (const row of group) if (!siteColors.has(row.site)) siteColors.set(row.site, row.color);
      const pending = group.some((row) => !this.previousRows.has(row.id));
      const flash = this.flashes.get(key);
      if (flash) {
        flash.color = color;
        flash.siteColors = siteColors;
        flash.pending ||= pending;
      } else {
        this.flashes.set(key, { key, kind, color, siteColors, start: null, sectorStart: null, pending });
      }
    }
    this.previousRows = new Set(rows.map((row) => row.id));
    if (!rows.length) this.lastStart = -Infinity;
  }

  /**
   * Start `key`'s flash at `now` whatever the queue says (#85): the camera has
   * just arrived to show it. False when no listed fetch points at `key`.
   */
  restart(key: string, now: number): boolean {
    const f = this.flashes.get(key);
    if (!f) return false;
    f.start = now;
    if (f.sectorStart === null || now - f.sectorStart >= SECTOR_LIFE_S) f.sectorStart = now;
    f.pending = false;
    return true;
  }

  /**
   * Start queued flashes as slots free up; call once per frame with the clock in seconds.
   * `startable` holds back flashes nobody could see right now (#110): they stay queued.
   */
  update(now: number, startable: (f: Flash) => boolean = () => true) {
    const flickering = [...this.flashes.values()].filter((f) => f.start !== null && now - f.start < FLICKER_S).length;
    let free = MAX_ACTIVE - flickering;
    for (const f of this.flashes.values()) {
      if (free <= 0 || now - this.lastStart < STAGGER_S) break;
      if (!f.pending || (f.start !== null && now - f.start < FLICKER_S) || !startable(f)) continue;
      f.start = now;
      f.sectorStart = now;
      f.pending = false;
      this.lastStart = now;
      free--;
    }
  }
}
