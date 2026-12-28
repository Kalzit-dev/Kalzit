import { describe, expect, it } from "vitest";
import type { Translate } from "../../i18n/i18n";
import { shortRangeLabel } from "./rangeLabel";

const t = ((key: string) => key) as unknown as Translate;
const short = (language: string, from: string, to = "now") =>
  shortRangeLabel(t, language, { from, to });

describe("the shorter name of a time range", () => {
  it("names the last so much time by its length", () => {
    expect(short("de", "now-6h")).toBe("6 Stunden");
    expect(short("en", "now-15m")).toBe("15 minutes");
    expect(short("de", "now-1y")).toBe("1 Jahr");
    expect(short("en", "now-36h")).toBe("36 hours");
  });

  it("drops the first word of a fiscal range up to now", () => {
    expect(short("de", "now/fQ")).toBe("toolbar.range.short.fiscalQuarterSoFar");
    expect(short("de", "now/fy")).toBe("toolbar.range.short.fiscalYearSoFar");
  });

  it("has none for a range that does not end now or is no plain length", () => {
    expect(short("en", "now-6h", "now-1h")).toBeUndefined();
    expect(short("en", "now-1d/d")).toBeUndefined();
    expect(short("en", "2026-10-20T08:00:00Z", "2026-10-21T18:00:00Z")).toBeUndefined();
  });
});
