/**
 * Steps the phone top row takes, in order, until it fits (#175): 1 Tour shows its icon,
 * 2 the brand shows its mark, 3 the Swiss lens button moves to the second row.
 */
export const FIT_STEPS = 3;

/**
 * Steps the desktop bar takes, in order, before a label clips (#192): 1 the view tabs drop
 * their glyphs, 2 the blog filter shows EN and DE, 3 Guided tour and Reset view show their
 * icons, 4 the Live and Swiss pills go compact. Each keeps its full name for screen readers.
 */
export const DESKTOP_FIT_STEPS = 4;

/** The next step: one more while the row overflows, up to `max` (the phone's FIT_STEPS by default). */
export function nextFit(step: number, overflows: boolean, max = FIT_STEPS): number {
  return overflows && step < max ? step + 1 : step;
}
