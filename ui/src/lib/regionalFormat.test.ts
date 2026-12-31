import { afterEach, describe, expect, it, vi } from "vitest";
import {
  dateLocaleFor,
  dateTimeFormat,
  fixedDateFormat,
  formatDateTime,
  getRegionalFormat,
  setDefaultRegionalFormat,
  setRegionalFormat,
} from "./regionalFormat";

// 2026-12-05 14:30:07 in Berlin.
const MS = Date.UTC(2026, 11, 5, 13, 30, 7);
const BERLIN = { timeZone: "Europe/Berlin" } as const;

describe("dateTimeFormat", () => {
  it("writes an English UI in each regional format", () => {
    const short = { dateStyle: "short", timeStyle: "short", ...BERLIN } as const;
    expect(dateTimeFormat(dateLocaleFor("en", "iso"), short).format(MS)).toBe("2026-12-05 14:30");
    expect(dateTimeFormat(dateLocaleFor("en", "de"), short).format(MS)).toBe("05.12.26, 14:30");
    expect(dateTimeFormat(dateLocaleFor("en", "en-GB"), short).format(MS)).toBe(
      "05/12/2026, 14:30",
    );
    expect(dateTimeFormat(dateLocaleFor("en", "en-US"), short).format(MS)).toBe("12/5/26, 2:30 PM");
  });

  it("writes a 12-hour clock without a leading zero, a 24-hour clock with one", () => {
    // 09:30 in Berlin.
    const morning = Date.UTC(2026, 11, 5, 8, 30);
    const twoDigits = { hour: "2-digit", minute: "2-digit", ...BERLIN } as const;
    const plain = (text: string) => text.replace(/\s/g, " ");
    expect(plain(dateTimeFormat(dateLocaleFor("en", "en-US"), twoDigits).format(morning))).toBe(
      "9:30 AM",
    );
    expect(dateTimeFormat(dateLocaleFor("en", "de"), twoDigits).format(morning)).toBe("09:30");
    expect(dateTimeFormat(dateLocaleFor("en", "en-GB"), twoDigits).format(morning)).toBe("09:30");
    expect(dateTimeFormat(dateLocaleFor("en", "iso"), twoDigits).format(morning)).toBe("09:30");
  });

  it("follows the browser's own clock where nobody chose a format", () => {
    const morning = Date.UTC(2026, 11, 5, 8, 30);
    const twoDigits = { hour: "2-digit", minute: "2-digit", ...BERLIN } as const;
    const browser = vi.spyOn(navigator, "languages", "get");
    try {
      browser.mockReturnValue(["en-AU"]);
      const twelve = dateTimeFormat(dateLocaleFor("en", null), twoDigits).format(morning);
      expect(twelve.replace(/\s/g, " ").toLowerCase()).toBe("9:30 am");
      browser.mockReturnValue(["fr-FR"]);
      expect(dateTimeFormat(dateLocaleFor("en", null), twoDigits).format(morning)).toBe("09:30");
    } finally {
      browser.mockRestore();
    }
  });

  it("keeps month and weekday names in the UI language", () => {
    const full = { dateStyle: "full", ...BERLIN } as const;
    expect(dateTimeFormat(dateLocaleFor("en", "de"), full).format(MS)).toBe(
      "Saturday, 5. December 2026",
    );
    expect(dateTimeFormat(dateLocaleFor("de", "en-GB"), full).format(MS)).toBe(
      "Samstag, 5 Dezember 2026",
    );
    const month = { month: "short", year: "numeric", ...BERLIN } as const;
    expect(dateTimeFormat(dateLocaleFor("en", "iso"), month).format(MS)).toBe("Dec 2026");
  });

  it("leaves a month the layout writes as a number a number", () => {
    expect(
      dateTimeFormat(dateLocaleFor("en", "de"), { dateStyle: "medium", ...BERLIN }).format(MS),
    ).toBe("05.12.2026");
  });

  it("writes ISO with hyphens and a 24-hour clock, whatever the options", () => {
    const iso = dateLocaleFor("de", "iso");
    expect(dateTimeFormat(iso, { dateStyle: "medium", ...BERLIN }).format(MS)).toBe("2026-12-05");
    expect(dateTimeFormat(iso, { day: "2-digit", month: "2-digit", ...BERLIN }).format(MS)).toBe(
      "12-05",
    );
    expect(dateTimeFormat(iso, { timeStyle: "medium", hour12: true, ...BERLIN }).format(MS)).toBe(
      "14:30:07",
    );
    expect(formatDateTime(iso, Date.UTC(2026, 0, 2, 23, 5, 0), { timeZone: "UTC" })).toBe(
      "2026-01-02 23:05:00",
    );
    expect(
      dateTimeFormat(iso, { weekday: "short", dateStyle: undefined, ...BERLIN }).format(MS),
    ).toBe("Sa");
  });

  it("formats a plain language in the regional format in effect", () => {
    setRegionalFormat("de");
    expect(formatDateTime("en", MS, { dateStyle: "short", ...BERLIN })).toBe("05.12.26");
    setRegionalFormat("iso");
    expect(formatDateTime("de", MS, { dateStyle: "short", ...BERLIN })).toBe("2026-12-05");
    setRegionalFormat(null);
    // Like the browser, which is the UI language in the tests.
    expect(formatDateTime("en", MS, BERLIN)).toBe(new Date(MS).toLocaleString("en", BERLIN));
  });

  it("can be passed around like an Intl format", () => {
    const format = dateTimeFormat(dateLocaleFor("en", "de"), { dateStyle: "medium", ...BERLIN });
    expect([MS].map(format.format)).toEqual(["05.12.2026"]);
    expect(format).toBeInstanceOf(Intl.DateTimeFormat);
    expect(format.resolvedOptions().timeZone).toBe("Europe/Berlin");
  });
});

describe("regional format setting", () => {
  afterEach(() => {
    setRegionalFormat(null);
    setDefaultRegionalFormat(null);
  });

  it("takes the person's choice, else the organization's default, else the browser's", () => {
    expect(getRegionalFormat()).toBeNull();
    setDefaultRegionalFormat("de");
    expect(getRegionalFormat()).toBe("de");
    setRegionalFormat("iso");
    expect(getRegionalFormat()).toBe("iso");
    setRegionalFormat(null);
    expect(getRegionalFormat()).toBe("de");
  });
});

describe("formatters are built once", () => {
  afterEach(() => vi.restoreAllMocks());

  it("hands out the same one for the same locale and options", () => {
    const options = () => ({ timeStyle: "short", ...BERLIN }) as const;
    const first = dateTimeFormat("de|iso", options());
    expect(dateTimeFormat("de|iso", options())).toBe(first);
    expect(dateTimeFormat("en|iso", options())).not.toBe(first);
    expect(dateTimeFormat("de|iso", { timeStyle: "medium", ...BERLIN })).not.toBe(first);
    expect(fixedDateFormat("en-CA", BERLIN)).toBe(fixedDateFormat("en-CA", BERLIN));
  });

  it("follows a plain language to another regional format", () => {
    const asked = { dateStyle: "short", ...BERLIN } as const;
    setRegionalFormat("iso");
    expect(dateTimeFormat("de", asked).format(MS)).toBe("2026-12-05");
    setRegionalFormat("de");
    expect(dateTimeFormat("de", asked).format(MS)).toBe("05.12.26");
    setRegionalFormat(null);
  });

  it("builds a new one without a zone when the computer moved to another zone", () => {
    const offset = vi.spyOn(Date.prototype, "getTimezoneOffset");
    offset.mockReturnValue(-60);
    const before = dateTimeFormat("de|iso", { timeStyle: "short" });
    expect(dateTimeFormat("de|iso", { timeStyle: "short" })).toBe(before);
    offset.mockReturnValue(300);
    expect(dateTimeFormat("de|iso", { timeStyle: "short" })).not.toBe(before);
  });
});
