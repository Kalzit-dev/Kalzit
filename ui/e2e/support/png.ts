import { crc32, deflateSync, inflateSync } from "node:zlib";

/** One pixel: red, green, blue, alpha (0-255). */
export type Rgba = readonly [number, number, number, number];

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc32(body) >>> 0);
  return Buffer.concat([length, body, sum]);
}

/**
 * A PNG (8-bit RGBA) drawn by `pixel`, for tests that need images of a given size, shape and
 * tone without image files in the repository.
 */
export function png(width: number, height: number, pixel: (x: number, y: number) => Rgba): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  const raw = Buffer.alloc((width * 4 + 1) * height);
  let offset = 0;
  for (let y = 0; y < height; y += 1) {
    raw[offset] = 0; // no filter
    offset += 1;
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = pixel(x, y);
      raw[offset] = r;
      raw[offset + 1] = g;
      raw[offset + 2] = b;
      raw[offset + 3] = a;
      offset += 4;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/**
 * A logo-like mark: a disc in `color` on a transparent ground, or on `ground` when one is given.
 */
export function markPng(width: number, height: number, color: Rgba, ground?: Rgba): Buffer {
  const radius = Math.min(width, height) * 0.4;
  return png(width, height, (x, y) => {
    const dx = x + 0.5 - width / 2;
    const dy = y + 0.5 - height / 2;
    if (dx * dx + dy * dy <= radius * radius) {
      return color;
    }
    return ground ?? [0, 0, 0, 0];
  });
}

/** A picture as its pixels, four bytes each (red, green, blue, alpha), row by row. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8Array;
}

/** The PNG filter "Paeth": of left, up and up-left, the one nearest to left + up - up-left. */
function paeth(left: number, up: number, corner: number): number {
  const guess = left + up - corner;
  const [a, b, c] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)];
  if (a <= b && a <= c) return left;
  return b <= c ? up : corner;
}

/**
 * The pixels of a screenshot: 8-bit RGB or RGBA without interlacing, as Chromium and `png` above
 * write them. Any other kind is refused rather than read wrongly.
 */
export function readPng(file: Buffer): Pixels {
  let header: Buffer | undefined;
  const parts: Buffer[] = [];
  // Behind the eight bytes of the signature: length, type, data and checksum of each chunk.
  for (let at = 8; at + 12 <= file.length; ) {
    const length = file.readUInt32BE(at);
    const type = file.toString("latin1", at + 4, at + 8);
    const data = file.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") header = data;
    if (type === "IDAT") parts.push(data);
    at += 12 + length;
  }
  if (header === undefined) {
    throw new Error("not a PNG: it has no header");
  }
  const [width, height] = [header.readUInt32BE(0), header.readUInt32BE(4)];
  const [depth, color, interlace] = [header[8], header[9], header[12]];
  if (depth !== 8 || (color !== 2 && color !== 6) || interlace !== 0) {
    throw new Error(`a PNG of depth ${depth}, color type ${color}, interlace ${interlace}`);
  }
  const step = color === 6 ? 4 : 3;
  const stride = width * step;
  const raw = inflateSync(Buffer.concat(parts));
  const data = new Uint8Array(width * height * 4).fill(255);
  let above = new Uint8Array(stride);
  let row = new Uint8Array(stride);
  for (let y = 0; y < height; y += 1) {
    const start = y * (stride + 1);
    const filter = raw[start] ?? 0;
    for (let x = 0; x < stride; x += 1) {
      const left = x >= step ? (row[x - step] ?? 0) : 0;
      const up = above[x] ?? 0;
      const corner = x >= step ? (above[x - step] ?? 0) : 0;
      let add = 0;
      if (filter === 1) add = left;
      else if (filter === 2) add = up;
      else if (filter === 3) add = (left + up) >> 1;
      else if (filter === 4) add = paeth(left, up, corner);
      row[x] = (raw[start + 1 + x] ?? 0) + add;
    }
    for (let x = 0; x < width; x += 1) {
      for (let part = 0; part < step; part += 1) {
        data[(y * width + x) * 4 + part] = row[x * step + part] ?? 0;
      }
    }
    [above, row] = [row, above];
  }
  return { width, height, data };
}
