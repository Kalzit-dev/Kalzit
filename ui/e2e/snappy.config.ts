import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

/**
 * How fast the UI answers a person (`npm run bench:snappy`), against the real server with an
 * installation of realistic size (snappy/seed.ts), in Chromium only and one thing at a time.
 * docs/quality/performance/snappy-092.md holds the results and how to repeat them.
 *
 * `SNAPPY_PROFILE` names the conditions, `<width>-<cpu>x` with `-net` for a server 40 ms away:
 * `1280-1x` (default), `1280-4x`, `390-1x`, `390-4x`, `1280-1x-net`. The lines go to
 * `.output/snappy/`; `node e2e/snappy/report.mjs <folder>` makes tables of them.
 */
const OUTPUT = process.env.KALZIT_E2E_OUTPUT || join(import.meta.dirname, ".output");
const PHONE = (process.env.SNAPPY_PROFILE ?? "").startsWith("390");

export default defineConfig({
  testDir: "./snappy",
  testMatch: /\.snappy\.ts$/,
  outputDir: join(OUTPUT, "snappy-results"),
  globalSetup: "./global-setup.ts",
  fullyParallel: false,
  retries: 0,
  workers: 1,
  timeout: 50 * 60_000,
  expect: { timeout: 20_000 },
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    viewport: PHONE ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    locale: "en-US",
    timezoneId: "UTC",
    trace: "off",
    screenshot: "off",
  },
  projects: [
    { name: "setup", testMatch: /setup\.snappy\.ts$/ },
    { name: "snappy", dependencies: ["setup"], testIgnore: /setup\.snappy\.ts$/ },
  ],
});
