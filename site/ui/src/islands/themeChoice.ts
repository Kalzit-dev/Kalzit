/**
 * The site's one theme choice, as public/boot.js keeps it: Kalzit's six variants, high contrast
 * or System. The boot script owns applying it to <html>; this module reads and writes it.
 */
export const LIGHT = ["light", "paper", "calcite"] as const;
export const DARK = ["dark", "graphite", "night"] as const;
export const CHOICES = [...LIGHT, ...DARK, "contrast", "system"] as const;
export type Choice = (typeof CHOICES)[number];

export const THEME_KEY = "kalzit-ui.theme";
/** The window event after the site's choice changed in this page; its detail is the choice. */
export const THEME_EVENT = "kalzit-ui-theme";

/** The variant the page shows now: the choice, or for System the one the device picks. */
export function shownTheme(): Exclude<Choice, "system"> {
  const root = document.documentElement.dataset;
  if (root.theme === "contrast") return "contrast";
  const dark =
    root.theme === "dark" ||
    (root.theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  const variant = dark ? root.dark : root.light;
  return isChoice(variant) && variant !== "system" ? variant : "light";
}

interface Boot {
  apply: (choice: Choice) => void;
}

export function isChoice(value: unknown): value is Choice {
  return (CHOICES as readonly unknown[]).includes(value);
}

export function readChoice(): Choice {
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    return isChoice(stored) ? stored : "system";
  } catch {
    return "system";
  }
}

/** Stores the choice and applies it to this page; other pages and the examples hear of it. */
export function writeChoice(choice: Choice): void {
  try {
    window.localStorage.setItem(THEME_KEY, choice);
  } catch {
    // Storage blocked: the choice still applies to this page.
  }
  (window as unknown as { kalzitUiTheme?: Boot }).kalzitUiTheme?.apply(choice);
  // The page's own controls that show the theme (an example's theme field) follow it.
  window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: choice }));
  // Examples in this page hear of it through a message; the storage event reaches only others.
  for (const frame of document.querySelectorAll<HTMLIFrameElement>("iframe[data-example]")) {
    if (frame.dataset.ownTheme === undefined) {
      frame.contentWindow?.postMessage({ kind: "theme", choice }, window.location.origin);
    }
  }
}
