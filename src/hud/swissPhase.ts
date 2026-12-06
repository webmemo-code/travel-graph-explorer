// Life of the Swiss lens inset (#130), as a pure reducer so every path is testable.
//
//   closed --open--> open --not eligible--> leaving --5 s, not held--> fading --faded--> closed
//                     ^                        |
//                     +------ eligible --------+   (a poll can bring Swiss-only traffic back)
//
// While leaving, the inset says why it is about to go; it never fades while the
// pointer or keyboard focus is inside it (held). Closing (✕, Esc, the button)
// works from any state.

export type Phase = 'closed' | 'open' | 'leaving' | 'fading';

export interface SwissState {
  phase: Phase;
  /** Pointer or focus inside the inset: the fade waits. */
  held: boolean;
  /** The leaving notice has been up long enough; fade as soon as nothing holds it. */
  expired: boolean;
}

export type SwissEvent =
  | { type: 'open'; eligible: boolean }
  | { type: 'close' }
  | { type: 'eligible'; eligible: boolean }
  | { type: 'hold'; held: boolean }
  | { type: 'expire' }
  | { type: 'faded' };

export const SWISS_CLOSED: SwissState = { phase: 'closed', held: false, expired: false };

/** How long the leaving notice stays before the inset fades, in ms. */
export const LEAVE_MS = 5000;

export function swissPhase(s: SwissState, e: SwissEvent): SwissState {
  switch (e.type) {
    case 'open':
      return e.eligible ? { ...s, phase: 'open', expired: false } : s;
    case 'close':
      return SWISS_CLOSED;
    case 'eligible':
      if (e.eligible) return s.phase === 'leaving' || s.phase === 'fading' ? { ...s, phase: 'open', expired: false } : s;
      return s.phase === 'open' ? { ...s, phase: 'leaving', expired: false } : s;
    case 'hold':
      if (s.phase === 'leaving' && s.expired && !e.held) return { ...s, held: false, phase: 'fading' };
      // A fade under way stops when the pointer or focus comes back in.
      if (s.phase === 'fading' && e.held) return { ...s, held: true, phase: 'leaving', expired: true };
      return { ...s, held: e.held };
    case 'expire':
      if (s.phase !== 'leaving') return s;
      return s.held ? { ...s, expired: true } : { ...s, expired: true, phase: 'fading' };
    case 'faded':
      return s.phase === 'fading' ? SWISS_CLOSED : s;
  }
}
