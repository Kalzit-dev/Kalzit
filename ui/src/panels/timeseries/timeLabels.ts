import { type DateLocale, dateTimeFormat } from "../../lib/regionalFormat";
import { zoneOption } from "../../lib/timeSettings";
import { wallOf } from "../../lib/zonedTime";

const DAY = 24 * 60 * 60 * 1000;

/** What stands at one tick of a time axis. */
export interface TimeLabel {
  /** The time, or the date where the ticks are a day or more apart. */
  text: string;
  /** The day, in a second line: at the first tick and where a new day starts. */
  date?: string;
}

/**
 * The labels of a time axis, the same for every chart: dates for steps of a day or more, else
 * hours and minutes. A range that touches more than one day also names the day, under the first
 * label and under the first label of each further day; within one day there are only times. The
 * second line keeps a label as narrow as its time, so neighbours and the chart's edges have room.
 * Days are those of the person's time zone, dates and times in their regional format.
 */
export function timeLabeler(
  locale: DateLocale,
  zone: string | null,
): (ticks: readonly number[], step: number, from: number, to: number) => TimeLabel[] {
  const dates = dateTimeFormat(locale, { day: "2-digit", month: "2-digit", ...zoneOption(zone) });
  const times = dateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", ...zoneOption(zone) });
  const dayOf = (ms: number) => {
    const { year, month, day } = wallOf(ms, zone);
    return `${year}-${month}-${day}`;
  };
  return (ticks, step, from, to) => {
    if (step >= DAY) {
      return ticks.map((tick) => ({ text: dates.format(tick) }));
    }
    if (dayOf(from) === dayOf(to)) {
      return ticks.map((tick) => ({ text: times.format(tick) }));
    }
    let shown = "";
    return ticks.map((tick) => {
      const text = times.format(tick);
      const day = dayOf(tick);
      if (day === shown) {
        return { text };
      }
      shown = day;
      return { text, date: dates.format(tick) };
    });
  };
}

/** Whether an axis needs the second line. */
export function hasDates(labels: readonly TimeLabel[]): boolean {
  return labels.some((label) => label.date !== undefined);
}
