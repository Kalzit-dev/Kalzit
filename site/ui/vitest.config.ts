/// <reference types="vitest/config" />
import { getViteConfig } from "astro/config";
import { writeReleases } from "./scripts/releases.mjs";

// The released versions the pages read (src/generated/releases.json), as the build writes them.
writeReleases();
// No telemetry from the Astro config the tests load.
process.env.ASTRO_TELEMETRY_DISABLED = "1";

// The site's unit tests: the checks on the built files, the guide's translation, the coverage
// of the kit, the texts and the search index. They read the sources; none needs a build or a
// browser. Astro's Vite setup lets them load the pages' Markdown like the build does.
export default getViteConfig({
  cacheDir: process.env.KALZIT_UI_SITE_CACHE ?? "node_modules/.vite",
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    globalSetup: "tests/globalSetup.ts",
    maxWorkers: 2,
  },
});
