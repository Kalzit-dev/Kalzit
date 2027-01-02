import { afterEach, describe, expect, it } from "vitest";
import {
  dragCells,
  freeResizeSize,
  readSnap,
  SNAP_KEY,
  swallowAltRelease,
  writeSnap,
} from "./gridSnap";

afterEach(() => window.localStorage.clear());

const cell = { width: 40, height: 32 };

describe("the snapping setting", () => {
  it("is on until someone turns it off, and is remembered in this browser", () => {
    expect(readSnap()).toBe(true);
    writeSnap(false);
    expect(window.localStorage.getItem(SNAP_KEY)).toBe("off");
    expect(readSnap()).toBe(false);
    writeSnap(true);
    expect(readSnap()).toBe(true);
  });
});

describe("whole cells of a pointer move", () => {
  it("snaps to the nearest cell: half a cell is enough", () => {
    expect(dragCells(21, -21, cell, true, false)).toEqual({ dx: 1, dy: -1 });
    expect(dragCells(19, 15, cell, true, false)).toEqual({ dx: 0, dy: 0 });
  });

  it("follows only after a whole cell without snapping", () => {
    expect(dragCells(39, -39, cell, false, false)).toEqual({ dx: 0, dy: -1 });
    expect(dragCells(41, 70, cell, false, false)).toEqual({ dx: 1, dy: 2 });
  });

  it("turns the setting around while Alt is held", () => {
    expect(dragCells(21, 0, cell, false, true)).toEqual({ dx: 1, dy: 0 });
    expect(dragCells(21, 0, cell, true, true)).toEqual({ dx: 0, dy: 0 });
  });
});

describe("a freely resized card", () => {
  it("follows the pointer but never shows less than the panel's minimum size", () => {
    // Four cells wide and high at 160 x 128 px; the minimum is two cells.
    const start = { width: 160, height: 128, cells: { w: 4, h: 4 } };
    expect(freeResizeSize(start, 20, 10, cell)).toEqual({ width: 180, height: 138 });
    // Pulled far in, it stops at two cells (80 x 64 px), not at one.
    expect(freeResizeSize(start, -150, -120, cell)).toEqual({ width: 80, height: 64 });
  });

  it("stops at the item's own minimum when it has one", () => {
    const start = { width: 320, height: 256, cells: { w: 8, h: 8 } };
    expect(freeResizeSize(start, -300, -240, cell, { w: 6, h: 3 })).toEqual({
      width: 240,
      height: 96,
    });
  });
});

describe("the release of Alt after an inverted drag", () => {
  it("is swallowed once, and later Alt presses work as usual", () => {
    swallowAltRelease();
    const first = new KeyboardEvent("keyup", { key: "Alt", cancelable: true });
    window.dispatchEvent(first);
    expect(first.defaultPrevented).toBe(true);
    const second = new KeyboardEvent("keyup", { key: "Alt", cancelable: true });
    window.dispatchEvent(second);
    expect(second.defaultPrevented).toBe(false);
  });
});
