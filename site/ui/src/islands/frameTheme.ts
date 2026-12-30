import { type RefObject, useEffect, useRef, useState } from "react";
import { shownTheme, THEME_EVENT, VARIANTS, type Variant } from "./themeChoice";

/** Sends a message to the example in a frame, at the site's own origin only. */
export function send(frame: HTMLIFrameElement | null, message: Record<string, unknown>) {
  frame?.contentWindow?.postMessage(message, window.location.origin);
}

/**
 * The theme of one live example: the site's until one is chosen at the example itself, which then
 * keeps its own. `resend` tells an example that has (re)loaded about its own theme again.
 */
export function useFrameTheme(frame: RefObject<HTMLIFrameElement | null>) {
  const [theme, setTheme] = useState<Variant>(() => shownTheme());
  const own = useRef<Variant | null>(null);

  useEffect(() => {
    const follow = () => {
      if (own.current === null) setTheme(shownTheme());
    };
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    window.addEventListener(THEME_EVENT, follow);
    window.addEventListener("storage", follow);
    media.addEventListener("change", follow);
    return () => {
      window.removeEventListener(THEME_EVENT, follow);
      window.removeEventListener("storage", follow);
      media.removeEventListener("change", follow);
    };
  }, []);

  const choose = (choice: string) => {
    const variant = VARIANTS.find((entry) => entry === choice);
    if (variant === undefined) return;
    own.current = variant;
    setTheme(variant);
    if (frame.current !== null) frame.current.dataset.ownTheme = variant;
    send(frame.current, { kind: "theme", choice: variant, own: true });
  };

  const resend = () => {
    if (own.current !== null) {
      send(frame.current, { kind: "theme", choice: own.current, own: true });
    }
  };

  return { theme, choose, resend };
}

/** Whether a message comes from the example in this frame and says it is ready. */
export function isReady(event: MessageEvent, frame: HTMLIFrameElement | null): boolean {
  if (frame === null || event.source !== frame.contentWindow) return false;
  const data = event.data as { source?: string; kind?: string } | null;
  return data?.source === "kalzit-ui-example" && data.kind === "ready";
}
