import type { Translate } from "../../i18n/i18n";
import { type DateLocale, dateTimeFormat } from "../../lib/regionalFormat";
import { zoneOption } from "../../lib/timeSettings";
import { shortRangeLabel } from "../dashboards/rangeLabel";
import { toStoredAbsolute } from "../dashboards/timeRange";
import type { TimeSpan } from "./api";

/** A time span on a chip: the two times while both are today, otherwise with their dates. */
export function spanLabel(
  { t, language, dateLocale, timeZone }: SpanWords,
  { from, to }: TimeSpan,
  now: number,
): string {
  const inZone = zoneOption(timeZone);
  const day = dateTimeFormat(dateLocale, { dateStyle: "short", ...inZone });
  if (day.format(from) === day.format(now) && day.format(to) === day.format(now)) {
    const time = dateTimeFormat(dateLocale, { hour: "2-digit", minute: "2-digit", ...inZone });
    return `${time.format(from)} – ${time.format(to)}`;
  }
  const range = { from: toStoredAbsolute(from), to: toStoredAbsolute(to) };
  return shortRangeLabel(t, language, range, dateLocale, timeZone) ?? "";
}

/** What `useI18n` gives, as far as a time needs it. */
export interface SpanWords {
  t: Translate;
  language: string;
  dateLocale: DateLocale;
  timeZone: string | null;
}
