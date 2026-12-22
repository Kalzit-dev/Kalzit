import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { FIREFOX_PREFS } from "./support/firefox";
import { SWEEP_MODE } from "./support/sweep-mode";

const DEVICES = {
  chromium: devices["Desktop Chrome"],
  firefox: devices["Desktop Firefox"],
  webkit: devices["Desktop Safari"],
};

/**
 * The UI sweep (`npm run e2e:sweep`), run on demand and not part of the test run: every page in
 * light and dark, German and English, at three widths, with the look-and-layout checks of
 * support/audit.ts. It reports and does not gate: a finding fails nothing; only a route the sweep
 * does not know and a check that no longer catches its probe do, and in the workflow what was not
 * looked at (sweep/merge.ts). The report lands in
 * e2e/.output/ui-sweep (report.html, report.md, report.json, shots/). The same global setup as
 * the e2e tests starts the real binary.
 *
 * .github/workflows/ui-sweep.yml runs it on GitHub, by hand, with the page guards.
 *
 * `KALZIT_SWEEP_BROWSER` (firefox, webkit) looks with another engine than Chromium,
 * `KALZIT_SWEEP_WIDTHS` ("360,1280") sets the widths, `KALZIT_SWEEP_PAGES` (a regular expression
 * on page names) narrows a run to some pages, `--grep "dark, de, 390"` to some variants.
 */
export default defineConfig({
  testDir: ".",
  outputDir: join(import.meta.dirname, ".output", "ui-sweep-results"),
  globalSetup: "./sweep/global-setup.ts",
  fullyParallel: true,
  retries: 0,
  workers: Number(process.env.KALZIT_SWEEP_WORKERS ?? 4),
  timeout: 75 * 60_000,
  expect: { timeout: 10_000 },
  // The glitch sentinels' findings (support/glitches.ts) next to the sweep's report.
  reporter: [
    ["list"],
    [
      "./support/glitch-reporter.ts",
      { outputDir: join(import.meta.dirname, ".output", "ui-sweep", "sentinels") },
    ],
  ],
  use: {
    ...devices["Desktop Chrome"],
    // The setup test reads English; each sweep run sets its own language.
    locale: "en-US",
    timezoneId: "UTC",
    // Still pages: a transition caught halfway reads as a wrong color or a moved box.
    contextOptions: { reducedMotion: "reduce" },
  },
  projects: [
    { name: "setup", testMatch: /first-run\.setup\.ts/ },
    {
      name: "sweep",
      dependencies: ["setup"],
      testMatch: /sweep[\\/].*\.sweep\.ts$/,
      use: {
        ...DEVICES[SWEEP_MODE.browser],
        ...(SWEEP_MODE.browser === "firefox"
          ? { launchOptions: { firefoxUserPrefs: FIREFOX_PREFS } }
          : {}),
      },
    },
  ],
});
