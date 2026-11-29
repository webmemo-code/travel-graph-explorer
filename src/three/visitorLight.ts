// Two lights (#88): the globe takes the colour of whoever arrived last. A
// reader keeps today's orange globe; an AI agent turns the shine jade, fades the
// land and the country bars, and brings the topic wheel forward. A switch holds
// for HOLD_S, so a busy minute does not flicker; an arrival during the hold waits
// and takes over once the hold ends. Pure timing; GraphScene draws it.

export type Visitor = 'reader' | 'agent';

/** Seconds a new light holds before another arrival may switch it. */
export const HOLD_S = 3;
/** Easing rate per second towards the target light (about a second to settle). */
export const EASE_PER_S = 2.4;

export class VisitorLight {
  /** 0 = readers' orange light, 1 = agents' jade light; eased towards `target`. */
  mix = 0;
  target = 0;
  private holdUntil = -Infinity;
  /** The latest arrival during a hold; applied when the hold ends. */
  private pending: Visitor | null = null;

  /** A new arrival at time `now` (seconds). Returns whether it set the light now; during a hold it waits instead. */
  arrive(visitor: Visitor, now: number): boolean {
    if (now < this.holdUntil) {
      this.pending = visitor;
      return false;
    }
    this.pending = null;
    this.target = visitor === 'agent' ? 1 : 0;
    this.holdUntil = now + HOLD_S;
    return true;
  }

  /**
   * Arrivals of one poll. Reader rows carry no timestamps, so when both kinds are
   * new, the order is a policy: readers first, agents last, so the agents' light
   * shows once the readers' hold ends and stays until the next arrival.
   */
  arriveAll(kinds: { reader: boolean; agent: boolean }, now: number) {
    if (kinds.reader) this.arrive('reader', now);
    if (kinds.agent) this.arrive('agent', now);
  }

  /** Back to the readers' light at once, with nothing waiting (live switched off). */
  reset() {
    this.mix = this.target = 0;
    this.holdUntil = -Infinity;
    this.pending = null;
  }

  /** Advance to time `now` by `dt` seconds; reduced motion jumps straight to the target. Returns the new mix. */
  step(dt: number, now: number, reduced = false): number {
    if (this.pending && now >= this.holdUntil) this.arrive(this.pending, now);
    this.mix = reduced ? this.target : this.mix + (this.target - this.mix) * Math.min(1, dt * EASE_PER_S);
    return this.mix;
  }
}
