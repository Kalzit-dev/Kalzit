// The released versions (board UiSite, frame 12, D6), written to src/generated/releases.json for
// the pages' "not released yet" note. A version is out once docs/releases/v<version>.md stands.
// The folder is found from this file, never from the folder a build runs in, and a missing or
// empty folder stops the build: otherwise every version would read as not released.
//
//   node scripts/releases.mjs          writes src/generated/releases.json
//
// build.mjs, astro.mjs (dev) and vitest.config.ts run it first.

import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(import.meta.url), "..", "..");
export const RELEASE_NOTES = resolve(root, "..", "..", "docs", "releases");
const OUT = resolve(root, "src", "generated", "releases.json");

/** The versions with release notes in `dir`; throws when the folder is missing or has none. */
export function releasedVersions(dir = RELEASE_NOTES) {
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    throw new Error(`No release notes folder at ${dir}: the site cannot tell what is released.`);
  }
  const versions = names
    .map((name) => /^v(.+)\.md$/.exec(name)?.[1])
    .filter((version) => version !== undefined)
    .sort();
  if (versions.length === 0) {
    throw new Error(`No release notes in ${dir}: the site cannot tell what is released.`);
  }
  return versions;
}

export function writeReleases() {
  const versions = releasedVersions();
  mkdirSync(resolve(OUT, ".."), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify({ released: versions }, null, 2)}\n`);
  return versions;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const versions = writeReleases();
  console.log(`Released versions (${versions.length}) written to ${OUT}`);
}
