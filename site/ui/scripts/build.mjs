// The site's build (board UiSite, frame 11): the props of the kit (scripts/props.mjs), the
// check that every component has its page, the static pages with Astro, then the checks that look
// at the finished files. Astro itself reads
// the tokens (src/data/tokens.ts) and writes the search index of each language
// (src/pages/search.<locale>.json.ts).
//
//   npm run build                 builds into dist/ (the deployment's folder)
//   KALZIT_UI_SITE_OUT=<dir>       builds elsewhere (local runs keep their output off the checkout)
//
// Nothing is sent anywhere: Astro's telemetry is off for every build.

import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

process.env.ASTRO_TELEMETRY_DISABLED = "1";

const root = resolve(fileURLToPath(import.meta.url), "..", "..");
process.chdir(root);

// The released versions, for the "not released yet" note (releases.mjs).
const { writeReleases } = await import("./releases.mjs");
writeReleases();

// The props of the kit's components, read from its types, for the component pages.
const props = spawnSync(process.execPath, ["scripts/props.mjs"], { stdio: "inherit" });
if (props.status !== 0) process.exit(props.status ?? 1);

// Every component of the kit has its page: a build without one stops here and names it.
const coverage = spawnSync(
  process.execPath,
  ["node_modules/vitest/vitest.mjs", "run", "tests/coverage.test.ts"],
  { stdio: "inherit" },
);
if (coverage.status !== 0) process.exit(coverage.status ?? 1);

const { build } = await import("astro");
await build({ root, logLevel: "warn" });

const out = resolve(root, process.env.KALZIT_UI_SITE_OUT ?? "dist");
const { checkDist } = await import("./checks.mjs");
const problems = checkDist(out);
if (problems.length > 0) {
  console.error(`The built site in ${out} has ${problems.length} problem(s):`);
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}
console.log(`Built ${out}: nothing external, every internal link and anchor found.`);
