import { useEffect, useState } from "react";

/** How long a change may be on its way before the page says so and lets go of the dialog. */
export const LATE_ANSWER_MS = 15_000;

/**
 * Whether the answer to a change is late: `busy` for `ms` without a break. A connection that was
 * lost without a word can hang for minutes, and a dialog that waits for it must not hold the
 * person that long. The request itself goes on; it may still arrive.
 */
export function useLate(busy: boolean, ms = LATE_ANSWER_MS): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!busy) {
      return;
    }
    const timer = window.setTimeout(() => setLate(true), ms);
    return () => {
      window.clearTimeout(timer);
      setLate(false);
    };
  }, [busy, ms]);
  return busy && late;
}
