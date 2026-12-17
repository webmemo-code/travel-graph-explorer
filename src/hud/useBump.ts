import { useState } from 'react';

/**
 * A token that changes only when `n` rises (#170): key a number on it and the bump
 * animation plays for an increase, never on mount or when the count falls.
 * (State adjusted during render, React's pattern for deriving from a changed prop.)
 */
export function useBump(n: number): number {
  const [s, setS] = useState({ n, token: 0 });
  const token = n > s.n ? s.token + 1 : s.token;
  if (n !== s.n) setS({ n, token });
  return token;
}
