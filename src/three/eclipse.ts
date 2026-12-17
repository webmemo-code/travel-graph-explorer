import type { Vec3 } from '../data/model';

/** A mark on the globe: where it is drawn and the radius it covers, in world units. */
export interface Mark {
  key: string;
  at: Vec3;
  r: number;
}

/** Slack on the sum of radii: two logos that merely touch still read as one smudge. */
const SLACK = 1.15;

/**
 * The marks that would cover the selected one (#161): drawn so close that they
 * overlap it from any camera near the shot, however much they are dimmed. Their
 * logos shine through a dimmed blend and steal clicks, so the scene hides them
 * for as long as the selection lasts.
 */
export function eclipsing(sel: Mark, others: Iterable<Mark>): Set<string> {
  const out = new Set<string>();
  for (const m of others) {
    if (m.key === sel.key) continue;
    const d = Math.hypot(m.at.x - sel.at.x, m.at.y - sel.at.y, m.at.z - sel.at.z);
    if (d < (sel.r + m.r) * SLACK) out.add(m.key);
  }
  return out;
}
