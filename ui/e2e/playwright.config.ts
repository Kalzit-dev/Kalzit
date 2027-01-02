import { join } from "node:path";
import { defineConfig, devices, type PlaywrightTestProject } from "@playwright/test";
import { ignoredByPart, specFiles } from "./support/e2e-parts";
import { FIREFOX_PREFS } from "./support/firefox";
import { REPORTING, SWEEP_MODE } from "./support/sweep-mode";

const CI = process.env.CI !== undefined && process.env.CI !== "";
/**
 * Report, traces and the server log. `KALZIT_E2E_OUTPUT` moves them, so the parallel shards of
 * one run (tools/local-ci) do not write into each other's folders.
 */
const OUTPUT = process.env.KALZIT_E2E_OUTPUT || join(import.meta.dirname, ".output");
/** Workers per run; `KALZIT_E2E_WORKERS` tunes them to the machine (tools/local-ci). */
const WORKERS = Number(process.env.KALZIT_E2E_WORKERS ?? "") || (CI ? 2 : 4);
/**
 * A shard of a sharded run also writes a blob report (to PLAYWRIGHT_BLOB_OUTPUT_FILE), which
 * `playwright merge-reports` joins into one report afterwards.
 */
const BLOB = process.env.KALZIT_E2E_BLOB === "1";

/**
 * Browsers to run. Chromium runs every scenario; Firefox and WebKit run the checks that differ
 * between engines (the query editor under the server's CSP, leaving a page that still loads).
 * `KALZIT_E2E_BROWSERS=chromium` skips the others where they cannot be installed.
 */
const browsers = (process.env.KALZIT_E2E_BROWSERS ?? "chromium,firefox,webkit")
  .split(",")
  .map((name) => name.trim())
  .filter((name) => name !== "");

/** The page guards, which the UI sweep also runs in the other engines (support/sweep-mode.ts). */
const PAGE_GUARDS = /(glitch-rules|frames|focus-rings|layout-rules)\.spec\.ts/;
const ENGINE_CHECKS = REPORTING ? PAGE_GUARDS : /(editor-csp|leave-page|small-layout)\.spec\.ts/;
/** Timing budgets (Chromium only: they slow the CPU down through the DevTools protocol). */
const BUDGETS = /budget\.spec\.ts/;

const others = [
  {
    name: "firefox",
    device: devices["Desktop Firefox"],
    launchOptions: { firefoxUserPrefs: FIREFOX_PREFS },
  },
  { name: "webkit", device: devices["Desktop Safari"], launchOptions: {} },
].filter((browser) => browsers.includes(browser.name));

/** The spec files left to the other parts of the run (KALZIT_E2E_PART, support/e2e-parts.ts). */
const OTHER_PARTS = ignoredByPart(specFiles(import.meta.dirname), process.env.KALZIT_E2E_PART);

/** A project without those files; a project added below gets its parts here too. */
function inPart(
  project: PlaywrightTestProject<{ sentinels: boolean }>,
): PlaywrightTestProject<{ sentinels: boolean }> {
  return { ...project, testIgnore: [project.testIgnore ?? [], OTHER_PARTS].flat(2) };
}

/**
 * End-to-end tests against the release binary with the embedded UI. Global setup builds (or
 * takes, with KALZIT_E2E_BINARY) the binary, starts it on a free port with a fresh data
 * directory and a fixture SQLite database, and stops it afterwards.
 */
// The type names the test options of support/test.ts that projects set (`sentinels`).
export default defineConfig<{ sentinels: boolean }>({
  testDir: ".",
  outputDir: join(OUTPUT, "results"),
  // The run's server and the guard server of the guard specs (support/guard-server.ts).
  globalSetup: "./global-setup-guarded.ts",
  fullyParallel: true,
  forbidOnly: CI,
  retries: 0,
  workers: WORKERS,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // The exit guard comes last: it ends a runner that stays alive after the run
  // (support/exit-guard.ts). Only on CI: UI and watch mode call onEnd per run and must stay alive.
  reporter: [
    ["list"],
    ["html", { outputFolder: join(OUTPUT, "report"), open: "never" }],
    // The glitch sentinels' findings: glitches.json and glitches.md (support/glitches.ts).
    ["./support/glitch-reporter.ts", { outputDir: OUTPUT }],
    ...(BLOB ? [["blob"] as [string]] : []),
    ...(CI ? [["./support/exit-guard.ts"] as [string]] : []),
  ],
  use: {
    locale: "en-US",
    timezoneId: "UTC",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "setup",
      // The first owner and the route records on the run's server; the guard server's seed.
      testMatch: /(first-run|guard)\.setup\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "chromium",
      dependencies: ["setup"],
      testMatch: /\.spec\.ts$/,
      testIgnore: BUDGETS,
      // English, but for the guard specs of the UI sweep in German (support/sweep-mode.ts).
      use: { ...devices["Desktop Chrome"], locale: SWEEP_MODE.locale },
    },
    // The performance budgets run last and alone, so no other test shares the CPU with them, and
    // without the glitch sentinels, whose probe would change what the budgets measure.
    {
      name: "budget",
      dependencies: ["chromium"],
      testMatch: BUDGETS,
      use: { ...devices["Desktop Chrome"], sentinels: false },
    },
    ...others.map((browser) => ({
      name: browser.name,
      dependencies: ["setup"],
      testMatch: ENGINE_CHECKS,
      use: {
        ...browser.device,
        locale: SWEEP_MODE.locale,
        launchOptions: browser.launchOptions,
      },
    })),
  ].map(inPart),
});
