import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { WIDGETS_NOW } from "./widgets/data";

const OUTPUT = process.env.KALZIT_E2E_OUTPUT || join(import.meta.dirname, ".output");

/**
 * The widget pictures, run by hand and no part of the test run: every panel type of the registry
 * on dashboards with fixed answers (widgets/data.ts), in German, light and dark, at a laptop, a
 * wide and a phone width. The pictures go to `.output/widgets` for a person to look at; nothing
 * is compared and nothing gates. The same global setup as the e2e tests starts the real binary
 * (docs/quality/ui/widgets-092.md).
 */
process.env.KALZIT_E2E_FIXTURE_NOW = String(WIDGETS_NOW);

export default defineConfig({
  testDir: ".",
  outputDir: join(OUTPUT, "widgets-results"),
  globalSetup: "./global-setup.ts",
  fullyParallel: true,
  retries: 0,
  workers: Number(process.env.KALZIT_E2E_WORKERS ?? 2),
  timeout: 240_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    locale: "en-US",
    timezoneId: "UTC",
    contextOptions: { reducedMotion: "reduce" },
    launchOptions: { args: ["--force-color-profile=srgb"] },
    trace: "off",
  },
  projects: [
    { name: "setup", testMatch: /first-run\.setup\.ts/ },
    {
      name: "widgets",
      dependencies: ["setup"],
      testMatch: /widgets[\\/].*\.shots\.ts$/,
      use: { locale: "de-DE", timezoneId: "Europe/Berlin" },
    },
  ],
});
