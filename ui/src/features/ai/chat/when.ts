import { useI18n } from "../../../i18n/i18n";
import { dateTimeFormat } from "../../../lib/regionalFormat";
import { zoneOption } from "../../../lib/timeSettings";

const DAY_MS = 24 * 3600 * 1000;

/** The days of a chat's last use: today, yesterday, or before. */
export type Day = "today" | "yesterday" | "older";

export interface When {
  /** "16:04" today, "Yesterday, 18:10", or the date. */
  short: (ms: number) => string;
  /** "Today, 09:42", "Yesterday, 18:10", or the date. */
  long: (ms: number) => string;
  time: (ms: number) => string;
  day: (ms: number) => Day;
}

/** Moments of a chat in the person's language, format and time zone. */
export function useWhen(): When {
  const { t, dateLocale, timeZone } = useI18n();
  const zone = zoneOption(timeZone);
  const time = dateTimeFormat(dateLocale, { timeStyle: "short", ...zone });
  const date = dateTimeFormat(dateLocale, { dateStyle: "medium", ...zone });
  const key = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    ...zone,
  });
  const day = (ms: number): Day => {
    const now = Date.now();
    const at = key.format(ms);
    return at === key.format(now)
      ? "today"
      : at === key.format(now - DAY_MS)
        ? "yesterday"
        : "older";
  };
  const long = (ms: number) => {
    const at = day(ms);
    return at === "today"
      ? t("ai.chat.dateToday", { time: time.format(ms) })
      : at === "yesterday"
        ? t("ai.chat.dateYesterday", { time: time.format(ms) })
        : date.format(ms);
  };
  return {
    day,
    long,
    time: (ms) => time.format(ms),
    short: (ms) => (day(ms) === "today" ? time.format(ms) : long(ms)),
  };
}
