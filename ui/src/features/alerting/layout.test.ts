import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseCss, type StyleRule } from "../../test/cssParse";

/**
 * Layout defects of the alerting screens found in the UI pass of 2026-11 and fixed at their root,
 * kept as rules of the stylesheet so they do not come back.
 */

const RULES: StyleRule[] = parseCss(
  readFileSync(resolve(import.meta.dirname, "alerting.css"), "utf8"),
);

function value(selector: string, property: string, context?: RegExp): string[] {
  return RULES.filter((rule) =>
    rule.selector
      .split(/,(?![^()]*\))/)
      .map((part) => part.trim().replace(/\s+/g, " "))
      .includes(selector),
  )
    .filter((rule) =>
      context === undefined
        ? !rule.context.some((c) => c.startsWith("@container"))
        : rule.context.some((c) => context.test(c)),
    )
    .flatMap((rule) => rule.declarations)
    .filter((declaration) => declaration.property === property)
    .map((declaration) => declaration.value);
}

describe("alerting layout guards", () => {
  it("keeps a list's frame from widening the page: it is a size container, the kit's box in it scrolls", () => {
    expect(value(".alert-table-wrap", "container")).toEqual(["alert-list / inline-size"]);
    // The kit's TableScroll inside scrolls and joins the tab order; a frame that scrolled itself
    // would be a scroll box the keyboard cannot reach.
    expect(value(".alert-table-wrap", "overflow-x")).toEqual([]);
  });

  it("lets a wide list scroll: every list frame holds the kit's box, and that box scrolls", () => {
    const kit = parseCss(
      readFileSync(resolve(import.meta.dirname, "../../components/table.css"), "utf8"),
    );
    const scroll = kit
      .filter((rule) => rule.selector.trim() === ".table-scroll")
      .flatMap((rule) => rule.declarations)
      .filter((declaration) => declaration.property === "overflow-x")
      .map((declaration) => declaration.value);
    expect(scroll).toEqual(["auto"]);
    for (const page of ["HistoryPage.tsx", "RuleRouting.tsx"]) {
      const source = readFileSync(resolve(import.meta.dirname, page), "utf8");
      expect(source, page).toContain("alert-table-wrap");
      expect(source, page).toContain("<TableScroll");
    }
    // The lists of board Redesign089 hold the kit's box in a frame of their own.
    for (const list of ["ContactPointList.tsx", "RuleList.tsx", "SilenceList.tsx"]) {
      const source = readFileSync(resolve(import.meta.dirname, list), "utf8");
      expect(source, list).toContain("<TableScroll");
    }
  });

  it("draws a segmented control as wide as its options, also in a column of fields", () => {
    expect(value(".alert-seg", "width")).toEqual(["fit-content"]);
    expect(value(".alert-seg", "max-width")).toEqual(["100%"]);
  });

  it("starts the editor's two columns on one line: the empty error region takes no gap", () => {
    expect(value(".alert-editor__form > .form-alert:empty", "margin-bottom")).toEqual([
      "calc(var(--space-4) * -1)",
    ]);
    // The same step as the column's own gap, which it takes back.
    expect(value(".alert-editor__form", "gap")).toEqual(["var(--space-4)"]);
  });

  it("leaves the gaps between the blocks of a list page to the page", () => {
    expect(
      value(
        ".page > :is(.alert-tabs, .alert-note, .alert-hint, .alert-toolbar, .alert-timeline)",
        "margin",
      ),
    ).toEqual(["0"]);
  });

  it("gives the small controls a pointer target of 24 px", () => {
    // The "active" switch row.
    expect(value(".alert-switch-row", "min-height")).toEqual(["var(--control-height)"]);
  });
});
