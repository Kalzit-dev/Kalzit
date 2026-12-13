import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { CrawlTarget } from "./routeList";
import type { PageState } from "./states";
import { LANGUAGES, themeSettings, type Variant, variantKey, variantsOf, WIDTHS } from "./variants";

/**
 * Which page states a crawl stage visits (docs/quality/sweep-088/plan.md, 2.1 and 3.4): a
 * covering design over routes x variants x states instead of the whole product.
 *
 * - gate: the routes of the changed feature folders (one per area when shared code changed),
 *   light and dark, 360 and 1280, English, loaded;
 * - full: every route, light and dark at all five widths in both languages, loaded; empty, error
 *   and loading in light and dark at 1280 in both languages;
 * - nightly: the full stage, plus the other theme settings at 1280 in both languages, and every
 *   state in light and dark at 1280 in both languages.
 */

export const STAGES = ["gate", "full", "nightly"] as const;
export type Stage = (typeof STAGES)[number];

/** One page state the crawl opens: an address in a variant and a state. */
export interface Cell {
  target: CrawlTarget;
  variant: Variant;
  state: PageState;
}

/** The stable name of a cell, the first part of every finding's key. */
export const cellKey = (cell: { target: { key: string }; variant: Variant; state: PageState }) =>
  `${cell.target.key} | ${variantKey(cell.variant)} | ${cell.state}`;

/** What a change touches, as the gate reads it. */
export interface Changed {
  /** Feature folders under ui/src/features with a change. */
  areas: Set<string>;
  /** Code every page shares (the shell, the kit, styles, the server, the crawler itself). */
  shared: boolean;
}

/** Paths that change no page: documentation, other tools, the other e2e specs. */
const NO_PAGE =
  /^(docs\/|.*\.md$|LICENSE|tools\/(?!local-ci\/)|website\/|sdk\/|packaging\/|deploy\/|\.github\/|ui\/e2e\/(?!sweep\/|support\/|crawl\.spec\.ts$))/;

/** Reads the changed files of a change as the gate sees it. */
export function changedAreas(files: readonly string[]): Changed {
  const areas = new Set<string>();
  let shared = false;
  for (const raw of files) {
    const file = raw.replaceAll("\\", "/");
    const feature = /^ui\/src\/features\/([^/]+)\//.exec(file)?.[1];
    if (feature !== undefined) {
      areas.add(feature);
    } else if (!NO_PAGE.test(file)) {
      // The shell, the kit, styles, i18n, the server, the crawler: every page may show it.
      shared = true;
    }
  }
  return { areas, shared };
}

/** The routes the gate opens for a change: its areas', and one per area when shared code changed. */
export function gateTargets(targets: readonly CrawlTarget[], changed: Changed): CrawlTarget[] {
  const chosen = targets.filter((target) => changed.areas.has(target.area));
  if (changed.shared) {
    const areas = new Set(chosen.map((target) => target.area));
    for (const target of targets) {
      // The first address of each area other than the chosen ones, in key order: a page with no
      // parameter where there is one.
      if (areas.has(target.area)) continue;
      const first =
        targets.find(
          (one) => one.area === target.area && one.pattern === one.key && !one.key.includes("$"),
        ) ?? target;
      chosen.push(first);
      areas.add(target.area);
    }
  }
  return [...new Set(chosen)].sort((a, b) => a.key.localeCompare(b.key));
}

/** The variants of each stage, by what they are for. */
export function stageVariants(stage: Stage): { loaded: Variant[]; states: Variant[] } {
  const lightDark = ["light", "dark"];
  if (stage === "gate") {
    return {
      loaded: variantsOf({ themes: lightDark, widths: [360, 1280], languages: ["en"] }),
      states: [],
    };
  }
  const loaded = variantsOf({ themes: lightDark, widths: WIDTHS, languages: LANGUAGES });
  const states = variantsOf({ themes: lightDark, widths: [1280], languages: LANGUAGES });
  if (stage === "full") {
    return { loaded, states };
  }
  const others = themeSettings().filter((theme) => !lightDark.includes(theme));
  return {
    loaded: [...loaded, ...variantsOf({ themes: others, widths: [1280], languages: LANGUAGES })],
    states,
  };
}

/** The states besides "loaded" each stage visits, on the pages behind the sign-in. */
export function stageStates(stage: Stage): PageState[] {
  switch (stage) {
    case "gate":
      return [];
    case "full":
      return ["empty", "error", "loading"];
    case "nightly":
      return ["empty", "error", "forbidden", "unreachable", "loading"];
  }
}

/** One test's share of a stage: one variant, one state, the routes it opens. */
export interface Batch {
  variant: Variant;
  state: PageState;
  targets: CrawlTarget[];
}

/**
 * A stage's page states, in batches of one variant and one state (one test each, so the workers
 * share them out). `targets` are the routes of the stage: all for full and nightly, the gate's
 * for the gate.
 */
export function stageBatches(stage: Stage, targets: readonly CrawlTarget[]): Batch[] {
  const { loaded, states } = stageVariants(stage);
  const batches: Batch[] = loaded.map((variant) => ({
    variant,
    state: "loaded",
    targets: [...targets],
  }));
  const guarded = targets.filter((target) => target.guarded);
  for (const state of stageStates(stage)) {
    for (const variant of states) {
      batches.push({ variant, state, targets: guarded });
    }
  }
  return batches.filter((batch) => batch.targets.length > 0);
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

/**
 * The files a change touches: against the main CI pins (`KALZIT_KIT_BASE`, as the kit check
 * uses), else against where this branch left `origin/main`. Null when git cannot tell; the gate
 * then takes the change as shared.
 */
export function readChangedFiles(): string[] | null {
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  try {
    const base = process.env.KALZIT_KIT_BASE || git("merge-base", "origin/main", "HEAD");
    return git("diff", "--name-only", base, "HEAD")
      .split("\n")
      .filter((line) => line !== "");
  } catch {
    return null;
  }
}
