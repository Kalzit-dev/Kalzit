import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The crawler's ratchet (docs/quality/sweep-088/plan.md, "Ratchet, not wall"): each detector has
 * a known-list of what main shows today (`known/<detector>.known.json`). A finding not on it fails
 * the crawl; an entry whose finding is gone fails too ("fixed, remove it"); a list only shrinks
 * (`ratchet.test.ts` compares it with main's), and each entry names a reason or a finding id.
 *
 * Keys are stable: the cell (route key, variant, state), the check and the element as
 * `parent > tag.class`. Measured values go into `detail`, never into the key, so a verdict does
 * not move with the machine.
 */

export const KNOWN_DIR = join(dirname(fileURLToPath(import.meta.url)), "known");

/** One finding of a detector in one page state. */
export interface Finding {
  detector: string;
  /** The cell's key (select.ts, `cellKey`): route key, variant and state. */
  cell: string;
  check: string;
  /** The element as `parent > tag.class`, or "" for the page as a whole. */
  element: string;
  /** What was measured; shown, never compared. */
  detail: string;
}

/** The stable key of a finding. */
export const findingKey = (finding: Pick<Finding, "detector" | "cell" | "check" | "element">) =>
  `${finding.detector} | ${finding.cell} | ${finding.check} | ${finding.element}`;

/** A known finding, checked in until it is fixed. */
export interface KnownEntry {
  key: string;
  /** Why it is right as it is, or why it waits. */
  reason?: string;
  /** The finding's id in docs/quality/sweep-088/<area>.md (`SW-UI-12`). */
  finding?: string;
}

const FINDING_ID = /^SW-[A-Z]+-\d+$/;

/** The cell part of a key: route key, variant and state. */
export function cellOfKey(key: string): string {
  return key.split(" | ").slice(1, 4).join(" | ");
}

/** Faults of a known-list itself: a key of another detector, no reason, a bad id, a duplicate. */
export function listFaults(detector: string, known: readonly KnownEntry[]): string[] {
  const faults: string[] = [];
  const seen = new Set<string>();
  for (const entry of known) {
    const parts = entry.key.split(" | ");
    if (parts.length !== 6 || parts[0] !== detector) {
      faults.push(
        `${entry.key}: not a key of ${detector} (detector | route | variant | state | check | element)`,
      );
    }
    if ((entry.reason ?? "").trim() === "" && entry.finding === undefined) {
      faults.push(`${entry.key}: needs a reason or a finding id`);
    }
    if (entry.finding !== undefined && !FINDING_ID.test(entry.finding)) {
      faults.push(`${entry.key}: finding id ${entry.finding} is not SW-<AREA>-<n>`);
    }
    if (seen.has(entry.key)) {
      faults.push(`${entry.key}: listed twice`);
    }
    seen.add(entry.key);
  }
  return faults;
}

export interface Verdict {
  /** Findings no entry knows: each fails. */
  unexpected: Finding[];
  /** Entries of the cells looked at whose finding is gone: each fails until removed. */
  fixed: KnownEntry[];
}

/**
 * The verdict for the cells a crawl looked at (`cells`, by `cellKey`): known entries of other
 * cells are not judged, since this crawl did not look at them.
 */
export function verdict(
  findings: readonly Finding[],
  known: readonly KnownEntry[],
  cells: ReadonlySet<string>,
): Verdict {
  const knownKeys = new Set(known.map((entry) => entry.key));
  const seen = new Set<string>();
  const unexpected: Finding[] = [];
  for (const finding of findings) {
    const key = findingKey(finding);
    if (!knownKeys.has(key) && !seen.has(key)) {
      unexpected.push(finding);
    }
    seen.add(key);
  }
  const fixed = known.filter((entry) => cells.has(cellOfKey(entry.key)) && !seen.has(entry.key));
  return { unexpected, fixed };
}

/** The lines a failed verdict reports, with what to do about each. */
export function verdictMessage(detector: string, result: Verdict): string {
  const lines: string[] = [];
  for (const finding of result.unexpected) {
    lines.push(`new: ${findingKey(finding)}: ${finding.detail}`);
  }
  for (const entry of result.fixed) {
    lines.push(`fixed, remove it from e2e/sweep/known/${detector}.known.json: ${entry.key}`);
  }
  if (result.unexpected.length > 0) {
    lines.push(
      "Fix the new findings. Only a finding that is right as it is goes on the list, with its reason:",
      JSON.stringify(
        result.unexpected.map((finding) => ({ key: findingKey(finding), reason: "" })),
        null,
        2,
      ),
    );
  }
  return lines.join("\n");
}

/** The known-list file of a detector. */
export const knownFile = (detector: string, dir = KNOWN_DIR) => join(dir, `${detector}.known.json`);

/** A detector's known-list; a detector without one has none known. */
export function loadKnown(detector: string, dir = KNOWN_DIR): KnownEntry[] {
  const file = knownFile(detector, dir);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as KnownEntry[]) : [];
}

/** The detectors with a known-list. */
export function knownDetectors(dir = KNOWN_DIR): string[] {
  return existsSync(dir)
    ? readdirSync(dir)
        .filter((name) => name.endsWith(".known.json"))
        .map((name) => name.slice(0, -".known.json".length))
        .sort()
    : [];
}

/**
 * Entries a list gained against main's copy of it. A list may be new (a detector lands with what
 * main shows), but an existing one only loses entries.
 */
export function grown(
  current: readonly KnownEntry[],
  main: readonly KnownEntry[] | null,
): string[] {
  if (main === null) return [];
  const before = new Set(main.map((entry) => entry.key));
  return current.filter((entry) => !before.has(entry.key)).map((entry) => entry.key);
}

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
