import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

const OUTPUT = process.env.KALZIT_E2E_OUTPUT || join(import.meta.dirname, ".output");

/**
 * The bug hunt, run by hand and no part of the test run: the crawler, which opens every page in
 * each role and uses every control that is safe on a throwaway server, and the sheets, which draw
 * each kind of panel in several sizes. It reports into `.output/hunt` (support in hunt/report.ts),
 * prints at the end how many pages broke or did not become ready, and gates nothing. The same global setup as the e2e tests starts the real binary.
 */
export default defineConfig({
  testDir: ".",
  outputDir: join(OUTPUT, "results"),
  globalSetup: "./global-setup.ts",
  globalTeardown: "./hunt/report.ts",
  fullyParallel: true,
  retries: 0,
  workers: Number(process.env.KALZIT_E2E_WORKERS ?? 2),
  timeout: 120_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["json", { outputFile: join(OUTPUT, "hunt-results.json") }]],
  use: {
    ...devices["Desktop Chrome"],
    locale: "en-US",
    timezoneId: "UTC",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /first-run\.setup\.ts/ },
    { name: "hunt", dependencies: ["setup"], testMatch: /hunt[\\/].*\.hunt\.ts$/ },
  ],
});
