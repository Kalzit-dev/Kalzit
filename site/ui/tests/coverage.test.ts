import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { GROUPS, slugOf } from "../src/data/groups";
import { internalComponents } from "../src/data/internal";
import { kitFiles } from "../src/data/kit";

/**
 * Every component has its page (board UiSite, frame 11): each exported component of
 * ui/src/components/*.tsx stands on the page of its file, in English and German, unless it is on
 * the kit's INTERNAL list (ui/src/components/kitInternal.json, shared with the gallery's guard).
 * There is no list of pages still to write: a new component needs its page in the same change.
 */
const CONTENT = resolve(import.meta.dirname, "../src/content/components");
const files = kitFiles();
const internal = internalComponents();

/** The files with at least one component that is not internal: those need a page. */
const documented = files.filter((entry) => entry.exports.some((name) => !internal.has(name)));

function page(file: string, locale: "en" | "de"): string | null {
  const path = resolve(CONTENT, `${slugOf(file)}.${locale}.md`);
  return existsSync(path) ? readFileSync(path, "utf8") : null;
}

describe("the component pages", () => {
  it("put every component file into exactly one group of the navigation", () => {
    const grouped = GROUPS.flatMap((group) => group.files);
    const twice = grouped.filter((file, index) => grouped.indexOf(file) !== index);
    expect(twice, "files in more than one group (src/data/groups.ts)").toEqual([]);
    const missing = documented
      .map((entry) => entry.file)
      .filter((file) => !grouped.includes(file))
      .map((file) => `${file} (components/${file}.tsx)`);
    expect(missing, "add these files to a group in src/data/groups.ts").toEqual([]);
    const gone = grouped.filter((file) => !documented.some((entry) => entry.file === file));
    expect(gone, "groups name files the kit does not have (src/data/groups.ts)").toEqual([]);
  });

  it("give every exported component its page, with a section of its own", () => {
    const problems: string[] = [];
    for (const { file, exports } of documented) {
      const text = page(file, "en");
      if (text === null) {
        problems.push(
          ...exports
            .filter((name) => !internal.has(name))
            .map((name) => `Missing docs page: ${name} (components/${file}.tsx)`),
        );
        continue;
      }
      for (const name of exports.filter((name) => !internal.has(name))) {
        const section = new RegExp(`^## ${name}$`, "m");
        if (name !== file && !section.test(text)) {
          problems.push(`Missing section: ${name} on components/${slugOf(file)}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it("have no page for a component that is gone", () => {
    const slugs = new Set(documented.map((entry) => slugOf(entry.file)));
    const stale = existsSync(CONTENT)
      ? readdirSync(CONTENT)
          .map((name) => name.replace(/\.(en|de)\.md$/, ""))
          .filter((slug) => !slugs.has(slug))
          .map((slug) => `Stale docs page: components/${slug}`)
      : [];
    expect([...new Set(stale)]).toEqual([]);
  });

  it("exist in both languages", () => {
    const missing: string[] = [];
    for (const { file } of documented) {
      const en = page(file, "en") !== null;
      const de = page(file, "de") !== null;
      if (en && !de) missing.push(`Missing de page: components/${slugOf(file)}`);
      if (de && !en) missing.push(`Missing en page: components/${slugOf(file)}`);
    }
    expect(missing).toEqual([]);
  });

  it("keep the INTERNAL list to components that exist", () => {
    const names = new Set(files.flatMap((entry) => entry.exports));
    expect([...internal.keys()].filter((name) => !names.has(name))).toEqual([]);
  });
});
