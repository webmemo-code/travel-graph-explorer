/** A mark as the camera shows it: centre and radius in CSS pixels. */
export interface Disc {
  key: string;
  x: number;
  y: number;
  r: number;
}

/** Pixels of clearance a mark needs before it is hidden; twice that before it comes back. */
export const ECLIPSE_BUFFER = 6;

/**
 * The marks that cover the selected one on screen (#161). Their logos shine
 * through a dimmed blend and steal clicks, so the scene hides them for as long
 * as the selection lasts. Judged in the camera's view, so a mark nearer the eye
 * that only looks on top counts too (Codex on #179). A mark already hidden
 * (`was`) needs twice the buffer to return, so one at the edge does not blink.
 */
export function eclipsing(sel: Disc, others: Iterable<Disc>, was: ReadonlySet<string> = new Set(), buffer = ECLIPSE_BUFFER): Set<string> {
  const out = new Set<string>();
  for (const m of others) {
    if (m.key === sel.key) continue;
    const room = sel.r + m.r + (was.has(m.key) ? 2 * buffer : buffer);
    if (Math.hypot(m.x - sel.x, m.y - sel.y) < room) out.add(m.key);
  }
  return out;
}
