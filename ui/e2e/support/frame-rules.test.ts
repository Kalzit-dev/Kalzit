import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  FRAME_WIDTHS,
  judgeAll,
  judgeFrame,
  judgeRing,
  type MeasuredFrame,
  type MeasuredRing,
  RING_WIDTHS,
  ringCuts,
} from "./frame-rules";
import { type Box, type Known, keyOf, RULES } from "./layout-rules";

const box = (x: number, y: number, width: number, height: number): Box => ({ x, y, width, height });

/**
 * The settings section list of 0.8.8: a 216 px wide list that scrolls (`overflow-y: auto`, so it
 * clips sideways too), an entry as wide as the list, the global ring of 2 px at 2 px offset.
 */
const settingsEntry = (border: Box, list: Box = box(100, 200, 216, 400)): MeasuredRing => ({
  kind: "ring",
  element: "li.settings-nav__item > a.settings-nav__link",
  border,
  ring: box(border.x - 4, border.y - 4, border.width + 8, border.height + 8),
  clips: [{ element: "nav.settings-nav > ul.settings-nav__list", box: list, x: true, y: true }],
});

describe("ring-clipped", () => {
  it("reports the ring of an entry flush with its list's sides: the glitch of 0.8.8 (UT-14)", () => {
    const found = judgeRing(settingsEntry(box(100, 240, 216, 36)));
    expect(found).toEqual([
      {
        rule: "ring-clipped",
        element: "li.settings-nav__item > a.settings-nav__link",
        detail:
          "focus ring cut by nav.settings-nav > ul.settings-nav__list on the left (4 px), right (4 px)",
      },
    ]);
  });

  it("passes an inset ring (the main sidebar's fix): it lies inside the border box", () => {
    const entry = settingsEntry(box(100, 240, 216, 36));
    expect(judgeRing({ ...entry, ring: entry.border })).toEqual([]);
  });

  it("passes a list with room for the ring around its entries", () => {
    expect(judgeRing(settingsEntry(box(104, 240, 208, 36)))).toEqual([]);
  });

  it("leaves an entry scrolled half out of its list alone: a scroll position, not a cut ring", () => {
    // The entry starts 10 px above the list's top: only the sides still count.
    const entry = settingsEntry(box(104, 190, 208, 36));
    expect(judgeRing(entry)).toEqual([]);
  });

  it("only counts the axes a clip clips", () => {
    const entry = settingsEntry(box(100, 240, 216, 36));
    const [first] = entry.clips;
    if (first === undefined) throw new Error("no clip");
    const clip = { ...first, x: false };
    expect(ringCuts(entry, clip)).toEqual([]);
    expect(ringCuts(entry, { ...clip, x: true, y: false }).map((cut) => cut.side)).toEqual([
      "left",
      "right",
    ]);
  });

  it("ignores half a pixel of rounding", () => {
    const entry = settingsEntry(box(100.5, 240, 215, 36));
    expect(judgeRing({ ...entry, ring: box(100.1, 239.6, 215.8, 36.8) })).toEqual([]);
  });

  it("names the nearest clip that cuts, once per element", () => {
    const entry = settingsEntry(box(100, 240, 216, 36));
    const outer = { element: "div.shell__main", box: box(0, 0, 2000, 2000), x: true, y: true };
    const twice = judgeAll([entry, { ...entry, clips: [outer, ...entry.clips] }]);
    expect(twice).toHaveLength(1);
    expect(twice[0]?.detail).toContain("ul.settings-nav__list");
  });
});

/** The settings search of 0.8.8: the field ends at 513 px, the card's inside at 502 px. */
const searchField = (fieldWidth: number): MeasuredFrame => ({
  kind: "frame",
  element: "div.settings-nav__top > div.settings-search__field",
  box: box(297, 120, fieldWidth, 36),
  frame: "aside.settings-frame__side > nav.settings-nav",
  inner: box(286, 100, 216, 600),
  sides: { left: true, right: true, top: true, bottom: true },
});

describe("box-outside-frame", () => {
  it("reports the search field past its card: the glitch of 0.8.8 (G2)", () => {
    expect(judgeFrame(searchField(216))).toEqual([
      {
        rule: "box-outside-frame",
        element: "div.settings-nav__top > div.settings-search__field",
        detail:
          "runs past the frame of aside.settings-frame__side > nav.settings-nav on the right (11 px)",
      },
    ]);
  });

  it("passes a field inside the card's padding box", () => {
    expect(judgeFrame(searchField(192))).toEqual([]);
  });

  it("ignores a side the frame does not draw or that clips", () => {
    const frame = searchField(216);
    expect(judgeFrame({ ...frame, sides: { ...frame.sides, right: false } })).toEqual([]);
  });

  it("ignores a pixel of rounding", () => {
    expect(judgeFrame(searchField(206))).toEqual([]);
  });
});

describe("the lists of known ring and frame violations", () => {
  const read = (file: string) =>
    JSON.parse(readFileSync(join(import.meta.dirname, "..", file), "utf8")) as Known[];

  for (const [file, rule, widths] of [
    ["focus-rings.known.json", "ring-clipped", RING_WIDTHS],
    ["frames.known.json", "box-outside-frame", FRAME_WIDTHS],
  ] as const) {
    it(`${file}: its own rule and widths, each entry once, with a reason, in order`, () => {
      const list = read(file);
      for (const entry of list) {
        expect(RULES).toContain(entry.rule);
        expect(entry.rule).toBe(rule);
        expect(widths as readonly number[]).toContain(entry.width);
        expect(entry.reason.trim()).not.toBe("");
      }
      const keys = list.map(keyOf);
      expect(new Set(keys).size).toBe(keys.length);
      expect(keys).toEqual([...keys].sort());
    });
  }
});
