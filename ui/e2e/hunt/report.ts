import { mkdirSync, writeFileSync } from "node:fs";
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
