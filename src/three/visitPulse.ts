// The live-visit highlight on the globe (#176): an entity a reader or agent is
// visiting now pulses in its colour. It used to flicker on and off at 6-10 Hz,
// above the 3 Hz limit of WCAG 2.3.1 (Three Flashes or Below Threshold); now it
// breathes between PULSE_LOW and full colour at PULSE_HZ, and never goes dark.
// Under reduced motion it holds full colour.

/** Pulse rate range in Hz; each entity takes its own rate from its key, so a cluster does not beat in step. */
export const PULSE_HZ: [number, number] = [0.9, 1.4];
/** The pulse's trough: the entity keeps most of its colour, so each cycle is a soft swell, not a flash. */
export const PULSE_LOW = 0.55;

/** Highlight 0..1 at time `t` (s) for an entity with stable `seed` in [0, 1). */
export function visitPulse(t: number, seed: number, reduced = false): number {
  if (reduced) return 1;
  const hz = PULSE_HZ[0] + (PULSE_HZ[1] - PULSE_HZ[0]) * seed;
  const wave = 0.5 + 0.5 * Math.cos(2 * Math.PI * (hz * t + seed));
  return PULSE_LOW + (1 - PULSE_LOW) * wave;
}
