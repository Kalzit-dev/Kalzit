import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BUDGET_SPEC, E2E_PARTS, ignoredByPart, shareOut, specFiles } from "./e2e-parts";
import { countByProject, type ListedTest, listedTests, partTestFaults } from "./part-tests";

/**
 * The parts of the browser tests: together every spec file once, and one job of ci.yml per system
 * each. That they hold every test as Playwright lists them is checked by tools/parts-check.ts.
 */

const files = specFiles(join(import.meta.dirname, ".."));
const numbers = Array.from({ length: E2E_PARTS }, (_, index) => index + 1);

describe("the parts of the browser tests", () => {
  it("hold every spec file but the budgets exactly once", () => {
    expect(files.length).toBeGreaterThan(E2E_PARTS);
    expect(files).not.toContain(BUDGET_SPEC);
    expect(shareOut(files).flat().sort()).toEqual(files);
    expect(shareOut(files).filter((part) => part.length === 0)).toEqual([]);
  });

  it("give a new file a part of its own accord", () => {
    expect(shareOut([...files, "new.spec.ts"]).flat()).toContain("new.spec.ts");
  });

  it("keep the order of a whole run", () => {
    expect(shareOut(files).flat()).toEqual(files);
  });

  it("put the longest files into different parts", () => {
    const long = ["a11y.spec.ts", "glitch-rules.spec.ts", "layout-rules.spec.ts"];
    const found = shareOut(files, 3).map((part) => part.filter((file) => long.includes(file)));
    expect(found).toEqual(long.map((file) => [file]));
  });

  it("leave out the files of the other parts, on Windows and Linux", () => {
    for (const part of numbers) {
      const ignored = ignoredByPart(files, String(part));
      const own = shareOut(files)[part - 1] ?? [];
      for (const folder of ["/home/runner/ui/e2e/", "D:\\a\\ui\\e2e\\"]) {
        const separator = folder.slice(-1);
        const run = files.filter((file) => {
          const path = folder + file.replaceAll("/", separator);
          return !ignored.some((pattern) => pattern.test(path));
        });
        expect(run).toEqual([...own].sort());
      }
      expect(ignored.some((pattern) => pattern.test(`/ui/e2e/${BUDGET_SPEC}`))).toBe(false);
    }
  });

  it("take every file without a part, and refuse one that does not exist", () => {
    expect(ignoredByPart(files)).toEqual([]);
    expect(ignoredByPart(files, "")).toEqual([]);
    for (const part of ["0", String(E2E_PARTS + 1), "1/3", "all"]) {
      expect(() => ignoredByPart(files, part)).toThrow(/KALZIT_E2E_PART/);
    }
  });
});

describe("the check of the parts' tests", () => {
  const test = (project: string, name: string): ListedTest => ({ project, name });
  const setup = test("setup", "the owner");
  const a = test("chromium", "a");
  const b = test("chromium", "b");
  const other = test("firefox", "a");
  const budget = test("budget", "fast");

  it("passes when every test is in one part", () => {
    const first = [setup, a, other];
    const second = [setup, b];
    expect(partTestFaults([setup, a, b, other, budget], [first, second], ["budget"])).toEqual([]);
  });

  it("names a test in no part, in two, or only in a part", () => {
    const first = [setup, a];
    const second = [setup, a, b, budget];
    expect(partTestFaults([setup, a, b, other], [first, second])).toEqual([
      "in no part: [firefox] a",
      "in the parts 1 and 2: [chromium] a",
      "only in a part, not in the whole run: [budget] fast",
    ]);
  });

  it("fails for a part without tests or setup, and for an empty list", () => {
    expect(partTestFaults([setup, a], [[setup, a], [setup]])).toEqual(["part 2 has no test"]);
    expect(partTestFaults([setup, a], [[a]])).toEqual(["part 1 does not run the whole setup"]);
    expect(partTestFaults([], [])).toEqual(["the whole run lists no test"]);
  });

  it("reads Playwright's list, a test once per project", () => {
    const spec = (title: string, projects: string[]) => ({
      title,
      file: "x.spec.ts",
      line: 3,
      tests: projects.map((projectName) => ({ projectName })),
    });
    const tests = listedTests([
      {
        title: "x.spec.ts",
        specs: [spec("one", ["chromium", "webkit"])],
        suites: [{ title: "group", specs: [spec("two", ["chromium"])] }],
      },
    ]);
    expect(tests).toEqual([
      test("chromium", "x.spec.ts:3 > one"),
      test("webkit", "x.spec.ts:3 > one"),
      test("chromium", "x.spec.ts:3 > group > two"),
    ]);
    expect(countByProject(tests)).toEqual({ chromium: 2, webkit: 1 });
  });
});

/** A job of ci.yml, as its text. */
function job(name: string): string {
  const path = join(import.meta.dirname, "../../../.github/workflows/ci.yml");
  const [, ...jobs] = readFileSync(path, "utf8").split(/\n(?= {2}[a-z][\w-]*:\n)/);
  return jobs.find((text) => text.startsWith(`  ${name}:\n`)) ?? "";
}

describe("ci.yml", () => {
  it("starts every part on both systems in the full suite, and one whole run in the gate", () => {
    const lines = job("e2e").split("\n");
    const line = (start: string) => lines.filter((one) => one.trim().startsWith(start));
    const list = `["${numbers.join('", "')}"]`;
    expect(line("os:")).toEqual(["        os: [ubuntu-latest, windows-latest]"]);
    expect(line("part:")).toEqual([
      `        part: \${{ fromJSON(inputs.suite == 'gate' && '["all"]' || '${list}') }}`,
    ]);
    expect(line("KALZIT_E2E_PART:")).toEqual([
      `          KALZIT_E2E_PART: \${{ matrix.part != 'all' && matrix.part || '' }}`,
    ]);
    const args = `'--project chromium --grep @smoke' || '--grep-invert ${BUDGET_SPEC}'`;
    expect(line("KALZIT_E2E_ARGS:").join()).toContain(args);
  });

  it("ends red when a build, a part or the visual comparison did not pass", () => {
    for (const name of ["e2e-ubuntu", "e2e-windows"]) {
      const closing = job(name);
      expect(closing).toContain("needs: [e2e-build-linux, e2e-build-windows, e2e, visual]");
      expect(closing).toContain(`RESULTS: \${{ join(needs.*.result, ' ') }}`);
      expect(closing).toContain('test "$RESULTS" = "success success success success"');
    }
  });
});
