import { join } from "node:path";
import { defineConfig } from "@playwright/test";

/**
 * Joins what the jobs of .github/workflows/ui-sweep.yml found into one report (sweep/merge.ts);
 * needs no server and no browser. The jobs' results lie in e2e/.output/ui-sweep.
 */
export default defineConfig({
  testDir: "./sweep",
  testMatch: /merge\.ts$/,
  outputDir: join(import.meta.dirname, ".output", "ui-sweep-merge"),
  reporter: [["list"]],
});
