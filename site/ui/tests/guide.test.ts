import { describe, expect, it } from "vitest";
import { guideSections, guideSources } from "../src/data/guide";

describe("the kit's guide on Getting started", () => {
  it("has a German translation made from the current English guide", () => {
    const { enDigest, deSource } = guideSources();
    expect(
      deSource,
      "ui/src/components/README.md changed after its German translation: update " +
        "site/ui/src/content/guide/README.de.md and the sha256 in its first line",
    ).toBe(enDigest);
  });

  it("has the same sections in both languages", () => {
    const en = guideSections("en");
    const de = guideSections("de");
    expect(de.length).toBe(en.length);
    expect(en.length).toBeGreaterThanOrEqual(4);
    // The page shows the first section (the rules) and the last (adding a component).
    expect(en[0]?.title).toBe("Rules for every screen");
    expect(en.at(-1)?.title).toBe("Adding a component");
    expect(de[0]?.title).toBe("Regeln für jeden Bildschirm");
    expect(de.at(-1)?.title).toBe("Eine Komponente hinzufügen");
  });

  it("has the same number of rules and steps in both languages", () => {
    const count = (html: string, tag: string) => html.split(`<${tag}>`).length - 1;
    const [en, de] = [guideSections("en"), guideSections("de")];
    for (const [index, section] of en.entries()) {
      const other = de[index];
      expect(other).toBeDefined();
      expect(count(other?.html ?? "", "li"), section.title).toBe(count(section.html, "li"));
      expect(count(other?.html ?? "", "tr"), section.title).toBe(count(section.html, "tr"));
    }
  });
});
