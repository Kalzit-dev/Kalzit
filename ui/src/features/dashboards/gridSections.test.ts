import { describe, expect, it } from "vitest";
import { arrangeInSection, layoutSections } from "./layout";
import type { GridPos, PanelModel } from "./model";

/** The grid engine (`lib/grid`) on a dashboard's sections: rows, repeats and unchanged places. */

describe("arranging in one section", () => {
  it("arranges a repeated panel as one panel, as stored, and leaves other sections alone", () => {
    const panel = (id: string, grid: GridPos, extra: Partial<PanelModel> = {}): PanelModel => ({
      id,
      type: "stat",
      title: id,
      grid,
      targets: [],
      transformations: [],
      options: {},
      fieldConfig: {},
      ...extra,
    });
    const rows = [{ id: "r", title: "R", collapsed: false }];
    const panels = [
      panel(
        "rep",
        { x: 0, y: 0, w: 8, h: 4 },
        {
          repeat: { variable: "host", direction: "horizontal" },
        },
      ),
      panel("b", { x: 8, y: 0, w: 8, h: 4 }),
      panel("in-row", { x: 0, y: 0, w: 8, h: 4 }, { rowId: "r" }),
    ];
    const moved = arrangeInSection(panels, "b", { x: 0, y: 0, w: 8, h: 4 }, rows);
    expect(moved.find((p) => p.id === "rep")?.grid).toEqual({ x: 0, y: 4, w: 8, h: 4 });
    expect(moved.find((p) => p.id === "rep")?.repeat).toEqual({
      variable: "host",
      direction: "horizontal",
    });
    // A panel of another section is never pushed.
    expect(moved.find((p) => p.id === "in-row")).toBe(panels[2]);
    // In edit mode the repeated panel is still drawn once, at its stored place.
    const sections = layoutSections(moved, rows, { host: ["a", "b", "c"] }, false);
    expect(sections[0]?.panels.filter((p) => p.panel.id === "rep")).toHaveLength(1);
  });
});

describe("an arrange that leaves the panel where it is", () => {
  const panel = (id: string, grid: GridPos): PanelModel => ({
    id,
    type: "stat",
    title: id,
    grid,
    targets: [],
    transformations: [],
    options: {},
    fieldConfig: {},
  });
  // A gap above B, as a loaded dashboard may have: a real change would close it.
  const panels = [
    panel("a", { x: 0, y: 0, w: 12, h: 4 }),
    panel("b", { x: 12, y: 6, w: 12, h: 4 }),
  ];

  it("changes nothing and does not compact the section", () => {
    for (const grid of [
      { x: 0, y: 0, w: 12, h: 4 },
      { x: -1, y: 0, w: 12, h: 4 },
      { x: 0, y: 1, w: 12, h: 4 },
    ]) {
      expect(arrangeInSection(panels, "a", grid, [])).toBe(panels);
    }
    expect(arrangeInSection(panels, "zz", { x: 0, y: 0, w: 2, h: 2 }, [])).toBe(panels);
  });

  it("compacts the section on a real change", () => {
    const moved = arrangeInSection(panels, "a", { x: 0, y: 0, w: 10, h: 4 }, []);
    expect(moved).not.toBe(panels);
    expect(moved.find((p) => p.id === "b")?.grid.y).toBe(0);
  });
});
