import { expect, it } from "vitest";
import { type SpanWords, spanLabel } from "./spanLabel";

const words: SpanWords = { t: (key) => key, language: "en", dateLocale: "en-GB", timeZone: "UTC" };
const noon = Date.UTC(2026, 11, 30, 12);
const HOUR = 3_600_000;

it("names only the times while both are today, otherwise the days too", () => {
  expect(spanLabel(words, { from: noon - HOUR, to: noon }, noon)).toBe("11:00 – 12:00");
  const before = spanLabel(words, { from: noon - 24 * HOUR, to: noon }, noon);
  expect(before).toContain("29");
  expect(before).toContain("30");
});
