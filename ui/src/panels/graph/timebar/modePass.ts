import { activeSource, sourceKey, type TimeBarSettings, type TimeMode } from "./model";

/** A range of the bar: open where an end is absent. */
export interface BarRange {
  from?: number;
  to?: number;
}

/** What a change of the bar's mode reads and sets. */
export interface ModeState {
  mode: TimeMode;
  /** The source of time the range is on (`sourceKey`); none without one. */
  source?: string | undefined;
  /** The two dates of the difference. */
  a?: number | undefined;
  b?: number | undefined;
  range: BarRange;
}

/**
 * Changes of the mode one after the other with nothing else between them: the arrow keys pass
 * "Date" on the way from "Range" to "Difference". `from` is the state before the first one, which
 * every mode of the pass is worked out from; `made` is what the last one made.
 */
export interface ModePass {
  from: ModeState;
  made: ModeState;
}

const same = (a: ModeState, b: ModeState) =>
  a.mode === b.mode &&
  a.source === b.source &&
  a.a === b.a &&
  a.b === b.b &&
  a.range.from === b.range.from &&
  a.range.to === b.range.to;

/** The bar's state as a mode change sees it. */
export function modeStateOf(bar: TimeBarSettings, range: BarRange): ModeState {
  const source = activeSource(bar);
  return {
    mode: bar.mode,
    source: source === undefined ? undefined : sourceKey(source),
    a: bar.a,
    b: bar.b,
    range,
  };
}

/**
 * The pass after `now` changes to `mode`. A range, a date or another source set since the last
 * change starts a new pass; else the range from before it counts, not the one day that "Date" made
 * of it. `data` is the result's earliest to latest time, `dateRange` the range that stands for a
 * date.
 */
export function passTo(
  last: ModePass | null,
  now: ModeState,
  mode: TimeMode,
  data: { from: number; to: number } | null,
  dateRange: (at: number) => BarRange,
): { pass: ModePass; goesOn: boolean } {
  const goesOn = last !== null && same(last.made, now);
  const from = goesOn ? last.from : now;
  let made: ModeState = { ...from, mode };
  if (mode === "difference" && from.mode !== "difference") {
    // The difference compares two dates; the range steps aside (one filter less).
    made = {
      ...from,
      mode,
      a: from.a ?? from.range.from ?? data?.from ?? Date.now(),
      b: from.b ?? from.range.to ?? data?.to ?? Date.now(),
      range: {},
    };
  } else if (mode === "date" && from.mode !== "date") {
    const at = from.range.to ?? data?.to;
    if (at !== undefined) made = { ...made, range: dateRange(at) };
  }
  return { pass: { from, made }, goesOn };
}
