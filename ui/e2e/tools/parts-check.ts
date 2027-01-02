import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { BUDGET_SPEC, E2E_PARTS } from "../support/e2e-parts.ts";
import {
  countByProject,
  type ListedSuite,
  type ListedTest,
  listedTests,
  partTestFaults,
} from "../support/part-tests.ts";
import { PARTS as VISUAL_PARTS } from "../visual/parts.ts";

/**
 * Checks that the parts ci.yml runs at the same time hold exactly the tests of one whole run, per
 * project: Playwright lists the tests of the whole run and of every part, and the lists are
 * compared. It starts no server and no browser.
 *
 *   node e2e/tools/parts-check.ts          the browser tests and the visual comparison
 *
 * A step of the job `ui checks` in ci.yml, on Windows and Linux.
 */

const UI_DIR = resolve(import.meta.dirname, "..", "..");

const RUNS = [
  {
    name: "e2e",
    config: "e2e/playwright.config.ts",
    variable: "KALZIT_E2E_PART",
    parts: E2E_PARTS,
    // As ci.yml starts a part; the budgets have a step of their own there.
    args: ["--grep-invert", BUDGET_SPEC],
    apart: ["budget"],
  },
  {
    name: "visual",
    config: "e2e/visual.config.ts",
    variable: "KALZIT_VISUAL_PART",
    parts: VISUAL_PARTS.length,
    args: [],
    apart: [],
  },
] as const;

type Run = (typeof RUNS)[number];

const scratch = mkdtempSync(join(tmpdir(), "kalzit-parts-"));

/** The tests Playwright lists: of a part, started as ci.yml does, or of everything there is. */
function list(run: Run, part?: number): ListedTest[] {
  const file = join(scratch, `${run.name}-${part ?? "whole"}.json`);
  const ended = spawnSync(
    process.execPath,
    [
      join("node_modules", "@playwright", "test", "cli.js"),
      ...["test", "-c", run.config, "--list", "--reporter=json"],
      ...(part === undefined ? [] : run.args),
    ],
    {
      cwd: UI_DIR,
      env: {
        ...process.env,
        [run.variable]: part === undefined ? "" : String(part),
        PLAYWRIGHT_JSON_OUTPUT_FILE: file,
      },
      stdio: ["ignore", "ignore", "inherit"],
    },
  );
  if (ended.status !== 0) {
    throw new Error(`playwright --list ended with ${ended.status ?? ended.signal} (${run.name})`);
  }
  const report = JSON.parse(readFileSync(file, "utf8")) as { suites: ListedSuite[] };
  return listedTests(report.suites);
}

const counts = (tests: readonly ListedTest[]) =>
  Object.entries(countByProject(tests))
    .map(([project, count]) => `${project} ${count}`)
    .join(", ");

try {
  for (const run of RUNS) {
    const whole = list(run);
    const parts = Array.from({ length: run.parts }, (_, index) => list(run, index + 1));
    process.stdout.write(`${run.name}, the whole run: ${counts(whole)}\n`);
    for (const [index, part] of parts.entries()) {
      process.stdout.write(`${run.name}, part ${index + 1} of ${run.parts}: ${counts(part)}\n`);
    }
    const faults = partTestFaults(whole, parts, run.apart);
    if (faults.length > 0) {
      process.stderr.write(`${run.name}: the parts are not the whole run:\n`);
      process.stderr.write(`${faults.map((fault) => `  ${fault}`).join("\n")}\n`);
      process.exitCode = 1;
    }
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
