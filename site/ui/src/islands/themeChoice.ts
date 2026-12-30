/**
 * The site's one theme choice, as public/boot.js keeps it: Light, Dark, High contrast or System. The
 * boot script owns applying it to <html>; this module reads and writes it. Kalzit's further
 * variants (Paper, Calcite, Graphite, Night) are chosen at a live example, for that example only.
 */
export const CHOICES = ["system", "light", "dark", "contrast"] as const;
export type Choice = (typeof CHOICES)[number];

/** The themes a live example can have of its own, in the order of Kalzit's menu. */
export const VARIANTS = [
  "light",
  "paper",
  "calcite",
  "dark",
  "graphite",
  "night",
  "contrast",
] as const;
export type Variant = (typeof VARIANTS)[number];

export const THEME_KEY = "kalzit-ui.theme";
/** The window event after the site's choice changed in this page; its detail is the choice. */
export const THEME_EVENT = "kalzit-ui-theme";

/** The theme the page shows now: the choice, or for System the one the device picks. */
export function shownTheme(): Variant {
  const root = document.documentElement.dataset;
  if (root.theme === "contrast") return "contrast";
  const dark =
    root.theme === "dark" ||
    (root.theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  return dark ? "dark" : "light";
}

interface Boot {
  apply: (choice: Choice) => void;
  stored: () => Choice;
}

function boot(): Boot | undefined {
  return (window as unknown as { kalzitUiTheme?: Boot }).kalzitUiTheme;
}

export function readChoice(): Choice {
  return boot()?.stored() ?? "system";
}

/** Stores the choice and applies it to this page; other pages and the examples hear of it. */
export function writeChoice(choice: Choice): void {
  try {
    window.localStorage.setItem(THEME_KEY, choice);
  } catch {
    // Storage blocked: the choice still applies to this page.
  }
  boot()?.apply(choice);
  // The page's own controls that show the theme (an example's theme field) follow it.
  window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: choice }));
  // Examples in this page hear of it through a message; the storage event reaches only others.
  for (const frame of document.querySelectorAll<HTMLIFrameElement>("iframe[data-example]")) {
    if (frame.dataset.ownTheme === undefined) {
      frame.contentWindow?.postMessage({ kind: "theme", choice }, window.location.origin);
    }
  }
}
