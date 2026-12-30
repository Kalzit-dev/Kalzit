import { textWidth } from "../measure";

/**
 * Room right of the plot area, in px. The last time label is centered on the plot's right edge;
 * with less room half of it ("04:00 P") was cut off. Half the width of the widest label,
 * "12:00 PM", at the axis font. Both charts use it, so the fallback looks like uPlot.
 */
export const TIME_LABEL_OVERHANG = 32;

/**
 * At least this many px from one time label to the next. A label such as "10:30 AM" is about
 * 55 px wide; uPlot's default of 50 px let neighbors touch.
 */
export const PX_PER_TIME_TICK = 110;

/**
 * Room between the plot's lower edge and the time labels, in px: more than half a value label,
 * so the lowest value label, centred on the plot's lower edge, never runs into them.
 */
export const TIME_AXIS_GAP = 8;

/** Room for the second line of the time labels (the day) in the SVG charts, in px. */
export const TIME_LABEL_LINE = 18;

/**
 * Height of the time axis: the gap and the lines of its labels at the axis font (two where they
 * name the day), in px. uPlot's default of 50 px left an empty band between the labels and a
 * legend below the chart. Where the font size cannot be read, the size of a 12 px font.
 */
export function timeAxisSize(fontPx: number, lines = 1): number {
  const size = Number.isFinite(fontPx) && fontPx > 0 ? fontPx : 12;
  return TIME_AXIS_GAP + lines * Math.ceil(size * 1.5);
}

/** Roughly one value label per this many px, so labels never collide. */
export const PX_PER_VALUE_TICK = 40;

/** Width of the value axis while its labels are not known yet, and where text cannot be measured. */
export const VALUE_AXIS_SIZE = 56;

/** Tick length, the gap before the label and a little air, as uPlot draws a value axis. */
const VALUE_AXIS_CHROME = 18;

/**
 * Width of the value axis that fits its longest label at the axis font: a fixed width cut long
 * labels such as "225 EUR" at the panel's left edge, and left short ones in too much room.
 */
export function valueAxisSize(
  labels: readonly (string | null)[] | undefined,
  font: string,
): number {
  let widest = 0;
  for (const label of labels ?? []) {
    const width = label === null ? 0 : textWidth(label, font);
    if (width === undefined) {
      return VALUE_AXIS_SIZE;
    }
    widest = Math.max(widest, width);
  }
  return widest === 0 ? VALUE_AXIS_SIZE : Math.ceil(widest) + VALUE_AXIS_CHROME;
}
