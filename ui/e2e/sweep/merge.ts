import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { SWEEP_DIR, sweepSummary, writeReport } from "./report";

/**
 * The last job of the UI sweep: one report over the pages, the page guards and the walks as other
 * people and under other answers. Findings fail nothing; a part that brought no results does.
 */
test("every part of the sweep brought its results", () => {
  process.stdout.write(`${writeReport(Date.now())}\n`);
  const { markdown, missing } = sweepSummary({
    variants: (process.env.KALZIT_SWEEP_EXPECT_VARIANTS ?? "").split(" ").filter(Boolean),
    guards: (process.env.KALZIT_SWEEP_EXPECT_GUARDS ?? "").split(" ").filter(Boolean),
    walks: (process.env.KALZIT_SWEEP_EXPECT_WALKS ?? "").split(" ").filter(Boolean),
  });
  writeFileSync(join(SWEEP_DIR, "summary.md"), markdown);
  const page = process.env.GITHUB_STEP_SUMMARY;
  if (page !== undefined && page !== "") {
    appendFileSync(page, markdown);
  }
  expect(missing).toEqual([]);
});
