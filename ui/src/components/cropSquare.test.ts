import { describe, expect, it } from "vitest";
import { middleSquare, movedSquare, resizedSquare } from "./cropSquare";

const wide = { width: 400, height: 200 };

describe("the square of a picture", () => {
  it("starts as the largest one in the middle", () => {
    expect(middleSquare(wide)).toEqual({ x: 100, y: 0, size: 200 });
    expect(middleSquare({ width: 101, height: 300 })).toEqual({ x: 0, y: 100, size: 101 });
  });

  it("stays inside the picture when it moves", () => {
    const start = { x: 100, y: 50, size: 100 };
    expect(movedSquare(wide, start, 30, -20)).toEqual({ x: 130, y: 30, size: 100 });
    expect(movedSquare(wide, start, 999, 999)).toEqual({ x: 300, y: 100, size: 100 });
    expect(movedSquare(wide, start, -999, -999)).toEqual({ x: 0, y: 0, size: 100 });
  });

  it("grows and shrinks around its middle, between the smallest and the largest side", () => {
    const start = { x: 150, y: 50, size: 100 };
    expect(resizedSquare(wide, start, 80, 64)).toEqual({ x: 160, y: 60, size: 80 });
    expect(resizedSquare(wide, start, 10, 64).size).toBe(64);
    expect(resizedSquare(wide, start, 900, 64)).toEqual({ x: 100, y: 0, size: 200 });
  });

  it("keeps a picture smaller than the smallest side whole", () => {
    const tiny = { width: 40, height: 40 };
    expect(resizedSquare(tiny, middleSquare(tiny), 10, 64)).toEqual({ x: 0, y: 0, size: 40 });
  });
});
