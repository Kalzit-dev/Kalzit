import { describe, expect, it } from "vitest";
import { ICON_NAMES } from "../../../ui/src/components/Icon";
import { componentPages } from "../src/data/pages";
import { searchIndex } from "../src/data/search";
import { tokens } from "../src/data/tokens";
import { type Entry, fold, grouped, prepare, search, wordsOf } from "../src/islands/searchMatch";

const entry = (k: Entry["k"], t: string, w = "", h = `/${t}/`): Entry => ({ k, t, d: "", h, w });

describe("the search's matching", () => {
  it("splits words at signs and at camelCase, and folds case and accents", () => {
    expect(wordsOf("IconButton loading · Button")).toEqual(["Icon", "Button", "loading", "Button"]);
    expect(wordsOf("--bg-surface")).toEqual(["bg", "surface"]);
    expect(fold("Schaltfläche")).toBe("schaltflache");
  });

  it("puts the title before the words of the page, and every query word must match", () => {
    const index = prepare([
      entry("component", "Skeleton", "Placeholders loading shimmer"),
      entry("prop", "loading · Button", "Shows spinner"),
      entry("component", "Button", "action words"),
    ]);
    const hits = search(index, "load");
    expect(hits.map((hit) => hit.entry.t)).toEqual(["loading · Button", "Skeleton"]);
    expect(hits[1]?.via).toBe("loading");
    expect(hits[0]?.via).toBeNull();
    expect(search(index, "load button").map((hit) => hit.entry.t)).toEqual(["loading · Button"]);
    expect(search(index, "nothing")).toEqual([]);
    expect(search(index, "   ")).toEqual([]);
  });

  it("finds a token by its name with the dashes, and the whole name first", () => {
    const index = prepare([entry("token", "--bg-surface"), entry("token", "--bg")]);
    expect(search(index, "--bg").map((hit) => hit.entry.t)).toEqual(["--bg", "--bg-surface"]);
  });

  it("keeps a few hits per kind and groups them in the order of the kinds", () => {
    const many = Array.from({ length: 10 }, (_, at) => entry("icon", `arrow${at}`));
    const hits = search(
      prepare([...many, entry("page", "Arrows"), entry("component", "Arrow")]),
      "arrow",
      3,
    );
    const groups = grouped(hits);
    expect(groups.map((group) => group.kind)).toEqual(["component", "icon", "page"]);
    expect(groups[1]?.hits).toHaveLength(3);
  });
});

describe("the search index", () => {
  const en = searchIndex("en");
  const de = searchIndex("de");

  it("holds every component page, prop, token and icon, in both languages", () => {
    for (const index of [en, de]) {
      const titles = (kind: Entry["k"]) =>
        new Set(index.filter((item) => item.k === kind).map((item) => item.t));
      for (const file of componentPages()) expect(titles("component").has(file), file).toBe(true);
      expect(titles("token").size).toBe(tokens().length);
      expect(titles("icon").size).toBe(ICON_NAMES.length);
      expect(titles("prop").has("loading · Button")).toBe(true);
      expect(index.every((item) => item.h.startsWith("/"))).toBe(true);
    }
    expect(en.find((item) => item.t === "Button" && item.k === "component")?.h).toBe(
      "/components/button/",
    );
    expect(de.find((item) => item.t === "Button" && item.k === "component")?.h).toBe(
      "/de/komponenten/button/",
    );
    expect(de.find((item) => item.t === "--bg")?.h).toBe("/de/grundlagen/tokens/#token--bg");
    expect(en.find((item) => item.t === "bell")?.h).toBe("/foundations/icons/?icon=bell");
  });

  it("finds Skeleton by the words of its page: load in English, Laden in German (frame 9)", () => {
    const loadEn = search(prepare(en), "load");
    // Its lead says "loading": it comes first among the components.
    expect(loadEn.find((hit) => hit.entry.k === "component")?.entry.t).toBe("Skeleton");
    const skeletonDe = search(prepare(de), "Laden").filter((hit) => hit.entry.t === "Skeleton");
    expect(skeletonDe).toHaveLength(1);
    expect(skeletonDe[0]?.via).toBe("Laden");
  });

  it("finds the foundations pages and their headings in the page's language", () => {
    expect(search(prepare(de), "Farben")[0]?.entry.h).toBe("/de/grundlagen/farben/");
    expect(search(prepare(en), "Spacing grid")[0]?.entry.h).toBe("/foundations/spacing/#grid");
  });
});
