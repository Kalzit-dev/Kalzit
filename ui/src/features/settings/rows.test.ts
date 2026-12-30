import { describe, expect, it } from "vitest";
import { shownValue } from "./rows";

const t = ((key: string) => key) as Parameters<typeof shownValue>[0];
const shown = (key: string, value: number) =>
  shownValue(t, key, value, { language: "en", timeZone: "UTC" });

describe("values in units a person counts in", () => {
  it("shows sizes in megabytes and kilobytes, times in minutes and days", () => {
    expect(shown("sharing.snapshot_max_bytes", 10 * 1024 * 1024)).toBe("10 MB");
    expect(shown("graph.max_exploration_bytes", 2_000_000)).toBe("2 MB");
    expect(shown("alerting.webhook_max_bytes", 256 * 1024)).toBe("256 KB");
    expect(shown("security.login_window_secs", 900)).toBe("15 minutes");
    // Never rounded: the largest unit that divides the seconds evenly.
    expect(shown("security.hsts_max_age_secs", 300)).toBe("5 minutes");
    expect(shown("security.setup_window_secs", 100)).toBe("100 seconds");
    expect(shown("security.hsts_max_age_secs", 31_536_000)).toBe("365 days");
    expect(shown("datasources.query_timeout_secs", 30)).toBe("30");
  });
});
