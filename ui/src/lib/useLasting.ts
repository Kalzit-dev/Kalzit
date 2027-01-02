import { useEffect, useState } from "react";

/** A wait shorter than this is not mentioned: a mark that comes and goes at once is a flicker. */
export const BUSY_DELAY_MS = 200;

/** `busy`, but only once it has lasted for `delay`; false again as soon as it ends. */
export function useLasting(busy: boolean, delay = BUSY_DELAY_MS): boolean {
  const [lasting, setLasting] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => setLasting(true), delay);
    return () => {
      clearTimeout(timer);
      setLasting(false);
    };
  }, [busy, delay]);
  return busy && lasting;
}
