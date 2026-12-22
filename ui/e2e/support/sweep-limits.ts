import type { SweepBrowser } from "./sweep-mode";

/**
 * What the UI sweep cannot look at, each with its reason: the summary prints the list, and only
 * what is on it may stay unseen without failing the sweep's report. The list may only shrink
 * (sweep-limits.test.ts); one that no longer holds fails the report too, until it is taken off.
 */
export interface SweepLimit {
  engines: readonly SweepBrowser[];
  what: string;
  reason: string;
  /** The reason a state gives for not opening, when the limit is met that way. */
  notOpened?: RegExp;
  /** The performance entries of a glitch category (support/glitches.ts, CHROMIUM_ONLY). */
  entryType?: string;
}

export const SWEEP_LIMITS: readonly SweepLimit[] = [
  {
    engines: ["firefox"],
    what: "drawn graphs (graph canvas, graph most important nodes)",
    reason: "headless Firefox makes no WebGL context on the runners; the other engines open them",
    notOpened: /the graph states need WebGL/,
  },
  {
    engines: ["firefox"],
    what: "axe's rules",
    reason: "axe crashes this engine's page process; the other engines run them on the same pages",
  },
  {
    engines: ["firefox"],
    what: "the mobile viewport",
    reason: "this engine has none; a phone is its width and touch here",
  },
  {
    engines: ["firefox", "webkit"],
    what: "layout shifts",
    reason: 'no "layout-shift" entries in this engine',
    entryType: "layout-shift",
  },
  {
    engines: ["firefox", "webkit"],
    what: "long frames",
    reason: 'no "long-animation-frame" entries in this engine',
    entryType: "long-animation-frame",
  },
  {
    engines: ["chromium", "firefox", "webkit"],
    what: "a public exploration behind a valid link",
    reason:
      "it needs a graph database, which the sweep's server has none of; the page for a link that is not valid is opened",
  },
];

export const limitsOf = (browser: string): readonly SweepLimit[] =>
  SWEEP_LIMITS.filter((one) => (one.engines as readonly string[]).includes(browser));
