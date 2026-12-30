import { dayText } from "../../../components/Calendar";
import { wallOf } from "../../../lib/zonedTime";
import { startOfDay, startOfNextDay } from "./format";

/** "" for every entry; "own" for the days typed or picked. */
export type AuditPeriod = "" | "today" | "7" | "30" | "own";

/**
 * From when to when the entries are (Unix ms, `to` exclusive). Whole days in the user's time
 * zone: "7" is today and the six days before, so the list does not change with every minute.
 */
export function periodRange(
  period: AuditPeriod,
  own: { from: string; to: string },
  zone: string | null,
  now: number,
): { from: number | undefined; to: number | undefined } {
  if (period === "own") {
    return { from: startOfDay(own.from.trim(), zone), to: startOfNextDay(own.to.trim(), zone) };
  }
  if (period === "") {
    return { from: undefined, to: undefined };
  }
  const today = wallOf(now, zone);
  const before = period === "today" ? 0 : Number(period) - 1;
  // Days counted on the calendar, not in hours: a daylight saving change does not shift them.
  const first = new Date(Date.UTC(today.year, today.month - 1, today.day - before));
  return {
    from: startOfDay(
      dayText({
        year: first.getUTCFullYear(),
        month: first.getUTCMonth() + 1,
        day: first.getUTCDate(),
      }),
      zone,
    ),
    to: undefined,
  };
}
