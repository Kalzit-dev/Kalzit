import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Where the hunt writes what it found: one JSON file per test, joined afterwards by hand. */
const DIR = join(
  process.env.KALZIT_E2E_OUTPUT || join(import.meta.dirname, "..", ".output"),
  "hunt",
);

export interface Found {
  /** What went wrong, as a fixed word: "dead-control", "focus-lost", "empty-scroll", ... */
  rule: string;
  page: string;
  /** The way there: the controls used, outermost first. */
  path: string[];
  detail: string;
}

/**
 * The config's global teardown: how many pages of the crawl were not walked to the end. Their tests
 * pass all the same, so the numbers are printed.
 */
export default function summary(): void {
  if (!existsSync(DIR)) return;
  const pages = readdirSync(DIR)
    .filter((file) => file.endsWith(".json"))
    .map((file) => JSON.parse(readFileSync(join(DIR, file), "utf8")))
    .filter((page) => typeof page.broke === "string");
  const broke = pages.filter((page) => page.broke !== "").length;
  const notReady = pages.filter((page) => page.stats.notReady !== "").length;
  process.stdout.write(`hunt: ${pages.length} pages, ${broke} broke, ${notReady} not ready\n`);
}

export function writeFound(name: string, content: unknown): void {
  mkdirSync(DIR, { recursive: true });
  const file = name.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  writeFileSync(join(DIR, `${file}.json`), JSON.stringify(content, null, 1));
}

export function shotPath(name: string): string {
  mkdirSync(join(DIR, "shots"), { recursive: true });
  return join(
    DIR,
    "shots",
    `${name
      .replace(/[^a-z0-9]+/gi, "-")
      .toLowerCase()
      .slice(0, 120)}.png`,
  );
}
