import { useSyncExternalStore } from "react";

/**
 * The one phone breakpoint of the UI (phone audit D9): the kit's sheets lay themselves out for a
 * phone below it (`@media (max-width: 48rem)`), and a screen that shows other pieces there asks
 * the same question here.
 */
export const PHONE_QUERY = "(max-width: 48rem)";

function subscribe(notify: () => void): () => void {
  const query = typeof window.matchMedia === "function" ? window.matchMedia(PHONE_QUERY) : null;
  query?.addEventListener("change", notify);
  return () => query?.removeEventListener("change", notify);
}

function snapshot(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(PHONE_QUERY).matches;
}

/** True on a phone-width window; it follows a turn of the phone or a resized window. */
export function usePhone(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
