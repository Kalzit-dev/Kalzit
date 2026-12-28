import { afterEach, describe, expect, it, vi } from "vitest";
import type { Translate } from "../../i18n/i18n";
import { shortRangeLabel } from "./rangeLabel";

const t = ((key: string) => key) as unknown as Translate;
const short = (language: string, from: string, to = "now") =>
  shortRangeLabel(t, language, { from, to }, language === "de" ? "de|de-DE" : "en|en-US", "UTC");
/** As it stands on screen: the spaces that hold an end together look like any other. */
const shown = (text: string | undefined) => text?.replaceAll(/\s/g, " ");

afterEach(() => vi.useRealTimers());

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
  });

  it("leaves out the year of dates in this one, and the times of any other", () => {
    vi.useFakeTimers({ now: new Date("2026-12-28T12:00:00Z") });
    const range = ["2026-10-20T08:00:00Z", "2026-12-21T22:30:00Z"] as const;
    expect(shown(short("en", ...range))).toBe("10/20, 8:00 AM – 12/21, 10:30 PM");
    expect(shown(short("de", ...range))).toBe("20.10., 08:00 – 21.12., 22:30");
    expect(shown(short("en", "2025-10-20T08:00:00Z", range[1]))).toBe("10/20/25 – 12/21/26");
    expect(shown(short("en", range[0], "now-1h"))).toBe("10/20, 8:00 AM – now-1h");
  });

  it("breaks only between the two ends", () => {
    vi.useFakeTimers({ now: new Date("2026-12-28T12:00:00Z") });
    const text = short("en", "2026-10-20T08:00:00Z", "2026-12-21T22:30:00Z");
    expect(text?.split(" ")).toHaveLength(2);
  });
});
