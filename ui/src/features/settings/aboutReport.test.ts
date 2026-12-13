import { describe, expect, it } from "vitest";
import type { UpdateStatus } from "../admin/server/updatesApi";
import {
  browserLine,
  browserOf,
  pathOnly,
  reportText,
  SOURCE_UNREACHABLE,
  type UpdateState,
  updateLine,
  updateState,
} from "./aboutReport";
import { updateStatus } from "./test/updateStatus";

const AVAILABLE = {
  version: "0.8.8",
  channel: "stable" as const,
  size: 1,
  sha256: "",
  notes: "",
  notesUrl: null,
  highlights: [],
  releasedAt: "2026-12-14T00:00:00Z",
  minimumVersion: null,
  keyId: "17e204d64429eae4",
  staged: false,
};

const FIREFOX = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:145.0) Gecko/20100101 Firefox/145.0";

describe("the update state of About (board About088, frame 4)", () => {
  const checked = Date.UTC(2026, 11, 13, 9, 12);

  it("reads each of the six states, and a running update, from one answer", () => {
    const cases: [Partial<UpdateStatus>, UpdateState][] = [
      [{}, { kind: "current", version: "0.8.7", at: checked }],
      [
        { available: AVAILABLE },
        {
          kind: "available",
          version: "0.8.8",
          releasedAt: "2026-12-14T00:00:00Z",
          staged: false,
          scheduledAt: null,
        },
      ],
      [{ checkDaily: false }, { kind: "off", at: checked }],
      [
        { checkDaily: false, lastCheck: null },
        { kind: "off", at: null },
      ],
      [
        {
          lastCheck: {
            at: checked,
            latest: null,
            error: { reason: SOURCE_UNREACHABLE, params: {}, message: "no route" },
          },
        },
        { kind: "offline", at: checked },
      ],
      [
        {
          lastCheck: {
            at: checked,
            latest: null,
            error: { reason: "updates.signature_invalid", params: {}, message: "bad signature" },
          },
        },
        {
          kind: "failed",
          at: checked,
          reason: "updates.signature_invalid",
          params: {},
          message: "bad signature",
        },
      ],
      [{ trustedKeys: [] }, { kind: "untrusted" }],
      [{ job: { phase: "restarting", version: "0.8.8" } }, { kind: "running" }],
      [{ lastCheck: null }, { kind: "never" }],
    ];
    for (const [change, expected] of cases) {
      expect(updateState(updateStatus(change)), JSON.stringify(change)).toEqual(expected);
    }
  });

  it("says when a new version is downloaded or planned", () => {
    const at = Date.UTC(2026, 11, 14, 2);
    const state = updateState(
      updateStatus({
        available: { ...AVAILABLE, staged: true },
        schedule: { version: "0.8.8", at, until: null },
      }),
    );
    expect(state).toEqual({
      kind: "available",
      version: "0.8.8",
      releasedAt: "2026-12-14T00:00:00Z",
      staged: true,
      scheduledAt: at,
    });
    expect(updateLine(state)).toBe("0.8.8 available, downloaded, scheduled for 2026-12-14");
  });

  it("keeps an unknown build from a release key before anything else", () => {
    expect(updateState(updateStatus({ trustedKeys: [], available: AVAILABLE })).kind).toBe(
      "untrusted",
    );
  });
});

describe("the browser of the report", () => {
  it("names the common browsers and their systems", () => {
    const cases: [string, string][] = [
      [FIREFOX, "Firefox 145 on Windows"],
      [
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15",
        "Safari 18 on macOS",
      ],
      [
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
        "Chrome 143 on Linux",
      ],
      [
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0",
        "Edge 143 on Windows",
      ],
      [
        "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36",
        "Chrome 143 on Android",
      ],
    ];
    for (const [agent, line] of cases) {
      expect(browserLine(browserOf(agent)), agent).toBe(line);
    }
  });

  it("knows when it does not know a browser", () => {
    expect(browserOf("curl/8.0")).toBeNull();
    expect(browserLine(null)).toBeNull();
  });
});

describe("the text of a bug report (frame 6, D6)", () => {
  const base = {
    userAgent: FIREFOX,
    language: "de",
    theme: "graphite",
    width: 1280,
    height: 800,
    path: "/admin/server/about",
  };

  it("holds the build, server and update state for a server admin, in this order", () => {
    const text = reportText({
      ...base,
      about: {
        version: "0.8.7",
        buildDate: "2026-12-12",
        commit: "3f9c2ab1",
        platform: "linux",
        arch: "x64",
        database: "sqlite",
        dataDir: "default",
        configWarnings: ["config.database_password_in_file"],
      },
      update: { kind: "current", version: "0.8.7", at: Date.UTC(2026, 11, 13, 9, 12) },
    });
    expect(text).toBe(
      [
        "Kalzit 0.8.7 (build 3f9c2ab1, 2026-12-12)",
        "Server: Linux x64, SQLite",
        "Data directory: default location",
        "Updates: up to date, last checked 2026-12-13",
        "Browser: Firefox 145 on Windows",
        FIREFOX,
        "Interface: de, theme graphite, window 1280 x 800",
        "Page: /admin/server/about",
      ].join("\n"),
    );
  });

  it("holds only what a person without server rights sees", () => {
    const text = reportText({
      ...base,
      theme: "light",
      about: { version: "0.8.7", buildDate: "2026-12-12" },
      update: null,
    });
    expect(text).toBe(
      [
        "Kalzit 0.8.7 (2026-12-12)",
        "Browser: Firefox 145 on Windows",
        FIREFOX,
        "Interface: de, theme light, window 1280 x 800",
        "Page: /admin/server/about",
      ].join("\n"),
    );
  });

  it("says the version is unknown when the answer did not load, and names an unknown browser", () => {
    const text = reportText({ ...base, userAgent: "curl/8.0", about: null, update: null });
    expect(text.split("\n")).toEqual([
      "Kalzit: version unknown",
      "Browser: unknown",
      "curl/8.0",
      "Interface: de, theme graphite, window 1280 x 800",
      "Page: /admin/server/about",
    ]);
  });

  it("never holds a host, a query, a path of the server or a configuration warning", () => {
    for (const dataDir of ["default", "config", "env"] as const) {
      const text = reportText({
        ...base,
        path: "https://kalzit.example.org:8443/admin/server/about?org=o1#top",
        about: {
          version: "0.8.7",
          buildDate: "2026-12-12",
          commit: "unknown",
          platform: "windows",
          arch: "x64",
          database: "postgres",
          dataDir,
          configWarnings: ["config.database_password_in_file"],
        },
        update: null,
      });
      expect(text).toContain("Page: /admin/server/about\n".trimEnd());
      for (const forbidden of ["kalzit.example.org", "8443", "org=o1", "#top", "password", "\\"]) {
        expect(text, forbidden).not.toContain(forbidden);
      }
      // The only slashes are the page's path and the user agent's own.
      const lines = text
        .split("\n")
        .filter((line) => line !== FIREFOX && !line.startsWith("Page:"));
      expect(lines.join("\n")).not.toContain("/");
    }
  });

  it("cuts an address down to its path", () => {
    expect(pathOnly("https://host:8443/kalzit/admin?x=1#y")).toBe("/kalzit/admin");
    expect(pathOnly("/admin/server/about?x=1")).toBe("/admin/server/about");
    expect(pathOnly("admin")).toBe("/admin");
  });
});
