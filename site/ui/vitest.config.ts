import { defineConfig } from "vitest/config";
import { writeReleases } from "./scripts/releases.mjs";

// The released versions the pages read (src/generated/releases.json), as the build writes them.
writeReleases();

// The site's unit tests: the checks on the built files, the guide's translation, the coverage
// of the kit and the texts. They read the sources; none needs a build or a browser.
export default defineConfig({
  cacheDir: process.env.KALZIT_UI_SITE_CACHE ?? "node_modules/.vite",
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    maxWorkers: 2,
  },
});
