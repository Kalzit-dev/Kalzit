import { readdirSync } from "node:fs";

/**
 * The browser tests (playwright.config.ts) in parts that run at the same time, one job of ci.yml
 * each (`KALZIT_E2E_PART`, counted from 1). A part is a run of whole spec files, cut by the time
 * they take: Playwright's own `--shard` counts tests, and a third of them took 18, 26 or
 * 17 minutes. Every spec file gets a part, one that is new or not listed below too. Without the
 * variable a run takes every file.
 */
export const E2E_PARTS = 3;

/** The performance budgets run in a step of their own (ci.yml), so they belong to no part. */
export const BUDGET_SPEC = "budget.spec.ts";

/**
 * The minutes of test time of the longest spec files, all projects together, on a Linux runner (run
 * 53052713014). Only their proportions count. They need no care: an outdated number makes the parts
 * uneven, never incomplete.
 */
const MINUTES: Readonly<Record<string, number>> = {
  "glitch-rules.spec.ts": 20.8,
  "focus-rings.spec.ts": 12.1,
  "kit-gallery.spec.ts": 10.1,
  "a11y.spec.ts": 9.4,
  "layout-rules.spec.ts": 7.3,
  "layout.spec.ts": 6.2,
  "frames.spec.ts": 5.8,
  "load-shifts.spec.ts": 5.6,
  "i18n-routes.spec.ts": 4,
  "reports-takeover.spec.ts": 1.8,
  "table-actions.spec.ts": 1.7,
  "graph.spec.ts": 1.7,
  "phone-toolbar.spec.ts": 1.7,
  "dashboard-edit-glitches.spec.ts": 1.4,
  "alerting-redesign.spec.ts": 1.4,
  "alerting-layout.spec.ts": 1.3,
  "explore-result-height.spec.ts": 1.3,
  "ui-sweep-findings.spec.ts": 1.3,
};

/** The average of the files not listed. */
const OTHER_MINUTES = 0.25;

const minutesOf = (file: string) => MINUTES[file] ?? OTHER_MINUTES;

/** The spec files below the e2e folder but the budgets, with forward slashes, in a fixed order. */
export function specFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => file.endsWith(".spec.ts") && !file.startsWith(".") && file !== BUDGET_SPEC)
    .sort();
}

/**
 * The files of each part: the list in its order, cut where the test time so far passes a part's
 * share. A file goes where its middle lies. So the specs keep the neighbours they have in a whole
 * run: two that run at the same time on one server could disturb each other.
 */
export function shareOut(files: readonly string[], count: number = E2E_PARTS): string[][] {
  const parts = Array.from({ length: count }, (): string[] => []);
  const total = files.reduce((sum, file) => sum + minutesOf(file), 0);
  let before = 0;
  for (const file of files) {
    const middle = before + minutesOf(file) / 2;
    parts[Math.min(count - 1, Math.floor((middle / total) * count))]?.push(file);
    before += minutesOf(file);
  }
  return parts;
}

/**
 * The spec files a part leaves out, as patterns for `testIgnore`; none without a part. Leaving out
 * the files of the others, rather than naming its own, a file this list does not know runs in every
 * part instead of in none (and fails tools/parts-check.ts).
 */
export function ignoredByPart(files: readonly string[], part?: string): RegExp[] {
  if (part === undefined || part === "") {
    return [];
  }
  const own = /^[1-9]\d*$/.test(part) ? shareOut(files)[Number(part) - 1] : undefined;
  if (own === undefined) {
    throw new Error(`KALZIT_E2E_PART is ${part}; the parts are 1 to ${E2E_PARTS}`);
  }
  return files
    .filter((file) => !own.includes(file))
    .map((file) => {
      const path = file.split("/").map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
      return new RegExp(`[\\\\/]e2e[\\\\/]${path.join("[\\\\/]")}$`);
    });
}
