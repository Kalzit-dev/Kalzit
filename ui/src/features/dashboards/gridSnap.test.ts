import { afterEach, describe, expect, it } from "vitest";
import { dragCells, readSnap, SNAP_KEY, writeSnap } from "./gridSnap";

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
