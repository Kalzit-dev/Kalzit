import { checkAccent } from "../../../appearance/contrast";

/** What text needs against its surface; an accent from 3:1 on is allowed, but only just reads. */
const GOOD = 4.5;

const part = (hex: string, at: number) => Number.parseInt(hex.slice(at, at + 2), 16);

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
    const color = `#${[1, 3, 5]
      .map((at) => {
        const from = part(hex, at);
        return Math.round(from + ((end - from) * step) / 20)
          .toString(16)
          .padStart(2, "0");
      })
      .join("")}`;
    if (reads(color)) {
      return color;
    }
  }
  return null;
}
