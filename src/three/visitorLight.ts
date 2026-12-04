// Two lights (#88, #107): the globe takes the colour of the most recent visitor
// and keeps it until a different one arrives. A reader keeps today's orange
// globe; an AI agent turns the shine jade, fades the land and the country bars,
// and brings the topic wheel forward. No hold: a switch takes effect at once,
// and only the easing (about a second) softens it. Pure timing; GraphScene draws it.

export type Visitor = 'reader' | 'agent';

/** Easing rate per second towards the target light (about a second to settle). */
export const EASE_PER_S = 2.4;

export class VisitorLight {
  /** 0 = readers' orange light, 1 = agents' jade light; eased towards `target`. */
  mix = 0;
  target = 0;

  /** The most recent visitor: its light, at once. */
  show(visitor: Visitor) {
    this.target = visitor === 'agent' ? 1 : 0;
  }

  /** Back to the readers' light at once (live switched off). */
  reset() {
    this.mix = this.target = 0;
  }

  /** Advance by `dt` seconds; reduced motion jumps straight to the target. Returns the new mix. */
  step(dt: number, reduced = false): number {
    this.mix = reduced ? this.target : this.mix + (this.target - this.mix) * Math.min(1, dt * EASE_PER_S);
    return this.mix;
  }
}
