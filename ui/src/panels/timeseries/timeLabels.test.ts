import { describe, expect, it } from "vitest";
import { PX_PER_TIME_TICK } from "./layout";
import { timeTicks } from "./series";
import { timeLabeler } from "./timeLabels";

const BERLIN = "Europe/Berlin";
const GERMAN = "de|de-DE";
const HOUR = 3_600_000;

/** The labels of a plot this many px wide, as "time" or "time / date". */
function labels(
  from: string,
  to: string,
  plotWidth: number,
  { zone = BERLIN, locale = GERMAN }: { zone?: string; locale?: string } = {},
): string[] {
  const [start, end] = [Date.parse(from), Date.parse(to)];
  const count = Math.max(2, Math.floor(plotWidth / PX_PER_TIME_TICK));
  const { ticks, step } = timeTicks(start, end, count, zone);
  return timeLabeler(locale, zone)(ticks, step, start, end).map(({ text, date }) =>
    date === undefined ? text : `${text} / ${date}`,
  );
}

const dated = (all: readonly string[]) => all.filter((label) => label.includes(" / "));

describe("labels of a time axis", () => {
  it("has only times within one day", () => {
    const hour = labels("2026-10-20T10:00:00+02:00", "2026-10-20T11:00:00+02:00", 330);
    expect(hour).toEqual(["10:00", "10:30", "11:00"]);
    expect(dated(labels("2026-10-20T00:00:00+02:00", "2026-10-20T23:59:59+02:00", 3440))).toEqual(
      [],
    );
  });

  it("names the day at the first label and after midnight, narrow and wide", () => {
    const [from, to] = ["2026-10-20T21:00:00+02:00", "2026-10-21T03:00:00+02:00"];
    expect(labels(from, to, 240)).toEqual(["21:00 / 20.10.", "00:00 / 21.10.", "03:00"]);
    const wide = labels(from, to, 3440);
    expect(wide.length).toBeGreaterThan(20);
    expect(dated(wide)).toEqual(["21:00 / 20.10.", "00:00 / 21.10."]);
  });

  it("names both days of 24 hours", () => {
    const [from, to] = ["2026-10-20T10:00:00+02:00", "2026-10-21T10:00:00+02:00"];
    expect(labels(from, to, 900)).toEqual([
      "12:00 / 20.10.",
      "15:00",
      "18:00",
      "21:00",
      "00:00 / 21.10.",
      "03:00",
      "06:00",
      "09:00",
    ]);
  });

  it("names every day of three days on a wide chart, and has dates alone on a narrow one", () => {
    const [from, to] = ["2026-10-20T10:00:00+02:00", "2026-10-23T10:00:00+02:00"];
    expect(dated(labels(from, to, 3440))).toEqual([
      "12:00 / 20.10.",
      "00:00 / 21.10.",
      "00:00 / 22.10.",
      "00:00 / 23.10.",
    ]);
    expect(labels(from, to, 240)).toEqual(["22.10."]);
  });

  it("has dates alone over 30 days", () => {
    const [from, to] = ["2026-09-20T10:00:00+02:00", "2026-10-20T10:00:00+02:00"];
    const wide = labels(from, to, 3440);
    expect(wide).toHaveLength(30);
    expect(wide[0]).toBe("21.09.");
    expect(wide.at(-1)).toBe("20.10.");
    expect(labels(from, to, 240)).toEqual(["11.10."]);
  });

  it("never leaves a range of days without a label, however narrow the chart", () => {
    const from = Date.parse("2026-01-10T10:00:00+01:00");
    for (let days = 2; days <= 800; days++) {
      const { ticks } = timeTicks(from, from + days * 24 * HOUR, 2, BERLIN);
      expect(ticks.length, `${days} days`).toBeGreaterThan(0);
    }
  });

  it("has a label over 362 days on a narrow chart", () => {
    expect(labels("2026-01-10T10:00:00+01:00", "2027-01-07T10:00:00+01:00", 240)).toEqual([
      "07.10.",
    ]);
  });

  it("names a day once when the clocks change", () => {
    // Berlin, 29 March: 02:00 becomes 03:00; 25 October: 03:00 becomes 02:00 again.
    expect(labels("2026-03-28T22:00:00+01:00", "2026-03-29T13:00:00+02:00", 660)).toEqual([
      "00:00 / 29.03.",
      "03:00",
      "06:00",
      "09:00",
      "12:00",
    ]);
    const autumn = labels("2026-10-24T23:00:00+02:00", "2026-10-25T04:00:00+01:00", 3440);
    expect(autumn.filter((label) => label === "02:00")).toHaveLength(2);
    expect(dated(autumn)).toEqual(["23:00 / 24.10.", "00:00 / 25.10."]);
  });

  it("names a day whose midnight the clock change skips at its first label", () => {
    // São Paulo, 4 November 2018: 00:00 became 01:00.
    const all = labels("2018-11-03T18:00:00-03:00", "2018-11-04T09:00:00-02:00", 660, {
      zone: "America/Sao_Paulo",
    });
    expect(all).toEqual(["18:00 / 03.11.", "21:00", "03:00 / 04.11.", "06:00", "09:00"]);
  });

  it("counts the days in the person's time zone", () => {
    const [from, to] = ["2026-10-20T21:30:00Z", "2026-10-20T22:30:00Z"];
    expect(dated(labels(from, to, 330, { zone: "UTC" }))).toEqual([]);
    expect(dated(labels(from, to, 330))).toEqual(["23:30 / 20.10.", "00:00 / 21.10."]);
  });

  it("writes dates and times in the person's format", () => {
    const [from, to] = ["2026-10-20T21:00:00+02:00", "2026-10-21T03:00:00+02:00"];
    expect(labels(from, to, 240, { locale: "de|iso" })).toEqual([
      "21:00 / 10-20",
      "00:00 / 10-21",
      "03:00",
    ]);
    const american = labels(from, to, 240, { locale: "de|en-US" });
    expect(american[0]).toMatch(/^9:00\sPM \/ 10\/20$/);
    expect(american[1]).toMatch(/^12:00\sAM \/ 10\/21$/);
  });
});
