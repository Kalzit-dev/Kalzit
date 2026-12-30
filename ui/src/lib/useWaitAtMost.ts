import { useEffect, useState } from "react";

/** How long a page is held back for a slow part, so that it is still drawn in one piece mostly. */
export const HOLD_LIMIT_MS = 1_500;

/**
 * `waiting`, but for `limit` at most: what is held back for a part still on its way shows once
 * that takes too long, even if it moves when the part arrives.
 */
export function useWaitAtMost(waiting: boolean, limit = HOLD_LIMIT_MS): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!waiting || over) return;
    const timer = setTimeout(() => setOver(true), limit);
    return () => clearTimeout(timer);
  }, [waiting, over, limit]);
  return waiting && !over;
}
