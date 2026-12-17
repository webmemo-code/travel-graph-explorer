import { useState } from 'react';

export interface BumpState {
  n: number;
  scope: string;
  token: number;
}

/**
 * One step of the count bump (#170): the token changes only when `n` rises within the same
 * scope. A new scope (another blog filter) rebaselines silently: a larger total there is
 * not an arrival.
 */
export function bumpStep(s: BumpState, n: number, scope: string): BumpState {
  if (scope !== s.scope) return { n, scope, token: s.token };
  return { n, scope, token: n > s.n ? s.token + 1 : s.token };
}

/**
 * A token to key a count on, so the bump animation plays for a rise, never on mount,
 * on a fall or on a scope change. (State adjusted during render, React's pattern for
 * deriving from a changed prop.)
 */
export function useBump(n: number, scope = ''): number {
  const [s, setS] = useState<BumpState>({ n, scope, token: 0 });
  const next = bumpStep(s, n, scope);
  if (next.n !== s.n || next.scope !== s.scope) setS(next);
  return next.token;
}
