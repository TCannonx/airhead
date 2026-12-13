import { useEffect, useState } from 'react';

/** How long a secret value stays shown after a tap. */
export const REVEAL_MS = 10_000;

/** A secret value is shown for REVEAL_MS after `reveal()`, then masked again. */
export function useReveal(): [boolean, () => void] {
  const [until, setUntil] = useState(0);
  useEffect(() => {
    if (!until) return;
    const t = setTimeout(() => setUntil(0), Math.max(0, until - Date.now()));
    return () => clearTimeout(t);
  }, [until]);
  return [until > 0, () => setUntil(Date.now() + REVEAL_MS)];
}
