import { defineConfig, devices } from "@playwright/test";

/**
 * The site's browser checks (board UiSite, frame 11): a few pages at 1280 and 360, light and dark,
 * with the "nothing from outside" assertion on every request, and axe on the docs and example
 * pages. They run against the built site (npm run build first), served by scripts/serve.mjs.
 * Results and traces go to KALZIT_UI_SITE_RESULTS (or test-results/), never into the checkout's
 * tracked files.
 */
const port = Number(process.env.KALZIT_UI_SITE_PORT ?? 8792);
const results = process.env.KALZIT_UI_SITE_RESULTS ?? "test-results";

export default defineConfig({
  testDir: ".",
  outputDir: results,
  fullyParallel: true,
  workers: 2,
  forbidOnly: true,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `node scripts/serve.mjs ${port}`,
    cwd: "../..",
    url: `http://127.0.0.1:${port}/`,
    reuseExistingServer: false,
  },
});
