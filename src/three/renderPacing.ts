/**
 * Rendering load for unattended viewing (#163): a pixel budget, a slower frame rate once nobody
 * is interacting, and a clock that stops while the tab is hidden.
 */

/** Device pixels per frame at most: 6 MP keeps laptops near full sharpness and caps 2x on large monitors. */
export const PIXEL_BUDGET = 6_000_000;
/** Frames per second when unattended; interaction, flights and morphs get every frame. */
export const IDLE_FPS = 30;
/** How long after the last input the scene counts as unattended. */
export const IDLE_AFTER_MS = 5000;
/** rAF jitter allowance, so a 60 Hz display reliably draws every second frame at 30 fps. */
const SLACK_MS = 4;

/** The pixel ratio for a w×h CSS-pixel canvas: the device's, at most 2, and within PIXEL_BUDGET; never below 1. */
export function pixelRatioFor(w: number, h: number, dpr: number, budget = PIXEL_BUDGET): number {
  const full = Math.min(dpr, 2);
  if (w <= 0 || h <= 0) return full;
  return Math.max(Math.min(1, full), Math.min(full, Math.sqrt(budget / (w * h))));
}

/** Whether this animation frame should draw. `busy`: a flight, morph or held pointer runs now. */
export function frameDue(now: number, drawnAt: number, inputAt: number, busy: boolean): boolean {
  if (busy || now - inputAt < IDLE_AFTER_MS) return true;
  return now - drawnAt >= 1000 / IDLE_FPS - SLACK_MS;
}

/**
 * Seconds since start, not counting time paused. THREE.Clock keeps counting while a tab is hidden,
 * so every time-based animation jumped on return; its start() would reset to 0 instead.
 */
export class SceneClock {
  private readonly now: () => number;
  private readonly t0: number;
  private pausedAt: number | null = null;
  private pausedMs = 0;

  constructor(now: () => number = () => performance.now()) {
    this.now = now;
    this.t0 = now();
  }

  elapsed(): number {
    const at = this.pausedAt ?? this.now();
    return (at - this.t0 - this.pausedMs) / 1000;
  }

  pause(): void {
    if (this.pausedAt === null) this.pausedAt = this.now();
  }

  /** Resume; returns how long it was paused, in ms (0 if it was running). */
  resume(): number {
    if (this.pausedAt === null) return 0;
    const gap = this.now() - this.pausedAt;
    this.pausedMs += gap;
    this.pausedAt = null;
    return gap;
  }
}

/** A per-frame ease `rate` (as tuned at 60 fps) made time-based: the fraction to close in `dt` seconds. */
export function easeFor(rate: number, dt: number): number {
  return 1 - Math.pow(1 - rate, dt * 60);
}

/**
 * How far to shift a clip started at `t0` (performance.now() ms) after the tab was hidden from
 * `hiddenFrom` to `hiddenTo`: only by the hidden time it lived through. A clip from before the hide
 * shifts by the whole gap; one started while hidden starts over at `hiddenTo`; a later one not at all.
 */
export function hiddenShift(t0: number, hiddenFrom: number, hiddenTo: number): number {
  return Math.max(0, hiddenTo - Math.max(t0, hiddenFrom));
}
