/**
 * The site's one theme choice, as public/boot.js keeps it: Kalzit's six variants, high contrast
 * or System. The boot script owns applying it to <html>; this module reads and writes it.
 */
export const LIGHT = ["light", "paper", "calcite"] as const;
export const DARK = ["dark", "graphite", "night"] as const;
export const CHOICES = [...LIGHT, ...DARK, "contrast", "system"] as const;
export type Choice = (typeof CHOICES)[number];

export const THEME_KEY = "kalzit-ui.theme";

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
  // Examples in this page hear of it through a message; the storage event reaches only others.
  for (const frame of document.querySelectorAll<HTMLIFrameElement>("iframe[data-example]")) {
    if (frame.dataset.ownTheme === undefined) {
      frame.contentWindow?.postMessage({ kind: "theme", choice }, window.location.origin);
    }
  }
}
