import { describe, expect, it } from "vitest";
import type { StartBlock, StartBlockType } from "../../../api/generated/shapes";
import { startBlock } from "../test/fakeStart";
import {
  type Change,
  changed,
  type Draft,
  documentOf,
  freePlace,
  minSizeOf,
  noRoom,
  type Rules,
  savableOver,
} from "./draft";
import { edited, editing, hasChanges, MAX_STEPS } from "./history";

const type = (
  name: StartBlockType["type"],
  more: Partial<StartBlockType> = {},
): StartBlockType => ({
  type: name,
  minW: 6,
  minH: 3,
  w: 8,
  h: 7,
  multiple: false,
  queries: false,
  parts: [],
  ...more,
});

const RULES: Rules = {
  types: [
    type("favorites"),
    type("recents"),
    type("note", { minW: 4, h: 3, multiple: true }),
    type("panel", { minW: 4, h: 5, multiple: true, queries: true }),
  ],
  limits: { views: 8, blocks: 5, queryBlocks: 2, bytes: 65_536 },
};

const draft = (blocks: StartBlock[], narrowOrder: string[] = []): Draft => ({
  blocks,
  narrowOrder,
});
const at = (view: Draft, id: string) => {
  const grid = view.blocks.find((block) => block.id === id)?.grid;
  return grid === undefined ? undefined : [grid.x, grid.y, grid.w, grid.h];
};
const apply = (view: Draft, change: Change) => changed(view, RULES, change);

const SIDE_BY_SIDE = draft([
  startBlock("favorites", [0, 0, 8, 7]),
  startBlock("recents", [8, 0, 8, 7]),
]);

describe("a view while it is customised", () => {
  it("moves and resizes as a dashboard does, never below the smallest size of the block", () => {
    const moved = apply(SIDE_BY_SIDE, {
      kind: "arrange",
      id: "recents",
      grid: { x: 0, y: 0, w: 8, h: 7 },
    });
    expect(at(moved, "recents")).toEqual([0, 0, 8, 7]);
    expect(at(moved, "favorites")).toEqual([0, 7, 8, 7]);
    const small = apply(SIDE_BY_SIDE, {
      kind: "arrange",
      id: "recents",
      grid: { x: 8, y: 0, w: 2, h: 1 },
    });
    expect(at(small, "recents")).toEqual([8, 0, 6, 3]);
    expect(at(apply(small, { kind: "defaultSize", id: "recents" }), "recents")).toEqual([
      8, 0, 8, 7,
    ]);
    expect(moved.blocks.every((block) => !("minSize" in block))).toBe(true);
  });

  it("is the same view when a change leads nowhere", () => {
    const stay = { kind: "arrange", id: "favorites", grid: { x: 0, y: 0, w: 8, h: 7 } } as const;
    expect(apply(SIDE_BY_SIDE, stay)).toBe(SIDE_BY_SIDE);
    expect(apply(SIDE_BY_SIDE, { kind: "toStart", id: "favorites" })).toBe(SIDE_BY_SIDE);
    expect(apply(SIDE_BY_SIDE, { kind: "remove", id: "gone" })).toBe(SIDE_BY_SIDE);
    expect(apply(SIDE_BY_SIDE, { kind: "step", id: "favorites", by: -1 })).toBe(SIDE_BY_SIDE);
  });

  it("does not let a block shrink whose smallest size is unknown", () => {
    const view = draft([startBlock("later", [0, 0, 8, 7])]);
    expect(minSizeOf(RULES, view.blocks[0] as StartBlock)).toEqual({ w: 8, h: 7 });
    const change = { kind: "arrange", id: "later", grid: { x: 0, y: 0, w: 4, h: 9 } } as const;
    expect(at(apply(view, change), "later")).toEqual([0, 0, 8, 9]);
  });

  it("puts a new block in the first free place and moves no other", () => {
    expect(freePlace(SIDE_BY_SIDE.blocks, { w: 8, h: 3 })).toEqual({ x: 16, y: 0, w: 8, h: 3 });
    expect(freePlace(SIDE_BY_SIDE.blocks, { w: 9, h: 3 })).toEqual({ x: 0, y: 7, w: 9, h: 3 });
    const view = apply(SIDE_BY_SIDE, { kind: "add", id: "n", type: "note" });
    expect(at(view, "n")).toEqual([16, 0, 8, 3]);
    expect(view.narrowOrder).toEqual([]);
    expect(view.blocks.slice(0, 2)).toEqual(SIDE_BY_SIDE.blocks);
    const last = apply(SIDE_BY_SIDE, { kind: "add", id: "n", type: "note", last: true });
    expect(last.narrowOrder).toEqual(["favorites", "recents", "n"]);
  });

  it("says why a block cannot be added", () => {
    expect(noRoom(SIDE_BY_SIDE, RULES, "note")).toBeUndefined();
    expect(noRoom(SIDE_BY_SIDE, RULES, "recents")).toBe("once");
    expect(noRoom(SIDE_BY_SIDE, RULES, "reports")).toBe("notYours");
    const panels = ["a", "b"].map((id) => ({ ...startBlock("panel", [0, 0, 8, 5]), id }));
    expect(noRoom(draft(panels), RULES, "panel")).toBe("queriesFull");
    const notes = ["a", "b", "c", "d", "e"].map((id) => ({
      ...startBlock("note", [0, 0, 8, 3]),
      id,
    }));
    expect(noRoom(draft(notes), RULES, "note")).toBe("full");
    expect(apply(SIDE_BY_SIDE, { kind: "add", id: "x", type: "recents" })).toBe(SIDE_BY_SIDE);
  });

  it("copies a block with its settings, and only one that is available", () => {
    const note = startBlock("note", [0, 0, 8, 3], { settings: { text: "Call the plant" } });
    const view = apply(draft([note]), { kind: "duplicate", id: "note", copy: "two" });
    expect(view.blocks[1]).toEqual({ ...note, id: "two", grid: { x: 8, y: 0, w: 8, h: 3 } });
    const gone = draft([startBlock("note", [0, 0, 8, 3], { available: false })]);
    expect(apply(gone, { kind: "duplicate", id: "note", copy: "two" })).toBe(gone);
    expect(apply(SIDE_BY_SIDE, { kind: "duplicate", id: "recents", copy: "two" })).toBe(
      SIDE_BY_SIDE,
    );
  });

  it("closes the gap of a removed block, also in the order of a phone", () => {
    const view = draft(
      [startBlock("favorites", [0, 0, 24, 7]), startBlock("recents", [0, 7, 8, 7])],
      ["recents", "favorites"],
    );
    const left = apply(view, { kind: "remove", id: "favorites" });
    expect(at(left, "recents")).toEqual([0, 0, 8, 7]);
    expect(left.narrowOrder).toEqual(["recents"]);
  });

  it("changes the order of a phone without moving anything in the grid", () => {
    const view = apply(SIDE_BY_SIDE, { kind: "step", id: "recents", by: -1 });
    expect(view.narrowOrder).toEqual(["recents", "favorites"]);
    expect(view.blocks).toBe(SIDE_BY_SIDE.blocks);
  });
});

describe("saving a view", () => {
  it("sends back what this version does not draw, in its stored place", () => {
    // With a gap above, which the page closes only on screen.
    const later = startBlock("weather", [0, 4, 8, 4], { settings: { city: "Ulm" } });
    const gone = startBlock("panel", [8, 4, 8, 5], { available: false });
    delete gone.settings;
    const view = apply(draft([later, gone, startBlock("note", [16, 0, 8, 3])], ["weather"]), {
      kind: "settings",
      id: "note",
      settings: { text: "Hello" },
    });
    expect(documentOf(view)).toEqual({
      schema: 1,
      blocks: [
        {
          id: "weather",
          type: "weather",
          grid: { x: 0, y: 4, w: 8, h: 4 },
          settings: { city: "Ulm" },
        },
        { id: "panel", type: "panel", grid: { x: 8, y: 4, w: 8, h: 5 } },
        {
          id: "note",
          type: "note",
          grid: { x: 16, y: 0, w: 8, h: 3 },
          settings: { text: "Hello" },
        },
      ],
      narrowOrder: ["weather"],
    });
  });

  it("leaves out over another state what the server could only refuse", () => {
    const later = startBlock("weather", [0, 0, 24, 4]);
    const gone = startBlock("panel", [0, 4, 8, 5], { available: false });
    const note = startBlock("note", [0, 9, 8, 3]);
    const mine = draft([later, gone, note], ["weather", "note"]);
    expect(savableOver(mine, draft([later, gone]), RULES)).toBe(mine);
    const left = savableOver(mine, draft([gone]), RULES);
    expect(left.blocks.map((block) => block.id)).toEqual(["panel", "note"]);
    expect(at(left, "panel")).toEqual([0, 0, 8, 5]);
    expect(left.narrowOrder).toEqual(["note"]);
  });
});

describe("undo while customising", () => {
  const step = (change: Change) => ({ kind: "change", change, rules: RULES }) as const;
  const text = (value: string, typing = true) =>
    step({ kind: "settings", id: "note", settings: { text: value }, typing });
  const note = () => editing(draft([startBlock("note", [0, 0, 8, 3])]));

  it("takes back a removed block with its settings, and brings the change again", () => {
    const start = editing(SIDE_BY_SIDE);
    const removed = edited(start, step({ kind: "remove", id: "favorites" }));
    expect(hasChanges(removed)).toBe(true);
    const back = edited(removed, { kind: "undo" });
    expect(back.now).toBe(SIDE_BY_SIDE);
    expect(hasChanges(back)).toBe(false);
    expect(edited(back, { kind: "redo" }).now).toBe(removed.now);
    expect(edited(start, { kind: "undo" })).toBe(start);
    expect(edited(start, { kind: "redo" })).toBe(start);
  });

  it("forgets what was taken back once something else changes", () => {
    const removed = edited(editing(SIDE_BY_SIDE), step({ kind: "remove", id: "favorites" }));
    const other = edited(
      edited(removed, { kind: "undo" }),
      step({ kind: "remove", id: "recents" }),
    );
    expect(other.future).toEqual([]);
  });

  it("keeps fifty steps", () => {
    let state = note();
    for (let i = 0; i < MAX_STEPS + 10; i++) {
      state = edited(state, text(String(i), false));
    }
    expect(state.past).toHaveLength(MAX_STEPS);
    for (let i = 0; i < MAX_STEPS; i++) {
      state = edited(state, { kind: "undo" });
    }
    expect(state.now.blocks[0]?.settings).toEqual({ text: "9" });
  });

  it("takes back a typed text in one step", () => {
    let state = note();
    for (const value of ["C", "Ca", "Call"]) {
      state = edited(state, text(value));
    }
    expect(state.past).toHaveLength(1);
    state = edited(state, { kind: "undo" });
    expect(state.now.blocks[0]?.settings).toEqual({});
    // Typing after an undo is a step of its own.
    expect(edited(state, text("A")).past).toHaveLength(1);
  });
});
