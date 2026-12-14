import { describe, expect, it } from "vitest";
import { translate } from "../../i18n/i18n";
import { reportSentence, reportSentenceValues, whenText } from "./sentence";

const en = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
  translate("en", key, params ?? {});
const de = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
  translate("de", key, params ?? {});

const WEEKLY = {
  schedule: { kind: "weekly", time: "07:00", weekdays: ["mon"] },
  timeZone: "Europe/Berlin",
  dashboard: "Umsatz nach Region",
  panels: null,
  format: "pdf",
  recipients: 5,
  range: "Letzte 7 Tage",
} as const;

describe("a report as a sentence", () => {
  it("says when, what, as which files, to how many and with which range, in German", () => {
    expect(reportSentence(de, "de", "de", { ...WEEKLY, schedule: { ...WEEKLY.schedule } })).toBe(
      "Jeden Montag um 07:00 (Europe/Berlin) geht „Umsatz nach Region“ als PDF an 5 Empfänger, mit dem Zeitraum Letzte 7 Tage.",
    );
  });

  it("keeps English word order of its own", () => {
    expect(
      reportSentence(en, "en", "en", {
        ...WEEKLY,
        schedule: { ...WEEKLY.schedule },
        panels: 2,
        format: "both",
        recipients: 1,
        range: "Last 7 days",
      }),
    ).toBe(
      "Every Monday at 07:00 (Europe/Berlin), 2 panels of “Umsatz nach Region” goes out as PDF and CSV to 1 recipient, with the range Last 7 days.",
    );
  });

  it("names every kind of schedule; every day of the week is every day", () => {
    expect(whenText(de, "de", "de", { kind: "daily", time: "06:00" })).toBe("Jeden Tag um 06:00");
    expect(
      whenText(de, "de", "de", { kind: "weekly", time: "07:00", weekdays: ["fri", "mon", "wed"] }),
    ).toBe("Jeden Montag, Mittwoch und Freitag um 07:00");
    expect(
      whenText(en, "en", "en", {
        kind: "weekly",
        time: "07:00",
        weekdays: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
      }),
    ).toBe("Every day at 07:00");
    expect(whenText(de, "de", "de", { kind: "monthly", time: "08:00", day: 1 })).toBe(
      "Am 1. jedes Monats um 08:00",
    );
    expect(whenText(en, "en", "en", { kind: "cron", expression: "0 7 * * 1-5" })).toBe(
      "On the expression 0 7 * * 1-5",
    );
  });

  it("reads before anything is chosen: no dashboard, nobody, one panel", () => {
    const values = reportSentenceValues(de, "de", "de", {
      ...WEEKLY,
      schedule: { ...WEEKLY.schedule },
      dashboard: "",
      recipients: 0,
    });
    expect(values.what).toBe("ein Dashboard");
    expect(values.recipients).toBe("noch niemanden");
    expect(
      reportSentenceValues(de, "de", "de", {
        ...WEEKLY,
        schedule: { ...WEEKLY.schedule },
        panels: 1,
      }).what,
    ).toBe("1 Panel aus „Umsatz nach Region“");
  });
});
