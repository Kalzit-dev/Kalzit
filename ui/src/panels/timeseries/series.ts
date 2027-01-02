import type { Field, Frame } from "../../api/generated/shapes";
import { getTimeZone } from "../../lib/timeSettings";
import { fromWall, normalizeWall, wallOf } from "../../lib/zonedTime";
import {
  displayNameOf,
  EMPTY_FIELD_CONFIG,
  type FieldConfig,
  type FieldOptions,
  fieldOptionsFor,
} from "../fieldConfig/fieldConfig";
import { distinctSeriesNames, frameName, timeField, toNumber, valueFields } from "../frame";

/** One line: times ascending (Unix ms) and values, NaN where the row has no value. */
export interface Series {
  name: string;
  times: Float64Array;
  values: Float64Array;
  /** The field the series comes from and the field options in effect for it. */
  field?: Field;
  options?: FieldOptions;
}

/**
 * A frame's times in rising order, and the row of each (null: every row, in that order already).
 * A query may answer with its newest row first; the search for the time under the pointer, the
 * keyboard readout and a legend's first and last value all go by time, as the line does. A row
 * without a time has no place on the line, so it is left out here as well.
 */
function ascending(time: Field): { times: Float64Array; order: Uint32Array | null } {
  const times = Float64Array.from(time.values, (raw) => toNumber(raw) ?? Number.NaN);
  let before = Number.NEGATIVE_INFINITY;
  let rising = true;
  for (const at of times) {
    // Also where there is no time: NaN is not after anything.
    if (!(at >= before)) {
      rising = false;
      break;
    }
    before = at;
  }
  if (rising) {
    return { times, order: null };
  }
  // Rows of one time keep their order.
  const at = (row: number) => times[row] as number;
  const order = Uint32Array.from(times, (_, row) => row)
    .filter((row) => !Number.isNaN(at(row)))
    .sort((a, b) => at(a) - at(b) || a - b);
  return { times: Float64Array.from(order, (row) => times[row] as number), order };
}

/**
 * Every number or int64 field of every frame with a time field becomes one series, named by its
 * display name, else the template, else its name with labels.
 */
export function buildSeries(
  frames: readonly Frame[],
  legend = "",
  config: FieldConfig = EMPTY_FIELD_CONFIG,
): Series[] {
  const series: Series[] = [];
  const refIds: (string | undefined)[] = [];
  for (const frame of frames) {
    const time = timeField(frame);
    if (time === undefined) {
      continue;
    }
    const { times, order } = ascending(time);
    const count = times.length;
    for (const field of valueFields(frame)) {
      const values = new Float64Array(count);
      for (let i = 0; i < count; i++) {
        values[i] = toNumber(field.values[order === null ? i : (order[i] as number)]) ?? Number.NaN;
      }
      const options = fieldOptionsFor(field, config);
      series.push({ name: displayNameOf(field, options, legend), times, values, field, options });
      refIds.push(frameName(frame));
    }
  }
  const names = distinctSeriesNames(
    series.map((s, index) => ({
      name: s.name,
      field: s.field as Field,
      ...(refIds[index] === undefined ? {} : { refId: refIds[index] }),
      fixed: s.options?.displayName !== undefined || legend.trim() !== "",
    })),
  );
  return series.map((s, index) => ({ ...s, name: names[index] ?? s.name }));
}

export interface Extent {
  min: number;
  max: number;
}

/** The smallest and largest finite value over all series, or null when there is none. */
export function valueExtent(
  series: readonly { values: ArrayLike<number | null> }[],
): Extent | null {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const { values } of series) {
    for (let i = 0; i < values.length; i++) {
      const value = values[i] ?? Number.NaN;
      if (value < min) min = value;
      if (value > max) max = value;
    }
  }
  return Number.isFinite(min) && Number.isFinite(max) ? { min, max } : null;
}

export interface Scale {
  /** Data value to pixel. */
  x: (time: number) => number;
  y: (value: number) => number;
}

/**
 * The SVG path of a series, reduced to at most four points per pixel column (first, smallest,
 * largest, last), so 100,000 points draw as a few thousand without changing the picture. A row
 * without a value breaks the line instead of bridging the gap.
 */
export function seriesPath(series: Series, scale: Scale, width: number): string {
  return linePath(series.times, series.values, scale, width);
}

/**
 * `seriesPath` over any times and values (null or NaN where there is none), joined as the
 * interpolation says: straight, or in steps (before: up then across, after: across then up).
 * The SVG chart draws a smooth line straight; it shows only while uPlot loads.
 */
export function linePath(
  times: ArrayLike<number>,
  values: ArrayLike<number | null>,
  scale: Scale,
  width: number,
  interpolation: "linear" | "smooth" | "stepBefore" | "stepAfter" = "linear",
): string {
  const parts: string[] = [];
  let penDown = false;
  let column = Number.NaN;
  let first = -1;
  let last = -1;
  let low = -1;
  let high = -1;

  const flush = () => {
    if (first === -1) {
      return;
    }
    const indexes = [...new Set([first, low, high, last])].sort((a, b) => a - b);
    for (const index of indexes) {
      const x = scale.x(times[index] as number).toFixed(1);
      const y = scale.y(values[index] as number).toFixed(1);
      if (!penDown) {
        parts.push(`M${x} ${y}`);
      } else if (interpolation === "stepAfter") {
        parts.push(`H${x}V${y}`);
      } else if (interpolation === "stepBefore") {
        parts.push(`V${y}H${x}`);
      } else {
        parts.push(`L${x} ${y}`);
      }
      penDown = true;
    }
    first = -1;
  };

  for (let i = 0; i < times.length; i++) {
    const value = values[i] ?? Number.NaN;
    const time = times[i] as number;
    if (Number.isNaN(value) || Number.isNaN(time)) {
      flush();
      penDown = false;
      continue;
    }
    const px = Math.floor(Math.min(Math.max(scale.x(time), -1), width + 1));
    if (px !== column) {
      flush();
      column = px;
    }
    if (first === -1) {
      first = i;
      low = i;
      high = i;
    }
    if (value < (values[low] as number)) low = i;
    if (value > (values[high] as number)) high = i;
    last = i;
  }
  flush();
  return parts.join("");
}

/** Index of the point nearest to `time` in an ascending time array, for the hover readout. */
export function nearestIndex(times: Float64Array, time: number): number {
  let lo = 0;
  let hi = times.length - 1;
  if (hi < 0) {
    return -1;
  }
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((times[mid] as number) < time) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  if (lo > 0 && time - (times[lo - 1] as number) < (times[lo] as number) - time) {
    return lo - 1;
  }
  return lo;
}

/** Digits a tick is rounded to: all a number keeps for certain, without the rest of a sum. */
const TICK_DIGITS = 15;

/**
 * The round distance between about `count` ticks from min to max (`whole`: for counts, never a
 * part of one). 0 where there is nothing to divide: one value, or values so close together (0.3
 * and 0.1 + 0.2, two nanosecond times) that ticks between them would be the same number.
 */
export function tickStep(min: number, max: number, count: number, whole = false): number {
  const span = max - min;
  if (!(span > 0) || span === Number.POSITIVE_INFINITY) {
    return 0;
  }
  const raw = Math.max(span / Math.max(count, 1), whole ? 1 : 0);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step =
    [1, 2, 2.5, 5, 10]
      .map((f) => f * magnitude)
      .find((s) => s >= raw && (!whole || Number.isInteger(s))) ?? raw;
  const reach = Math.max(Math.abs(min), Math.abs(max));
  return step < reach * 10 ** (1 - TICK_DIGITS) ? 0 : step;
}

/** The multiples of `step` from number `first` up to `max`, counted, so the list always ends. */
export function stepTicks(first: number, max: number, step: number): number[] {
  const last = Math.floor(max / step + 1e-9);
  const ticks: number[] = [];
  for (let n = first; n <= last; n++) {
    ticks.push(roundTick(n * step));
  }
  return ticks;
}

/** A tick without the rounding rest of its sum (0.3, not 0.30000000000000004). */
export function roundTick(value: number): number {
  return Number(value.toPrecision(TICK_DIGITS));
}

/** Round tick values between min and max, about `count` of them; `min` alone for one value. */
export function niceTicks(min: number, max: number, count: number): number[] {
  const step = tickStep(min, max, count);
  if (step === 0) {
    return max - min === Number.POSITIVE_INFINITY ? [] : [min];
  }
  return stepTicks(Math.ceil(min / step), max, step);
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const TIME_STEPS = [
  SECOND,
  5 * SECOND,
  15 * SECOND,
  30 * SECOND,
  MINUTE,
  5 * MINUTE,
  15 * MINUTE,
  30 * MINUTE,
  HOUR,
  3 * HOUR,
  6 * HOUR,
  12 * HOUR,
  DAY,
  // About twice the one before: a step far longer than the last could pass over a whole range,
  // and a narrow chart then had no label at all.
  2 * DAY,
  4 * DAY,
  7 * DAY,
  14 * DAY,
  21 * DAY,
  30 * DAY,
  60 * DAY,
  90 * DAY,
  180 * DAY,
  270 * DAY,
  365 * DAY,
];

/**
 * Time ticks at round steps, on the wall clock of the user's time zone (the preference, else the
 * browser's). Steps of a day or more fall on midnight, so a day tick reads "20.10." and not
 * "20.10. 02:00" in a zone east of UTC.
 */
export function timeTicks(
  from: number,
  to: number,
  count: number,
  zone: string | null = getTimeZone(),
): { ticks: number[]; step: number } {
  const span = to - from;
  const step = TIME_STEPS.find((s) => span / s <= count) ?? (TIME_STEPS.at(-1) as number);
  const ticks: number[] = [];
  if (step >= DAY) {
    const start = wallOf(from, zone);
    const days = Math.round(step / DAY);
    const midnight = { hour: 0, minute: 0, second: 0, millisecond: 0 };
    for (let n = 0, t = fromWall({ ...start, ...midnight }, zone); t <= to && n < 1000; n++) {
      if (t >= from) {
        ticks.push(t);
      }
      t = fromWall({ ...start, ...midnight, day: start.day + (n + 1) * days }, zone);
    }
  } else if (step >= HOUR) {
    // Hour steps are counted on the wall clock hour by hour, so they stay on 00:00, 06:00, 12:00
    // across a daylight saving change instead of drifting to 01:00 after it.
    const hours = Math.round(step / HOUR);
    const start = wallOf(from, zone);
    const base = { ...start, minute: 0, second: 0, millisecond: 0 };
    for (let n = 0, guard = 0; guard < 2000; n++, guard++) {
      const wall = normalizeWall({ ...base, hour: base.hour + n });
      if (wall.hour % hours !== 0) {
        continue;
      }
      const t = fromWall(wall, zone);
      if (t > to) {
        break;
      }
      // A skipped hour lands on the next one; a repeated hour is drawn once.
      if (t >= from && wallOf(t, zone).hour === wall.hour && ticks.at(-1) !== t) {
        ticks.push(t);
      }
    }
  } else {
    // Steps below an hour divide an hour; the zone's offset at the start puts them on its
    // boundaries (zones with half or quarter hour offsets included).
    const wall = wallOf(from, zone);
    const offset =
      Date.UTC(
        wall.year,
        wall.month - 1,
        wall.day,
        wall.hour,
        wall.minute,
        wall.second,
        wall.millisecond,
      ) - from;
    for (let t = Math.ceil((from + offset) / step) * step - offset; t <= to; t += step) {
      ticks.push(t);
    }
  }
  return { ticks, step };
}
