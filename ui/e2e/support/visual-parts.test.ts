import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PARTS, partFaults, projectsOf, SETUP } from "../visual/parts";
import config from "../visual.config";

/** The parts of the visual comparison: together every project once, and one job of ci.yml each. */

const projects = (config.projects ?? []).map(({ name }) => ({ name: name ?? "" }));
const names = projects.map(({ name }) => name);

describe("the parts of the visual comparison", () => {
  it("hold every project of the config exactly once", () => {
    expect(names.length).toBeGreaterThan(1);
    expect(partFaults(names)).toEqual([]);
    const run = PARTS.flatMap((_, index) => projectsOf(projects, String(index + 1)));
    expect(
      run
        .map(({ name }) => name)
        .filter((name) => name !== SETUP)
        .sort(),
    ).toEqual(names.filter((name) => name !== SETUP).sort());
  });

  it("each start with the setup, and a run without a part takes every project", () => {
    for (const index of PARTS.keys()) {
      expect(projectsOf(projects, String(index + 1))[0]?.name).toBe(SETUP);
    }
    expect(projectsOf(projects)).toEqual(projects);
    expect(projectsOf(projects, "")).toEqual(projects);
  });

  it("name a project that is in no part, in two, or gone", () => {
    expect(partFaults(["setup", "a", "b"], [["a"]])).toEqual(["the project b is in no part"]);
    expect(partFaults(["setup", "a"], [["a"], ["a"]])).toEqual(["the project a is in two parts"]);
    expect(partFaults(["setup", "a"], [["a", "b"]])).toEqual([
      "there is no project b, but a part lists it",
    ]);
  });

  it("refuse a part that does not exist", () => {
    for (const part of ["0", String(PARTS.length + 1), "1/2", "one"]) {
      expect(() => projectsOf(projects, part)).toThrow(/KALZIT_VISUAL_PART/);
    }
  });

  it("have one job each of ci.yml and of visual.yml", () => {
    for (const file of ["ci.yml", "visual.yml"]) {
      const path = join(import.meta.dirname, "../../../.github/workflows", file);
      const workflow = readFileSync(path, "utf8");
      const job = /\n {2}visual:\n[\s\S]*?(?=\n {2}[a-z][\w-]*:\n)/.exec(workflow)?.[0] ?? "";
      const started = /\n {8}part: \[([\d, ]*)\]\n/.exec(job)?.[1]?.split(",").map(Number);
      expect(started).toEqual(PARTS.map((_, index) => index + 1));
      expect(job).toContain(`KALZIT_VISUAL_PART: \${{ matrix.part }}`);
    }
  });
});
