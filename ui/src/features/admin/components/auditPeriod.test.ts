import { describe, expect, it } from "vitest";
import { periodRange } from "./auditPeriod";

const NO_DAYS = { from: "", to: "" };
const NOW = Date.UTC(2026, 3, 1, 12, 30);

describe("the audit log's time range", () => {
  it("covers whole days up to now, today included", () => {
    expect(periodRange("", NO_DAYS, "UTC", NOW)).toEqual({ from: undefined, to: undefined });
    expect(periodRange("today", NO_DAYS, "UTC", NOW).from).toBe(Date.UTC(2026, 3, 1));
    // Over the end of a month.
    expect(periodRange("7", NO_DAYS, "UTC", NOW).from).toBe(Date.UTC(2026, 2, 26));
    expect(periodRange("30", NO_DAYS, "UTC", NOW)).toEqual({
      from: Date.UTC(2026, 2, 3),
      to: undefined,
    });
  });

  it("starts at midnight on both sides of a daylight saving change", () => {
    // Berlin goes to summer time on 29 March 2026: midnight is 23:00 UTC before, 22:00 after.
    expect(periodRange("7", NO_DAYS, "Europe/Berlin", NOW).from).toBe(Date.UTC(2026, 2, 25, 23));
    expect(periodRange("today", NO_DAYS, "Europe/Berlin", NOW).from).toBe(
      Date.UTC(2026, 2, 31, 22),
    );
  });

  it("takes the days of its own range as whole days", () => {
    expect(periodRange("own", { from: "2026-03-02", to: "2026-03-02" }, "UTC", NOW)).toEqual({
      from: Date.UTC(2026, 2, 2),
      to: Date.UTC(2026, 2, 3),
    });
    expect(periodRange("own", { from: "2026-03-02", to: "" }, "UTC", NOW).to).toBeUndefined();
  });
});
