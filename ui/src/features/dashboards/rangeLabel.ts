// How a time range reads in the picker's button and wherever a range is named (settings, Explore):
// apart from the picker, so naming a range does not load the picker's popover.
import type { Translate } from "../../i18n/i18n";
import { type DateLocale, dateTimeFormat } from "../../lib/regionalFormat";
import { getTimeSettings, zoneOption } from "../../lib/timeSettings";
import { isRelative, type Preset, presetOf, resolveTime, type TextRange } from "./timeRange";

export function presetLabel(t: Translate, preset: Preset): string {
  return t(preset.label);
}

/** One end as the user reads it: relative text as typed, absolute times in local format. */
function endLabel(text: string, dateLocale: DateLocale, zone: string | null): string {
  if (isRelative(text)) {
    return text;
  }
  const time = resolveTime(text, Date.now(), false, { ...getTimeSettings(), timeZone: zone });
  return time === null
    ? text
    : dateTimeFormat(dateLocale, {
        dateStyle: "short",
        timeStyle: "short",
        ...zoneOption(zone),
      }).format(time);
}

export function rangeLabel(
  t: Translate,
  dateLocale: DateLocale,
  range: TextRange,
  zone: string | null,
): string {
  const preset = presetOf(range);
  if (preset !== undefined) {
    return presetLabel(t, preset);
  }
  return `${endLabel(range.from, dateLocale, zone)} – ${endLabel(range.to, dateLocale, zone)}`;
}

const UNITS: Readonly<Record<string, string>> = {
  s: "second",
  m: "minute",
  h: "hour",
  d: "day",
  w: "week",
  M: "month",
  y: "year",
};

/** Absolute ends, shorter: no year while both are in this one, otherwise no times. */
function shortEnds(range: TextRange, dateLocale: DateLocale, zone: string | null) {
  const ends = [range.from, range.to].map((text) =>
    isRelative(text)
      ? null
      : resolveTime(text, Date.now(), false, { ...getTimeSettings(), timeZone: zone }),
  );
  if (ends.every((end) => end === null)) {
    return undefined;
  }
  const inZone = zoneOption(zone);
  const year = dateTimeFormat(dateLocale, { year: "numeric", ...inZone });
  const thisYear = ends.every(
    (end) => end === null || year.format(end) === year.format(Date.now()),
  );
  const format = dateTimeFormat(
    dateLocale,
    thisYear
      ? { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", ...inZone }
      : { dateStyle: "short", ...inZone },
  );
  // Each end holds together, so a second line starts with the second end.
  return ends
    .map((end, i) => (end === null ? (i === 0 ? range.from : range.to) : format.format(end)))
    .map((text) => text.replaceAll(/\s/g, "\u00a0"))
    .join("\u00a0– ");
}

/**
 * A shorter name for a button too narrow for the whole one, kept in the words of the whole one
 * where it can be: the last so much time by its length alone ("6 Stunden" for "Letzte 6 Stunden"),
 * the fiscal ranges without their first word, dates without what goes without saying. Undefined
 * where there is none.
 */
export function shortRangeLabel(
  t: Translate,
  language: string,
  range: TextRange,
  dateLocale: DateLocale,
  zone: string | null,
): string | undefined {
  const preset = presetOf(range)?.label;
  if (preset === "toolbar.range.thisFiscalQuarterSoFar") {
    return t("toolbar.range.short.fiscalQuarterSoFar");
  }
  if (preset === "toolbar.range.thisFiscalYearSoFar") {
    return t("toolbar.range.short.fiscalYearSoFar");
  }
  const last = /^now-(\d+)([smhdwMy])$/.exec(range.from.trim());
  const unit = UNITS[last?.[2] ?? ""];
  return unit === undefined || range.to.trim() !== "now"
    ? shortEnds(range, dateLocale, zone)
    : new Intl.NumberFormat(language, { style: "unit", unit, unitDisplay: "long" }).format(
        Number(last?.[1]),
      );
}

/** The zone's offset from UTC now, as the browser writes it: "GMT+2". */
export function zoneOffset(dateLocale: DateLocale, zone: string | null): string {
  return (
    dateTimeFormat(dateLocale, { timeZoneName: "shortOffset", ...zoneOption(zone) })
      .formatToParts(Date.now())
      .find((part) => part.type === "timeZoneName")?.value ?? ""
  );
}
