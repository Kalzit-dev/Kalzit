// The site's build (board UiSite, frame 11): the static pages with Astro, then the checks that
// look at the finished files. Later steps (props, tokens, usage, the search index) join here.
//
//   npm run build                 builds into dist/ (the deployment's folder)
//   KALZIT_UI_SITE_OUT=<dir>       builds elsewhere (local runs keep their output off the checkout)
//
// Nothing is sent anywhere: Astro's telemetry is off for every build.

import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

process.env.ASTRO_TELEMETRY_DISABLED = "1";

const root = resolve(fileURLToPath(import.meta.url), "..", "..");
process.chdir(root);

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
