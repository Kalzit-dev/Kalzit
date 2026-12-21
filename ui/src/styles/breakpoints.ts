import { useSyncExternalStore } from "react";

/**
 * The one phone breakpoint (owner decision of 18 Dec 2026, docs/quality/ui/mobile-2026-12,
 * D9). A phone is narrower than 48rem; from 48rem on (an iPad in portrait at 768 px included) the
 * layout is wide. CSS spells it `(width < 48rem)` and `(width >= 48rem)` only; code reads these
 * constants instead of writing its own query.
 */
export const PHONE_QUERY = "(width < 48rem)";
export const WIDE_QUERY = "(width >= 48rem)";

/** Whether the window is a phone now; false where there is no window or no matchMedia. */
export function isPhone(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.(PHONE_QUERY).matches === true;
}

function subscribePhone(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => undefined;
  }
  const query = window.matchMedia(PHONE_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** True while the window is a phone; follows the window as it crosses the breakpoint. */
export function usePhone(): boolean {
  return useSyncExternalStore(subscribePhone, isPhone, () => false);
}
