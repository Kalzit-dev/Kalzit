import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  boldItems,
  capitalized,
  forcedColorSheets,
  KEYBOARD_EXAMPLES,
  keyboardRows,
  knownGaps,
} from "../src/data/accessibility";
import { kitFiles } from "../src/data/kit";
import { patternFiles, patternText } from "../src/data/patterns";
import { EXAMPLES } from "../src/examples/registry";
import { LOCALES, PATTERN_IDS } from "../src/i18n/routes";

describe("the pattern pages (board UiSite, frame 8)", () => {
  const exported = new Set(kitFiles().flatMap((file) => file.exports));

  it("have a page in both languages and no page without a pattern", () => {
    const expected = PATTERN_IDS.flatMap((id) => LOCALES.map((locale) => `${id}.${locale}`));
    expect(patternFiles().sort()).toEqual(expected.sort());
  });

  it("have the same sections in both languages, with examples and components that exist", () => {
    for (const id of PATTERN_IDS) {
      const en = patternText(id, "en");
      const de = patternText(id, "de");
      expect(
        de.sections.map((section) => section.id),
        id,
      ).toEqual(en.sections.map((section) => section.id));
      expect(
        de.sections.map((section) => section.example),
        id,
      ).toEqual(en.sections.map((section) => section.example));
      expect(de.components, id).toEqual(en.components);
      expect(de.table?.rows.length, id).toBe(en.table?.rows.length);
      for (const text of [en, de]) {
        expect(text.lead.length, id).toBeGreaterThan(0);
        expect(text.rule.length, id).toBeGreaterThan(0);
        for (const section of text.sections) {
          if (section.example !== undefined) {
            expect(EXAMPLES.has(section.example), `${id}: ${section.example}`).toBe(true);
          }
        }
        for (const component of text.components) {
          expect(exported.has(component), `${id}: ${component}`).toBe(true);
        }
      }
    }
  });
});

describe("the page Accessibility (board UiSite, frame 10)", () => {
  it("reads the guide's keyboard rows: bold name, then the text after the colon", () => {
    const items = boldItems(
      [
        "Each component brings its keys.",
        "",
        "- **Menus** (`ToolbarMenu`): arrow keys move,",
        "  Escape closes.",
        "- **Tag**: a toggle button.",
      ].join("\n"),
    );
    expect(items).toEqual([
      { name: "Menus (`ToolbarMenu`)", text: "arrow keys move, Escape closes." },
      { name: "Tag", text: "a toggle button." },
    ]);
    expect(() => boldItems("- no bold name")).toThrow(/bold name/);
    expect(capitalized("one tab stop")).toBe("One tab stop");
  });

  it("gives every keyboard row of the guide a live example, in both languages", () => {
    const en = keyboardRows("en");
    const de = keyboardRows("de");
    expect(en.length).toBe(Object.keys(KEYBOARD_EXAMPLES).length);
    expect(de.map((row) => row.example)).toEqual(en.map((row) => row.example));
    for (const row of en) expect(EXAMPLES.has(row.example), row.example).toBe(true);
    // The German rows are the translation, not the English text again.
    expect(de[0]?.html).not.toBe(en[0]?.html);
    for (const row of [...en, ...de]) expect(row.html).toMatch(/^[A-ZÄÖÜ<]/);
  });

  it("lists the kit's sheets with a forced-colors block", () => {
    const sheets = forcedColorSheets();
    expect(sheets.length).toBeGreaterThan(0);
    for (const sheet of sheets) {
      const css = readFileSync(resolve(process.cwd(), "../..", sheet), "utf8");
      expect(css, sheet).toMatch(/forced-colors\s*:\s*active/);
    }
  });

  it("shows every gap that is not fixed, and none from an empty table", () => {
    const table = [
      "| Id | Where | Severity | Gap | Proposed fix | Status |",
      "| --- | --- | --- | --- | --- | --- |",
      "| K1 | Select | medium | No name | Name it | open |",
      "| K2 | Tabs | low | Old | Done | fixed abc123 |",
      "| K3 | Drawer | low | Later | Move | not fixed: 0.9.1 |",
    ].join("\n");
    expect(knownGaps(table).map((gap) => gap.id)).toEqual(["K1", "K3"]);
    expect(knownGaps(table.split("\n").slice(0, 2).join("\n"))).toEqual([]);
    expect(Array.isArray(knownGaps())).toBe(true);
  });
});
