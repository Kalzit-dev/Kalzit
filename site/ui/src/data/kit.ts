import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * The kit as the build sees it: the component files of ui/src/components and the components each
 * exports, recognized like the kit gallery's guard does (`export function Name`). Read at build
 * time from the same commit, so the site never lists a component that is not there.
 */
// From the project's folder (site/ui), where the build and the tests run: a bundled page module
// no longer sits next to this file.
export const UI_SRC = resolve(process.cwd(), "../../ui/src");
export const COMPONENTS_DIR = resolve(UI_SRC, "components");

export interface KitFile {
  /** The file name without `.tsx`. */
  file: string;
  /** The exported components, in the order of the file. */
  exports: string[];
}

export function kitFiles(): KitFile[] {
  return readdirSync(COMPONENTS_DIR)
    .filter((name) => /^[A-Z]\w*\.tsx$/.test(name) && !name.endsWith(".test.tsx"))
    .sort()
    .map((name) => ({
      file: name.replace(/\.tsx$/, ""),
      exports: [
        ...readFileSync(resolve(COMPONENTS_DIR, name), "utf8").matchAll(
          /^export function ([A-Z]\w*)/gm,
        ),
      ].map((match) => match[1] ?? ""),
    }));
}
