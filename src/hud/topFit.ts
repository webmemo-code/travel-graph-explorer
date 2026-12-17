/**
 * Steps the phone top row takes, in order, until it fits (#175): 1 Tour shows its icon,
 * 2 the brand shows its mark, 3 the Swiss lens button moves to the second row.
 */
export const FIT_STEPS = 3;

/** The next step for the phone top row: one more while it overflows, up to FIT_STEPS. */
export function nextFit(step: number, overflows: boolean): number {
  return overflows && step < FIT_STEPS ? step + 1 : step;
}
