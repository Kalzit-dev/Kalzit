import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  type Box,
  judge,
  judgeHeader,
  judgeOneLine,
  judgePane,
  judgePanel,
  judgePopup,
  judgeRow,
  judgeSheet,
  type Known,
  keyOf,
  type MeasuredHeader,
  type MeasuredOneLine,
  type MeasuredPane,
  type MeasuredPanel,
  type MeasuredSheet,
  RULES,
  ratchet,
  ratchetMessage,
  type Seen,
  WIDTHS,
} from "./layout-rules";

const box = (x: number, y: number, width: number, height: number): Box => ({ x, y, width, height });

/**
 * An admin page header at 360 px: a 312 px row (24 px gutters), a gap of 12 px; the actions are
 * the "..." menu alone (32 px), as on the Team page on 5 Dec, or wider ones.
 */
const header = (actions: Box): MeasuredHeader => ({
  kind: "header",
  element: "div.admin-section__top > div.admin-section__header",
  row: box(24, 80, 312, 120),
  gap: 12,
  heading: box(24, 80, 190, 32),
  actions,
});

describe("header rule", () => {
  it("reports compact actions under the title: the bug of 5 Dec (#511)", () => {
    // Before #511 the heading took the whole row and the actions moved below its lead.
    const found = judgeHeader({ ...header(box(24, 168, 32, 32)), heading: box(24, 80, 312, 32) });
    expect(found).toEqual([
      expect.objectContaining({
        rule: "header-actions-wrapped",
        element: "div.admin-section__top > div.admin-section__header",
      }),
    ]);
    expect(found[0]?.detail).toBe(
      "actions 32 px wide stand under the title in a 312 px row (they fit beside it up to 113 px)",
    );
  });

  it("passes actions beside the title, aligned to it", () => {
    expect(judgeHeader(header(box(304, 80, 32, 32)))).toEqual([]);
  });

  it("passes wide actions that move below because they do not fit beside a title", () => {
    expect(judgeHeader(header(box(24, 168, 200, 32)))).toEqual([]);
  });

  it("passes a header without actions or without a visible title line", () => {
    expect(judgeHeader({ ...header(box(0, 0, 0, 0)), actions: null })).toEqual([]);
    expect(judgeHeader({ ...header(box(24, 168, 40, 32)), heading: null })).toEqual([]);
  });

  it("treats the share of the row as the limit, gap included", () => {
    // 0.4 * 312 = 124.8; with the gap of 12 px, 112 px of actions still count as compact.
    expect(judgeHeader(header(box(24, 168, 112, 32)))).toHaveLength(1);
    expect(judgeHeader(header(box(24, 168, 113, 32)))).toEqual([]);
  });
});

describe("row rules", () => {
  const item = (element: string, at: Box, button: string | null = "medium") => ({
    element,
    box: at,
    button,
  });

  it("passes buttons of one size and one height side by side", () => {
    expect(
      judgeRow({
        kind: "row",
        element: "div.dialog__footer",
        items: [item("button.a", box(0, 0, 80, 32)), item("button.b", box(88, 0, 80, 32))],
      }),
    ).toEqual([]);
  });

  it("reports buttons of one size with different heights", () => {
    const found = judgeRow({
      kind: "row",
      element: "div.dialog__footer",
      items: [item("button.a", box(0, 0, 80, 32)), item("button.b", box(88, 0, 80, 50))],
    });
    expect(found.map((one) => one.rule)).toEqual(["row-unequal-height"]);
    expect(found[0]?.detail).toBe("medium buttons of 32 px, 50 px in one row");
  });

  it("does not compare a small button with a medium one, or other items", () => {
    expect(
      judgeRow({
        kind: "row",
        element: "div.list__actions",
        items: [
          item("button.a", box(0, 0, 80, 32)),
          item("button.b", box(88, 0, 60, 24), "small"),
          item("div.select", box(160, 0, 120, 40), null),
        ],
      }),
    ).toEqual([]);
  });

  it("reports items that overlap, but not ones that only touch", () => {
    const touching = judgeRow({
      kind: "row",
      element: "div.page__actions",
      items: [item("button.a", box(0, 0, 80, 32)), item("button.b", box(80.5, 0, 80, 32))],
    });
    expect(touching).toEqual([]);
    const overlapping = judgeRow({
      kind: "row",
      element: "div.page__actions",
      items: [item("button.a", box(0, 0, 80, 32)), item("button.b", box(60, 0, 80, 32))],
    });
    expect(overlapping.map((one) => one.rule)).toEqual(["row-overlap"]);
  });
});

describe("one-line rules", () => {
  const control = (patch: Partial<MeasuredOneLine>): MeasuredOneLine => ({
    kind: "one-line",
    element: "div.page__actions > button.button.button--primary",
    content: box(10, 10, 100, 20),
    text: box(30, 12, 70, 16),
    lines: 1,
    cutWithTitle: false,
    ...patch,
  });

  it("passes a label on one line inside its box", () => {
    expect(judgeOneLine(control({}))).toEqual([]);
  });

  it("reports a label on two lines", () => {
    expect(judgeOneLine(control({ lines: 2 })).map((one) => one.rule)).toEqual(["one-line-wraps"]);
  });

  it("reports a label running past its box, unless cut with an ellipsis and titled", () => {
    const past = control({ text: box(30, 12, 120, 16) });
    expect(judgeOneLine(past).map((one) => one.rule)).toEqual(["text-overflow"]);
    expect(judgeOneLine({ ...past, cutWithTitle: true })).toEqual([]);
  });

  it("passes a control without text (an icon only)", () => {
    expect(judgeOneLine(control({ text: null, lines: 0 }))).toEqual([]);
  });
});

describe("popup rules", () => {
  const viewport = { width: 360, height: 800 };

  it("passes a popup inside the viewport next to its trigger", () => {
    expect(
      judgePopup({
        kind: "popup",
        element: "main > div.menu",
        box: box(150, 140, 200, 160),
        viewport,
        trigger: box(304, 100, 32, 32),
      }),
    ).toEqual([]);
  });

  it("reports a popup that sticks out of the viewport", () => {
    const found = judgePopup({
      kind: "popup",
      element: "main > div.menu",
      box: box(250, 140, 200, 160),
      viewport,
      trigger: null,
    });
    expect(found.map((one) => one.rule)).toEqual(["popup-outside-viewport"]);
    expect(found[0]?.detail).toBe("90 px outside the 360 x 800 viewport");
  });

  it("reports a popup far from the control that opened it", () => {
    const found = judgePopup({
      kind: "popup",
      element: "main > div.menu",
      box: box(10, 500, 200, 160),
      viewport,
      trigger: box(304, 100, 32, 32),
    });
    expect(found.map((one) => one.rule)).toEqual(["popup-away-from-trigger"]);
  });
});

/**
 * The dashboard of issue #637 at 1280 px in edit mode: the inspector's drawer at the canvas' right
 * edge (x 900 to 1260), a table's sticky heading row reaching under it, and a graph panel with its
 * toolbar and its style sheet.
 */
describe("sheet rule", () => {
  const sheet = (sheetOnTop: boolean, at = box(700, 140, 300, 32)): MeasuredSheet => ({
    kind: "sheet",
    element: "div.dash-canvas > div.dash-inspector",
    box: box(900, 120, 360, 640),
    stickies: [{ element: "table.vt > thead.vt__head", box: at, sheetOnTop }],
  });

  it("reports a sticky table heading drawn over the sheet: the bug of #637", () => {
    expect(judgeSheet(sheet(false))).toEqual([
      {
        rule: "sheet-under-sticky",
        element: "div.dash-canvas > div.dash-inspector",
        detail: "table.vt > thead.vt__head is drawn over the sheet (100 px x 32 px)",
      },
    ]);
  });

  it("passes a sticky heading under the sheet", () => {
    expect(judgeSheet(sheet(true))).toEqual([]);
  });

  it("passes a sticky part that only touches the sheet", () => {
    expect(judgeSheet(sheet(false, box(600, 140, 300, 32)))).toEqual([]);
  });
});

describe("panel rule", () => {
  const panel = (at: Box, visible = box(240, 0, 1040, 800)): MeasuredPanel => ({
    kind: "panel",
    element: "div.dash-grid > article.panel-card",
    box: at,
    visible,
  });

  it("passes a panel inside what is visible", () => {
    expect(judgePanel(panel(box(264, 160, 600, 400)))).toEqual([]);
    // Below the window: the page scrolls down to it, nothing is cut sideways.
    expect(judgePanel(panel(box(264, 1600, 600, 400)))).toEqual([]);
  });

  it("reports a panel cut off at the left: the bug of #637", () => {
    expect(judgePanel(panel(box(180, 160, 600, 400)))).toEqual([
      {
        rule: "panel-cut-off",
        element: "div.dash-grid > article.panel-card",
        detail: "cut off 60 px at the left",
      },
    ]);
  });

  it("reports a panel cut off at the right", () => {
    expect(judgePanel(panel(box(700, 160, 600, 400)))[0]?.detail).toBe(
      "cut off 20 px at the right",
    );
  });
});

describe("pane rule", () => {
  const pane = (at: Box, visible = box(-1e9, 150, 2e9, 450)): MeasuredPane => ({
    kind: "pane",
    element: "div.graph__body > section.graph__details",
    box: at,
    toolbar: box(280, 160, 560, 32),
    visible,
  });

  it("passes a pane below the toolbar, its top visible", () => {
    expect(judgePane(pane(box(600, 200, 240, 360)))).toEqual([]);
  });

  it("reports a pane whose top lies under the toolbar: the bug of #637", () => {
    expect(judgePane(pane(box(600, 176, 240, 360)))).toEqual([
      {
        rule: "pane-top-hidden",
        element: "div.graph__body > section.graph__details",
        detail: "its top 16 px lies under the toolbar",
      },
    ]);
  });

  it("reports a pane whose top is scrolled away inside its panel", () => {
    expect(judgePane(pane(box(600, 120, 240, 360), box(-1e9, 200, 2e9, 400)))[0]?.detail).toBe(
      "its top 80 px is clipped by a box around it",
    );
  });

  it("passes a pane beside the toolbar, not under it", () => {
    expect(
      judgePane({ ...pane(box(900, 150, 240, 360)), visible: box(-1e9, -1e9, 2e9, 2e9) }),
    ).toEqual([]);
  });

  it("passes a pane without a toolbar", () => {
    expect(judgePane({ ...pane(box(600, 200, 240, 360)), toolbar: null })).toEqual([]);
  });
});

describe("judge", () => {
  it("judges every kind it measured", () => {
    const found = judge([
      { ...header(box(24, 168, 32, 32)), heading: box(24, 80, 312, 32) },
      {
        kind: "one-line",
        element: "button.x",
        content: box(0, 0, 10, 10),
        text: box(0, 0, 10, 10),
        lines: 3,
        cutWithTitle: false,
      },
    ]);
    expect(found.map((one) => one.rule)).toEqual(["header-actions-wrapped", "one-line-wraps"]);
    const more = judge([
      {
        kind: "sheet",
        element: "div.s",
        box: box(0, 0, 100, 100),
        stickies: [{ element: "thead.t", box: box(50, 0, 100, 20), sheetOnTop: false }],
      },
      {
        kind: "panel",
        element: "article.p",
        box: box(-10, 0, 100, 100),
        visible: box(0, 0, 500, 500),
      },
      {
        kind: "pane",
        element: "section.q",
        box: box(0, 10, 100, 100),
        toolbar: box(0, 0, 100, 20),
        visible: box(0, 0, 500, 500),
      },
    ]);
    expect(more.map((one) => one.rule)).toEqual([
      "sheet-under-sticky",
      "panel-cut-off",
      "pane-top-hidden",
    ]);
  });
});

describe("ratchet", () => {
  const violation = {
    rule: "header-actions-wrapped" as const,
    element: "div.admin-section__top > div.admin-section__header",
    detail: "...",
  };
  const seen = (width: number): Seen => ({ page: "team", width, where: "light", violation });
  const known = (width: number): Known => ({
    page: "team",
    width,
    rule: "header-actions-wrapped",
    element: violation.element,
    reason: "SEN-1",
  });

  it("fails on a new violation, once per key", () => {
    const result = ratchet("team", WIDTHS, [seen(360), { ...seen(360), where: "dark" }], []);
    expect(result.unexpected).toHaveLength(1);
    expect(result.fixed).toEqual([]);
    expect(ratchetMessage(result)).toContain(
      "new: team @360 header-actions-wrapped div.admin-section__top > div.admin-section__header (light)",
    );
  });

  it("passes a known violation", () => {
    expect(ratchet("team", WIDTHS, [seen(360)], [known(360)])).toEqual({
      unexpected: [],
      fixed: [],
    });
  });

  it("fails on a known violation that is gone, so the list only shrinks", () => {
    const result = ratchet("team", WIDTHS, [], [known(360)]);
    expect(result.fixed).toEqual([known(360)]);
    expect(ratchetMessage(result)).toContain("fixed, remove it from e2e/layout-rules.known.json");
  });

  it("leaves known entries of other pages and widths alone", () => {
    const other = { ...known(360), page: "members" };
    expect(ratchet("team", [768], [], [known(360), other])).toEqual({ unexpected: [], fixed: [] });
  });
});

describe("the list of known violations", () => {
  const list = JSON.parse(
    readFileSync(join(import.meta.dirname, "..", "layout-rules.known.json"), "utf8"),
  ) as Known[];

  it("names real rules and widths, each once, with a reason, in order", () => {
    for (const entry of list) {
      expect(RULES).toContain(entry.rule);
      expect(WIDTHS as readonly number[]).toContain(entry.width);
      expect(entry.reason.trim()).not.toBe("");
    }
    const keys = list.map(keyOf);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual([...keys].sort());
  });
});
