import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readSheets, restylesEverything, splitList } from "../test/cssCascade";
import { parseCss, type StyleRule } from "../test/cssParse";

/**
 * Layout defects found on the screens and fixed at their root, kept as rules of the stylesheets
 * so they do not come back.
 */

const SRC_DIR = resolve(import.meta.dirname, "..");

function rules(file: string): StyleRule[] {
  return parseCss(readFileSync(resolve(SRC_DIR, file), "utf8"));
}

function value(file: string, selector: string, property: string, context?: RegExp): string[] {
  return rules(file)
    .filter((rule) =>
      rule.selector
        .split(/,(?![^()]*\))/)
        .map((part) => part.trim().replace(/\s+/g, " "))
        .includes(selector),
    )
    .filter((rule) => context === undefined || rule.context.some((c) => context.test(c)))
    .flatMap((rule) => rule.declarations)
    .filter((declaration) => declaration.property === property)
    .map((declaration) => declaration.value);
}

describe("layout guards", () => {
  it("keeps a graph panel's step bar inside the panel, its list scrolling", () => {
    expect(value("panels/graph/graph.css", ".graph-steps", "grid-template-columns")).toContain(
      "minmax(0, 1fr)",
    );
  });

  it("gives the graph layout choice a ghost button's inset, so a wrapped label is not cut", () => {
    expect(value("panels/graph/graph.css", ".graph__layout", "padding-inline-start")).toContain(
      "var(--space-ghost-inset)",
    );
  });

  it("lines the outer cells of the AI tables up with the card's inset", () => {
    const head = value("features/ai/admin/ai-admin.css", ".ai-card__head", "padding")[0];
    const inset = head?.split(" ")[1];
    expect(inset).toBe("var(--space-4)");
    expect(
      value(
        "features/ai/admin/ai-admin.css",
        ".ai-table :is(th, td):first-child",
        "padding-inline-start",
      ),
    ).toContain(inset);
    expect(
      value(
        "features/ai/admin/ai-admin.css",
        ".ai-table :is(th, td):last-child",
        "padding-inline-end",
      ),
    ).toContain(inset);
  });

  it("never cuts the chosen step type; its button wraps instead", () => {
    // Sized to the chosen name, growing but never shrinking below it.
    expect(value("analysis/analysis.css", ".steps__add > .select", "flex")).toContain("1 0 auto");
    expect(value("analysis/analysis.css", ".steps__add > .select", "field-sizing")).toContain(
      "content",
    );
    expect(value("analysis/analysis.css", ".steps__add > .button", "flex")).toContain("none");
  });

  it("stacks only fields in a narrow settings section; switches stay beside their text", () => {
    expect(value("features/settings/settings.css", ".settings-column", "container")).toContain(
      "settings-main / inline-size",
    );
    const narrow = rules("features/settings/settings.css").filter((rule) =>
      rule.context.some((c) => /@container settings-main \(width < 32rem\)/.test(c)),
    );
    const stacked = narrow.filter((rule) =>
      rule.declarations.some((d) => d.property === "flex-basis" && d.value === "100%"),
    );
    expect(stacked.length).toBeGreaterThan(0);
    for (const rule of stacked) {
      const selector = rule.selector.replace(/\s+/g, " ");
      // Never every row: only those whose control is a field, a select or a text area.
      expect(selector).toMatch(/:has\(.*select.*textarea.*\) > \.settings-row__text$/);
      expect(selector).toContain(':not([type="checkbox"], [type="radio"])');
    }
  });

  it("gives the data source list the whole width while its side panel is open", () => {
    // Final UI run FR-1: pages are capped, but table and panel side by side need more room.
    const open = ".page:has(.ds-list .ds-layout--drawer)";
    expect(value("features/datasources/datasources.css", open, "max-width")).toEqual(["none"]);
  });

  it("fits Ask to the window on desktop, so the composer stays in view", () => {
    expect(
      value(
        "features/ai/chat/chat.css",
        ".shell__main:has(.ask)",
        "height",
        /not \(max-width: 64rem\)/,
      ),
    ).toContain("100dvh");
    expect(
      value(
        "features/ai/chat/chat.css",
        ".ask__messages",
        "overflow-y",
        /not \(max-width: 64rem\)/,
      ),
    ).toContain("auto");
    // The page keeps a least height, below which a short window scrolls it.
    expect(
      value("features/ai/chat/chat.css", ".ask", "min-height", /not \(max-width: 64rem\)/),
    ).toContain("var(--size-result)");
    // The side pane grows with its content and the page scrolls it (final UI run FR-57, which
    // replaces GS-13's main area without a scroll); the conversation holds below the top bar,
    // a window high, so the composer stays in view while the page scrolls.
    for (const property of ["overflow", "overflow-y"]) {
      expect(value("features/ai/chat/chat.css", ".shell__main:has(.ask)", property)).toEqual([]);
      expect(value("features/ai/chat/chat.css", ".ask-context", property)).toEqual([]);
    }
    const main = (property: string) =>
      value("features/ai/chat/chat.css", ".ask__main", property, /not \(max-width: 64rem\)/);
    expect(main("position")).toContain("sticky");
    expect(main("height").join(" ")).toContain("100dvh");
    expect(main("overflow-y")).toContain("auto");
  });

  it("keeps ids and keys in the plugin table on one line instead of crushing the name column", () => {
    expect(
      value("features/plugins/plugins.css", ".plugins-table .plugins-mono", "white-space"),
    ).toContain("nowrap");
  });

  it("squares the toolbar group's inner corners, so no seam shows between its controls", () => {
    const css = "features/dashboards/toolbar.css";
    expect(
      value(css, ".dash-toolbar :where(.time-controls, .split-control) .button", "border-radius"),
    ).toContain("0");
    expect(
      value(
        css,
        ".dash-toolbar :where(.time-controls, .split-control) > :where(:first-child) .button",
        "border-radius",
      ),
    ).toContain("var(--radius-md-inner) 0 0 var(--radius-md-inner)");
  });

  it("keeps the hidden texts of a sidebar row inside the scrolling navigation", () => {
    // `.visually-hidden` and the rail's hidden labels are absolute: the row is their frame.
    expect(value("styles/components.css", ".nav-link", "position")).toContain("relative");
    // The Pinned heading is hidden in the rail: its section is its frame.
    expect(value("shell/shellUx.css", ".shell__pins", "position")).toContain("relative");
  });

  it("draws the First steps check inside its circle", () => {
    const css = "shell/shellUx.css";
    // A 1rem circle with a border on each side leaves less than 1rem for the icon: the circle is
    // a step larger, the check keeps the full size (12 px only for icons drawn for it).
    expect(value(css, ".setup__mark", "width")).toContain("var(--space-5)");
    expect(value(css, ".setup__mark", "border")).toContain(
      "var(--border-width) solid var(--border-strong)",
    );
    expect(value(css, ".setup__mark .icon", "width")).toEqual(["var(--icon-size)"]);
    expect(value(css, ".setup__mark .icon", "height")).toEqual(["var(--icon-size)"]);
  });

  it("drops the catalog status separators where the line wraps", () => {
    expect(
      value("features/plugins/catalog.css", ".catalog-status__sep", "display", /@container/),
    ).toContain("none");
  });
});

describe("style work while a page is used", () => {
  it("names what a :has() restyles, never everything inside", () => {
    const found = readSheets(SRC_DIR).flatMap(({ file, rules: sheet }) =>
      sheet.flatMap((rule) =>
        splitList(rule.selector)
          .filter(restylesEverything)
          .map((selector) => `${file}:${rule.line} ${selector}`),
      ),
    );
    expect(found, "Give the subject a class, or the outer element a class or attribute").toEqual(
      [],
    );
  });

  it("reads every rule: none is nested in another, where this guard would not see it", () => {
    const nested = readSheets(SRC_DIR).flatMap(({ file, rules: sheet }) =>
      sheet
        .filter((rule) => rule.declarations.some(({ property }) => property.includes("{")))
        .map((rule) => `${file}:${rule.line} ${rule.selector}`),
    );
    expect(nested).toEqual([]);
    const [outer] = parseCss(".a:has(.b) { color: red; & > * { flex: none } }");
    expect(outer?.declarations.some(({ property }) => property.includes("{"))).toBe(true);
  });

  it("catches a bare subject after a :has(), and no other", () => {
    for (const selector of [
      ".a:has(> :nth-child(2)) > *",
      ".a:has(.b) > :not(.c)",
      ".a:has(.b) .d > :first-child",
      ".a:not(:has(.b)) *",
      ".a:has(.b) > :is(*)",
      ".a:has(.b) > :where(.c, *)",
      ":is(.a:has(.b) > *)",
      ":where(.a:has(.b) > *) .c",
      ".a:has(.b) > :hover",
      ".a:has(.b) > :empty",
      ".a:has(.b) div",
    ]) {
      expect(restylesEverything(selector), selector).toBe(true);
    }
    for (const selector of [
      ".a:has(.b)",
      ".a:has(.b) > .c",
      ".a:has(.b) > .c:hover",
      ".a:has(.b) div.c",
      ".a:has(.b) > :is(.c, .d)",
      ".a:has(.b) :is(tbody, tr, td)",
      ":is(.a:has(.b), .c)",
      ".a:has(.b) > [data-c]",
      ".a > *",
      ".a > :not(:has(.b))",
    ]) {
      expect(restylesEverything(selector), selector).toBe(false);
    }
  });

  it("keeps a panel's cell on the card, so a new one does not restyle its content", () => {
    for (const name of ["--col", "--row", "--w", "--h"]) {
      expect(value("features/dashboards/dashboards.css", `@property ${name}`, "inherits")).toEqual([
        "false",
      ]);
    }
  });
});
