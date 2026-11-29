// Two lights (#88): the globe takes the colour of whoever arrived last. A
// reader keeps today's orange globe; an AI agent turns the shine blue, fades the
// land and the country bars, and brings the topic wheel forward. A switch holds
// for HOLD_S, so a busy minute does not flicker. Pure timing; GraphScene draws it.

export type Visitor = 'reader' | 'agent';

/** Seconds a new light holds before another arrival may switch it. */
export const HOLD_S = 3;
/** Easing rate per second towards the target light (about a second to settle). */
export const EASE_PER_S = 2.4;

export class VisitorLight {
  /** 0 = readers' orange light, 1 = agents' blue light; eased towards `target`. */
  mix = 0;
  target = 0;
  private holdUntil = -Infinity;

  /** A new arrival at time `now` (seconds). Returns whether it set the light; a held light ignores it. */
  arrive(visitor: Visitor, now: number): boolean {
    if (now < this.holdUntil) return false;
    this.target = visitor === 'agent' ? 1 : 0;
    this.holdUntil = now + HOLD_S;
    return true;
  }

  /** Advance by `dt` seconds; reduced motion jumps straight to the target. Returns the new mix. */
  step(dt: number, reduced = false): number {
    this.mix = reduced ? this.target : this.mix + (this.target - this.mix) * Math.min(1, dt * EASE_PER_S);
    return this.mix;
  }
}
