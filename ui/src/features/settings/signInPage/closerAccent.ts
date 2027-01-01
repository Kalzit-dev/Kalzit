import { checkAccent, MIN_TEXT_CONTRAST } from "../../../appearance/contrast";

/** What text needs against its surface; an accent from 3:1 on is allowed, but only just reads. */
const GOOD = MIN_TEXT_CONTRAST;
/** The least gain on the weaker side that makes another tone worth offering for both sides. */
const GAIN = 0.1;

const part = (hex: string, at: number) => Number.parseInt(hex.slice(at, at + 2), 16);

function towards(hex: string, end: 0 | 255, step: number): string {
  return `#${[1, 3, 5]
    .map((at) => {
      const from = part(hex, at);
      return Math.round(from + ((end - from) * step) / 20)
        .toString(16)
        .padStart(2, "0");
    })
    .join("")}`;
}

/**
 * The tone of an accent that shows best where the visitor's light or dark counts: no tone reaches
 * 4.5:1 on both, so the one whose weaker side is strongest. Null where none is clearly better.
 */
export function balancedAccent(hex: string): string | null {
  const weaker = (color: string) => {
    const check = checkAccent(color);
    return check === null ? 0 : Math.min(check.onLight, check.onDark);
  };
  let best: string | null = null;
  let least = weaker(hex) + GAIN;
  for (const end of [0, 255] as const) {
    for (let step = 1; step <= 20; step += 1) {
      const color = towards(hex, end, step);
      if (checkAccent(color)?.passes === true && weaker(color) >= least) {
        best = color;
        least = weaker(color);
      }
    }
  }
  return best;
}

/**
 * The nearest tone of an accent that reads well on one side: darker on light surfaces, lighter on
 * dark ones, in steps of a twentieth. Null where it already does.
 */
export function closerAccent(hex: string, side: "light" | "dark"): string | null {
  const reads = (color: string) => {
    const check = checkAccent(color);
    return check !== null && (side === "light" ? check.onLight : check.onDark) >= GOOD;
  };
  if (reads(hex)) {
    return null;
  }
  const end = side === "light" ? 0 : 255;
  for (let step = 1; step <= 20; step += 1) {
    const color = towards(hex, end, step);
    if (reads(color)) {
      return color;
    }
  }
  return null;
}
