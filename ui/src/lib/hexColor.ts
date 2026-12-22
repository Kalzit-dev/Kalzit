/** A free colour as stored: `#` and six hex digits, lower case. */
export type HexColor = `#${string}`;

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

export function isHexColor(value: unknown): value is HexColor {
  return typeof value === "string" && HEX_COLOR.test(value);
}

const SHORT_HEX_COLOR = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i;

/**
 * A typed colour as it is stored: `#rrggbb` or the short `#rgb` (each digit doubled), in lower
 * case; null for anything else. The browser's picker has no transparency, so neither has this.
 */
export function parseHexColor(text: string): HexColor | null {
  const trimmed = text.trim();
  if (isHexColor(trimmed)) return trimmed.toLowerCase() as HexColor;
  const short = SHORT_HEX_COLOR.exec(trimmed);
  if (short === null) return null;
  const [, r, g, b] = short as unknown as [string, string, string, string];
  return `#${r}${r}${g}${g}${b}${b}`.toLowerCase() as HexColor;
}
