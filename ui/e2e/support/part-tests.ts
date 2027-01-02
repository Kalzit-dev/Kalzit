/**
 * Whether the parts of a run together hold exactly the tests of the whole run, from Playwright's
 * own lists (`--list --reporter=json`). tools/parts-check.ts makes the lists.
 */

/** What is read of Playwright's JSON report. */
export interface ListedSuite {
  title: string;
  file?: string;
  specs?: { title: string; file: string; line: number; tests: { projectName: string }[] }[];
  suites?: ListedSuite[];
}

/** One test in one project. */
export interface ListedTest {
  project: string;
  name: string;
}

/** The project every part runs first, on its own server. */
const SETUP = "setup";

/** The tests of a list, one entry per project a test runs in. */
export function listedTests(suites: readonly ListedSuite[]): ListedTest[] {
  const walk = (suite: ListedSuite, above: readonly string[]): ListedTest[] => {
    const titles = [...above, suite.title];
    return [
      ...(suite.specs ?? []).flatMap((spec) =>
        spec.tests.map(({ projectName }) => ({
          project: projectName,
          name: [`${spec.file}:${spec.line}`, ...titles.slice(1), spec.title].join(" > "),
        })),
      ),
      ...(suite.suites ?? []).flatMap((inner) => walk(inner, titles)),
    ];
  };
  return suites.flatMap((suite) => walk(suite, []));
}

/** How many tests of each project a list holds, by the project's name. */
export function countByProject(tests: readonly ListedTest[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { project } of tests) {
    counts[project] = (counts[project] ?? 0) + 1;
  }
  return counts;
}

/**
 * What is wrong with the parts: a test of the whole run in no part or in two, a test only a part
 * has, a part without the whole setup. `apart` names projects a job runs on its own, outside the
 * parts.
 */
export function partTestFaults(
  whole: readonly ListedTest[],
  parts: readonly (readonly ListedTest[])[],
  apart: readonly string[] = [],
): string[] {
  const key = ({ project, name }: ListedTest) => `[${project}] ${name}`;
  const keys = (tests: readonly ListedTest[], setup: boolean) =>
    tests.filter(({ project }) => (project === SETUP) === setup).map(key);
  const setup = keys(whole, true).sort();
  const expected = keys(
    whole.filter(({ project }) => !apart.includes(project)),
    false,
  );
  const places = new Map<string, number[]>();
  for (const [index, part] of parts.entries()) {
    for (const test of keys(part, false)) {
      places.set(test, [...(places.get(test) ?? []), index + 1]);
    }
  }
  const known = new Set(expected);
  return [
    ...(expected.length === 0 ? ["the whole run lists no test"] : []),
    ...(known.size < expected.length ? ["the whole run lists a test twice"] : []),
    ...parts.flatMap((part, index) =>
      keys(part, true).sort().join("\n") === setup.join("\n")
        ? []
        : [`part ${index + 1} does not run the whole setup`],
    ),
    ...parts.flatMap((part, index) =>
      keys(part, false).length > 0 ? [] : [`part ${index + 1} has no test`],
    ),
    ...expected.filter((test) => !places.has(test)).map((test) => `in no part: ${test}`),
    ...[...places]
      .filter(([, where]) => where.length > 1)
      .map(([test, where]) => `in the parts ${where.join(" and ")}: ${test}`),
    ...[...places.keys()]
      .filter((test) => !known.has(test))
      .map((test) => `only in a part, not in the whole run: ${test}`),
  ];
}
