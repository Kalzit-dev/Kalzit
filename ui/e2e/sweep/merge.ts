import { appendFileSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { engineOnly, SWEEP_DIR, sweepSummary, writeReport } from "./report";

/** GitHub shows the job's summary up to 1 MB; the whole text is in the artifact. */
const SUMMARY_LIMIT = 900_000;

function tell(markdown: string): void {
  const page = process.env.GITHUB_STEP_SUMMARY;
  if (page !== undefined && page !== "") {
    appendFileSync(page, markdown.slice(0, SUMMARY_LIMIT));
  }
}

/** The folder with one folder of results per engine (`KALZIT_SWEEP_COMPARE`), when comparing. */
const COMPARE = process.env.KALZIT_SWEEP_COMPARE ?? "";

/**
 * The last job per engine of the UI sweep: one report over the pages, the page guards and the walks as other
 * people and under other answers. Findings fail nothing; what was not looked at does: a part or a
 * page without a result, a page that did not open, a check that did not run, a state or a menu
 * that did not open. What an engine cannot do is on the list of support/sweep-limits.ts.
 */
test("everything was looked at", () => {
  test.skip(COMPARE !== "", "comparing engines");
  process.stdout.write(`${writeReport(Date.now())}\n`);
  const { markdown, missing } = sweepSummary({
    variants: (process.env.KALZIT_SWEEP_EXPECT_VARIANTS ?? "").split(" ").filter(Boolean),
    guards: (process.env.KALZIT_SWEEP_EXPECT_GUARDS ?? "").split(" ").filter(Boolean),
    walks: (process.env.KALZIT_SWEEP_EXPECT_WALKS ?? "").split(" ").filter(Boolean),
  });
  writeFileSync(join(SWEEP_DIR, "summary.md"), markdown);
  tell(markdown);
  expect(missing, "not looked at (the top of summary.md)").toEqual([]);
});

/** What Firefox and WebKit show and Chromium does not, once their sweeps are done. */
test("the engines side by side", () => {
  test.skip(COMPARE === "", "one engine");
  const engines = readdirSync(COMPARE).sort();
  expect(engines).toContain("chromium");
  expect(engines.length).toBeGreaterThan(1);
  const markdown = engineOnly(
    Object.fromEntries(engines.map((name) => [name, join(COMPARE, name)])),
  );
  mkdirSync(SWEEP_DIR, { recursive: true });
  writeFileSync(join(SWEEP_DIR, "engines.md"), markdown);
  tell(markdown);
});
