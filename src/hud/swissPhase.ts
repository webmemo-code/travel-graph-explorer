// Life of the Swiss lens inset (#130), as a pure reducer so every path is testable.
//
//   closed --open / auto--> open --not eligible--> leaving --5 s, not held--> fading --faded--> closed
//                            ^                        |
//                            +------ eligible --------+   (a poll can bring Swiss-only traffic back)
//
// While leaving, the inset says why it is about to go; it never fades while the
// pointer or keyboard focus is inside it (held). Closing works from any state.
//
// Automatic opening (#156): a closed inset opens by itself when the lens becomes
// eligible, unless the reader dismissed it (✕, Escape on the inset or its button,
// the button) this session. A system close (Live off, another view, the tour) is not
// a dismissal. The button still opens a dismissed lens by hand. An inset that opened
// by itself yields to a panel the reader selects (the place Lens, the phone's details
// sheet) and opens again once that is gone; one opened from the button stays.

export type Phase = 'closed' | 'open' | 'leaving' | 'fading';

export interface SwissState {
  phase: Phase;
  /** Pointer or focus inside the inset: the fade waits. */
  held: boolean;
  /** The leaving notice has been up long enough; fade as soon as nothing holds it. */
  expired: boolean;
  /** The reader closed the lens by hand this session: it no longer opens by itself. */
  dismissed: boolean;
  /** The inset opened by itself (announced), not from the button. */
  auto: boolean;
}

export type SwissEvent =
  | { type: 'open'; eligible: boolean }
  /** A close the app makes itself: Live off, another view, the tour. */
  | { type: 'close' }
  /** The reader selected a panel the inset would cover: an inset that opened by itself closes; not a dismissal. */
  | { type: 'yield' }
  /** A close by the reader: ✕, Escape, the button. Turns automatic opening off. */
  | { type: 'dismiss' }
  /**
   * The lens's eligibility. `autoOpen` says whether a closed inset may open by itself
   * now (eligible and nothing the reader is using would be covered, Codex on #156);
   * it defaults to `eligible`.
   */
  | { type: 'eligible'; eligible: boolean; autoOpen?: boolean }
  | { type: 'hold'; held: boolean }
  | { type: 'expire' }
  | { type: 'faded' };

export const SWISS_CLOSED: SwissState = { phase: 'closed', held: false, expired: false, dismissed: false, auto: false };

/** The closed state, keeping whether the reader dismissed the lens. */
const closed = (s: SwissState): SwissState => ({ ...SWISS_CLOSED, dismissed: s.dismissed });

/** How long the leaving notice stays before the inset fades, in ms. */
export const LEAVE_MS = 5000;

export function swissPhase(s: SwissState, e: SwissEvent): SwissState {
  switch (e.type) {
    case 'open':
      return e.eligible ? { ...s, phase: 'open', expired: false, auto: false } : s;
    case 'close':
      return closed(s);
    case 'yield':
      return s.phase !== 'closed' && s.auto ? closed(s) : s;
    case 'dismiss':
      return { ...SWISS_CLOSED, dismissed: true };
    case 'eligible':
      if (e.eligible) {
        if (s.phase === 'leaving' || s.phase === 'fading') return { ...s, phase: 'open', expired: false };
        if (s.phase === 'closed' && !s.dismissed && (e.autoOpen ?? true)) return { ...s, phase: 'open', expired: false, auto: true };
        return s;
      }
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
      return s.phase === 'fading' ? closed(s) : s;
  }
}

/** Session key for the reader's dismissal: a same-tab reload keeps it, a new tab starts fresh. */
export const DISMISS_KEY = 'swiss-lens-dismissed';

/** The starting state: closed, dismissed if the reader closed the lens earlier in this tab. */
export function initialSwiss(store: Pick<Storage, 'getItem'> | null): SwissState {
  let dismissed = false;
  try {
    dismissed = store?.getItem(DISMISS_KEY) === '1';
  } catch {
    // storage blocked: behave as a fresh session
  }
  return { ...SWISS_CLOSED, dismissed };
}

/** Remembers the dismissal for the rest of the tab's session. */
export function rememberDismissed(store: Pick<Storage, 'setItem'> | null): void {
  try {
    store?.setItem(DISMISS_KEY, '1');
  } catch {
    // storage blocked: the dismissal lasts until reload
  }
}
