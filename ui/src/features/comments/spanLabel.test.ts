import { expect, it } from "vitest";
import { type SpanWords, spanLabel } from "./spanLabel";

const words: SpanWords = { t: (key) => key, language: "en", dateLocale: "de-DE", timeZone: "UTC" };
const noon = Date.UTC(2026, 11, 30, 12);
const HOUR = 3_600_000;

it("names only the times while both are today, otherwise the days too", () => {
  // No day in it, whichever clock the person has chosen ("11:00 AM").
  expect(spanLabel(words, { from: noon - HOUR, to: noon }, noon)).toMatch(
    /^11:00\D* – 12:00\D*$/,
  );
  const before = spanLabel(words, { from: noon - 24 * HOUR, to: noon }, noon);
  expect(before).toContain("29");
  expect(before).toContain("30");
});
