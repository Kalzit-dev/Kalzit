import { type Pixels, png } from "./png";

/** The largest color distance there is, black against white, in the measure below. */
const LARGEST = 35215;

/**
 * The squared distance of two colors as the eye sees them (YIQ), the measure of Playwright's
 * comparison, so a threshold means the same in both.
 */
function distance(a: Pixels, b: Pixels, at: number): number {
  const red = (a.data[at] ?? 0) - (b.data[at] ?? 0);
  const green = (a.data[at + 1] ?? 0) - (b.data[at + 1] ?? 0);
  const blue = (a.data[at + 2] ?? 0) - (b.data[at + 2] ?? 0);
  const y = red * 0.29889531 + green * 0.58662247 + blue * 0.11448223;
  const i = red * 0.59597799 - green * 0.2741761 - blue * 0.32180189;
  const q = red * 0.21147017 - green * 0.52261711 + blue * 0.31114694;
  return 0.5053 * y * y + 0.299 * i * i + 0.1957 * q * q;
}

/**
 * The pixels (their places in the picture) whose color is further off than `threshold` (0 to 1),
 * every one of them. Playwright's own comparison leaves out a pixel it takes for the smoothing
 * of an edge, and a line one pixel wide that comes, goes or changes its color looks like that
 * to it. Two screenshots are opaque, so the alpha is not compared.
 */
export function strongPixels(expected: Pixels, actual: Pixels, threshold: number): number[] {
  if (expected.width !== actual.width || expected.height !== actual.height) {
    throw new Error(
      `${actual.width} x ${actual.height} px, not ${expected.width} x ${expected.height} px`,
    );
  }
  const limit = LARGEST * threshold * threshold;
  const found: number[] = [];
  for (let place = 0; place < expected.width * expected.height; place += 1) {
    if (distance(expected, actual, place * 4) > limit) {
      found.push(place);
    }
  }
  return found;
}

/** The rectangle around the places, to say where in the picture they are. */
export function around(places: readonly number[], width: number): string {
  let [left, right, top, bottom] = [Number.POSITIVE_INFINITY, 0, Number.POSITIVE_INFINITY, 0];
  for (const place of places) {
    const [x, y] = [place % width, Math.floor(place / width)];
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return `x ${left} to ${right}, y ${top} to ${bottom}`;
}

/** The expected picture, pale, with the places in red. */
export function marked(expected: Pixels, places: readonly number[]): Buffer {
  const red = new Set(places);
  const pale = (value: number | undefined) => 255 - Math.round((255 - (value ?? 0)) * 0.2);
  return png(expected.width, expected.height, (x, y) => {
    const place = y * expected.width + x;
    if (red.has(place)) {
      return [255, 0, 0, 255];
    }
    const at = place * 4;
    return [pale(expected.data[at]), pale(expected.data[at + 1]), pale(expected.data[at + 2]), 255];
  });
}
