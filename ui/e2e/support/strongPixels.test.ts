import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { png, type Rgba, readPng } from "./png";
import { around, marked, strongPixels } from "./strongPixels";

const WHITE: Rgba = [255, 255, 255, 255];
const LINE: Rgba = [176, 178, 184, 255];

/** An empty page, and the same page with a line one pixel high in its fifth row. */
const empty = readPng(png(40, 10, () => WHITE));
const lined = readPng(png(40, 10, (_x, y) => (y === 4 ? LINE : WHITE)));

/** A PNG of RGB rows that are filtered already: the filter's number, then the row's bytes. */
function filtered(width: number, rows: readonly (readonly number[])[]): Buffer {
  const file = png(width, rows.length, () => WHITE);
  file[8 + 8 + 9] = 2; // RGB instead of RGBA
  const packed = deflateSync(Buffer.from(rows.flat()));
  const head = Buffer.alloc(8);
  head.writeUInt32BE(packed.length);
  head.write("IDAT", 4, "latin1");
  // Signature and header are 33 bytes; readPng does not look at the checksums.
  return Buffer.concat([file.subarray(0, 33), head, packed, Buffer.alloc(4)]);
}

describe("readPng", () => {
  it("reads the pixels that were written", () => {
    const pixel = (x: number, y: number): Rgba => [x * 9, y * 20, x + y, 255];
    const read = readPng(png(20, 12, pixel));
    expect([read.width, read.height]).toEqual([20, 12]);
    const at = (7 * 20 + 13) * 4;
    expect([...read.data.subarray(at, at + 4)]).toEqual([...pixel(13, 7)]);
  });

  it("undoes the five filters of a row", () => {
    const read = readPng(
      filtered(2, [
        [0, 10, 20, 30, 40, 50, 60],
        [1, 10, 20, 30, 1, 2, 3],
        [2, 1, 1, 1, 250, 250, 250],
        [3, 5, 5, 5, 5, 5, 5],
        [4, 1, 1, 1, 1, 1, 1],
      ]),
    );
    const rows = [0, 1, 2, 3, 4].map((y) => [...read.data.subarray(y * 8, y * 8 + 8)]);
    expect(rows).toEqual([
      [10, 20, 30, 255, 40, 50, 60, 255],
      [10, 20, 30, 255, 11, 22, 33, 255],
      [11, 21, 31, 255, 5, 16, 27, 255],
      [10, 15, 20, 255, 12, 20, 28, 255],
      [11, 16, 21, 255, 13, 21, 29, 255],
    ]);
  });

  it("refuses a kind it cannot read", () => {
    const gray = png(2, 2, () => WHITE);
    gray[8 + 8 + 9] = 0;
    expect(() => readPng(gray)).toThrow("color type 0");
    expect(() => readPng(Buffer.from("no picture at all"))).toThrow("no header");
  });
});

describe("strongPixels", () => {
  it("counts every pixel of a line one pixel high", () => {
    const found = strongPixels(empty, lined, 0.1);
    expect(found).toHaveLength(40);
    expect(around(found, 40)).toBe("x 0 to 39, y 4 to 4");
    expect(strongPixels(lined, lined, 0.1)).toEqual([]);
  });

  it("leaves out what is nearer than the threshold", () => {
    const near = readPng(png(40, 10, () => [250, 250, 250, 255]));
    expect(strongPixels(empty, near, 0.1)).toEqual([]);
    expect(strongPixels(empty, near, 0.01)).toHaveLength(400);
  });

  it("refuses two sizes", () => {
    const small = readPng(png(39, 10, () => WHITE));
    expect(() => strongPixels(empty, small, 0.1)).toThrow("39 x 10 px, not 40 x 10 px");
  });

  it("marks the places in red on the pale picture", () => {
    const picture = readPng(marked(lined, [3]));
    expect([...picture.data.subarray(12, 16)]).toEqual([255, 0, 0, 255]);
    expect(picture.data[4 * 40 * 4]).toBeGreaterThan(220);
  });
});
