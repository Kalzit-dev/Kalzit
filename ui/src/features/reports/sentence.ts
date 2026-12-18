import type { Language, Translate } from "../../i18n/i18n";
import type { DateLocale } from "../../lib/regionalFormat";
import { fillText } from "../../lib/sentence";
import type { Schedule } from "./api";
import { type FormatChoice, WEEKDAYS, weekdayName } from "./model";

/**
 * A report as one sentence (board Redesign089, frame 4, "So kommt er an"): when it goes, what,
 * as which files, to how many, with which range. The sentence and its parts are texts of the
 * catalog, each language with its own word order; `fill` (lib/sentence.tsx) sets the parts of
 * `REPORT_SENTENCE_STRONG` apart.
 */

export interface ReportSentenceInput {
  schedule: Schedule;
  timeZone: string;
  /** The dashboard's title; empty while none is chosen. */
  dashboard: string;
  /** How many panels are chosen; null for the whole dashboard. */
  panels: number | null;
  format: FormatChoice;
  /** How many recipients get it (members who left not counted). */
  recipients: number;
  /** The range as the editor names it ("Letzte 7 Tage", "wie im Dashboard: Letzte 24 Stunden"). */
  range: string;
}

/** The parts the sentence sets in bold. */
export const REPORT_SENTENCE_STRONG = ["what", "recipients", "range"] as const;

/** When a schedule runs, as the start of the sentence: "Jeden Montag um 07:00". */
export function whenText(
  t: Translate,
  language: Language,
  dateLocale: DateLocale,
  schedule: Schedule,
): string {
  switch (schedule.kind) {
    case "daily":
      return t("reports.sentence.daily", { time: schedule.time });
    case "weekly": {
      const days = WEEKDAYS.filter((day) => schedule.weekdays.includes(day));
      if (days.length === WEEKDAYS.length) {
        return t("reports.sentence.daily", { time: schedule.time });
      }
      const names = new Intl.ListFormat(language, { type: "conjunction" }).format(
        days.map((day) => weekdayName(dateLocale, day, "long")),
      );
      return t("reports.sentence.weekly", { days: names, time: schedule.time });
    }
    case "monthly":
      return t("reports.sentence.monthly", { day: schedule.day, time: schedule.time });
    case "cron":
      return t("reports.sentence.cron", { expression: schedule.expression });
  }
}

/** The values of the sentence's placeholders. */
export function reportSentenceValues(
  t: Translate,
  language: Language,
  dateLocale: DateLocale,
  input: ReportSentenceInput,
): Record<string, string> {
  const what =
    input.dashboard === ""
      ? t("reports.sentence.noDashboard")
      : input.panels === null
        ? t("reports.sentence.whole", { dashboard: input.dashboard })
        : input.panels === 1
          ? t("reports.sentence.panel", { dashboard: input.dashboard })
          : t("reports.sentence.panels", { count: input.panels, dashboard: input.dashboard });
  const recipients =
    input.recipients === 0
      ? t("reports.sentence.nobody")
      : input.recipients === 1
        ? t("reports.sentence.recipient")
        : t("reports.sentence.recipients", { count: input.recipients });
  return {
    when: whenText(t, language, dateLocale, input.schedule),
    zone: input.timeZone,
    what,
    format: t(`reports.sentence.format.${input.format}`),
    recipients,
    range: input.range,
  };
}

/** The sentence as plain text. */
export function reportSentence(
  t: Translate,
  language: Language,
  dateLocale: DateLocale,
  input: ReportSentenceInput,
): string {
  return fillText(t("reports.sentence.text"), reportSentenceValues(t, language, dateLocale, input));
}
