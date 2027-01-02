/**
 * The visual comparison in parts that run at the same time, one job each of ci.yml and of
 * visual.yml (`KALZIT_VISUAL_PART`, counted from 1). A part is a list of whole projects of visual.config.ts,
 * so a picture is in the part of its width and nowhere else. The projects are shared out by the
 * time their tests take (run 53180721807), not by their number: a picture at 3440 takes nearly
 * twice as long as one at 360. Without the variable a run takes every project.
 */
export const PARTS: readonly (readonly string[])[] = [
  ["820", "1280", "3440"],
  ["390", "2560", "kit 360"],
  ["360", "1280@2x", "kit 1280", "kit 1280@2x"],
];

/** The project every part needs first: it sets the part's own server up and seeds it. */
export const SETUP = "setup";

/** What is wrong with the parts for these projects: one that is in no part, in two or unknown. */
export function partFaults(
  projects: readonly string[],
  parts: readonly (readonly string[])[] = PARTS,
): string[] {
  const shared = parts.flat();
  const own = projects.filter((name) => name !== SETUP);
  return [
    ...own
      .filter((name) => !shared.includes(name))
      .map((name) => `the project ${name} is in no part`),
    ...shared
      .filter((name, index) => shared.indexOf(name) !== index)
      .map((name) => `the project ${name} is in two parts`),
    ...shared
      .filter((name) => !own.includes(name))
      .map((name) => `there is no project ${name}, but a part lists it`),
  ];
}

/** The projects of a part, with the setup; every project when `part` is undefined or empty. */
export function projectsOf<P extends { name: string }>(projects: P[], part?: string): P[] {
  const faults = partFaults(projects.map(({ name }) => name));
  if (faults.length > 0) {
    throw new Error(`visual/parts.ts: ${faults.join("; ")}`);
  }
  if (part === undefined || part === "") {
    return projects;
  }
  const names = /^[1-9]\d*$/.test(part) ? PARTS[Number(part) - 1] : undefined;
  if (names === undefined) {
    throw new Error(`KALZIT_VISUAL_PART is ${part}; the parts are 1 to ${PARTS.length}`);
  }
  return projects.filter(({ name }) => name === SETUP || names.includes(name));
}
