import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import {
  cellOfKey,
  type Finding,
  findingKey,
  grown,
  type KnownEntry,
  knownDetectors,
  listFaults,
  loadKnown,
  REPO_ROOT,
  verdict,
  verdictMessage,
} from "./ratchet";

const CELL = "/admin/org/members | dark-en-360 | loaded";
const finding = (check: string, element = "main > div.row", cell = CELL): Finding => ({
  detector: "overlap",
  cell,
  check,
  element,
  detail: "12 px over",
});

describe("finding keys", () => {
  it("are the detector, the cell, the check and the element, never the measured detail", () => {
    const one = finding("overlap");
    expect(findingKey(one)).toBe(`overlap | ${CELL} | overlap | main > div.row`);
    expect(findingKey({ ...one, detail: "13 px over" } as Finding)).toBe(findingKey(one));
    expect(cellOfKey(findingKey(one))).toBe(CELL);
  });
});

describe("verdict", () => {
  const cells = new Set([CELL]);

  it("passes when every finding is known and every known one was seen", () => {
    const known: KnownEntry[] = [{ key: findingKey(finding("overlap")), finding: "SW-UI-1" }];
    expect(verdict([finding("overlap"), finding("overlap")], known, cells)).toEqual({
      unexpected: [],
      fixed: [],
    });
  });

  it("fails a new finding once, however often it shows", () => {
    const result = verdict([finding("covered"), finding("covered")], [], cells);
    expect(result.unexpected).toEqual([finding("covered")]);
  });

  it("fails a known finding that is gone, in the cells it looked at only", () => {
    const gone: KnownEntry = { key: findingKey(finding("overlap")), reason: "waits for #700" };
    const elsewhere: KnownEntry = {
      key: findingKey(finding("overlap", "main > div.row", "/dashboards | light-en-1280 | loaded")),
      reason: "waits for #701",
    };
    expect(verdict([], [gone, elsewhere], cells)).toEqual({ unexpected: [], fixed: [gone] });
  });

  it("says what to do about each", () => {
    const message = verdictMessage("overlap", {
      unexpected: [finding("covered")],
      fixed: [{ key: "overlap | a | b | c | d | e", reason: "x" }],
    });
    expect(message).toContain(`new: overlap | ${CELL} | covered | main > div.row: 12 px over`);
    expect(message).toContain(
      "fixed, remove it from e2e/sweep/known/overlap.known.json: overlap | a | b | c | d | e",
    );
    expect(message).toContain('"reason": ""');
  });
});

describe("known-lists", () => {
  it("each entry is a key of its detector with a reason or a finding id, once", () => {
    const key = findingKey(finding("overlap"));
    expect(
      listFaults("overlap", [
        { key, reason: "the toggle sits on its link by design" },
        { key: findingKey(finding("covered")), finding: "SW-UI-12" },
      ]),
    ).toEqual([]);
    expect(
      listFaults("overlap", [
        { key: "reach | a | b | c | d | e", reason: "x" },
        { key, reason: " " },
        { key: findingKey(finding("covered")), finding: "UI-12" },
        { key: findingKey(finding("covered")), finding: "SW-UI-12" },
      ]),
    ).toEqual([
      "reach | a | b | c | d | e: not a key of overlap (detector | route | variant | state | check | element)",
      `${key}: needs a reason or a finding id`,
      `${findingKey(finding("covered"))}: finding id UI-12 is not SW-<AREA>-<n>`,
      `${findingKey(finding("covered"))}: listed twice`,
    ]);
  });

  it("a list only shrinks: new lists are fine, a grown one is not", () => {
    const a = { key: "a", reason: "x" };
    const b = { key: "b", reason: "x" };
    expect(grown([a, b], null)).toEqual([]);
    expect(grown([a], [a, b])).toEqual([]);
    expect(grown([a, b], [a])).toEqual(["b"]);
  });

  it("every checked-in list is valid", () => {
    expect(knownDetectors()).toContain("reach");
    for (const detector of knownDetectors()) {
      expect(listFaults(detector, loadKnown(detector)), detector).toEqual([]);
    }
  });

  /**
   * Against main's copy (`KALZIT_KIT_BASE`, else `origin/main`, as the kit check). Without git or
   * the base this fails in CI, where the checkout has main, and compares nothing elsewhere.
   */
  it("no checked-in list grew against main", () => {
    const base = process.env.KALZIT_KIT_BASE || "origin/main";
    const git = (...args: string[]) =>
      execFileSync("git", args, {
        cwd: REPO_ROOT,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
    let reachable = true;
    try {
      git("rev-parse", "--verify", "--quiet", `${base}^{commit}`);
    } catch {
      reachable = false;
    }
    expect(reachable || process.env.CI !== "true", `${base} is missing; CI must fetch main`).toBe(
      true,
    );
    if (!reachable) return;
    const added: string[] = [];
    for (const detector of knownDetectors()) {
      let main: KnownEntry[] | null = null;
      try {
        main = JSON.parse(
          git("show", `${base}:ui/e2e/sweep/known/${detector}.known.json`),
        ) as KnownEntry[];
      } catch {
        // A new list: it starts with what main shows.
      }
      added.push(...grown(loadKnown(detector), main).map((key) => `${detector}: ${key}`));
    }
    // Fix a new finding instead of listing it; a list of an existing detector only shrinks.
    expect(added).toEqual([]);
  });
});
