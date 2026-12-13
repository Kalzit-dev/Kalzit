import type { UpdateStatus } from "../admin/server/updatesApi";
import type { About } from "./api";

/**
 * What "Über Kalzit" says about this installation and puts into a bug report (board About088,
 * frames 4, 6 and 9): the update state as one of a few cases, the browser by name, and the text
 * "Für Fehlerbericht kopieren" copies. Plain functions, so the tests check each case and every
 * word of the text.
 */

/**
 * The update state in one line, for server administrators only (frame 4). `running` while an
 * update downloads, installs or restarts; the six states of the board otherwise.
 */
export type UpdateState =
  | { kind: "untrusted" }
  | { kind: "running" }
  | {
      kind: "available";
      version: string;
      releasedAt: string | null;
      staged: boolean;
      scheduledAt: number | null;
    }
  | { kind: "offline"; at: number }
  | { kind: "failed"; at: number; reason: string; params: Record<string, string>; message: string }
  | { kind: "off"; at: number | null }
  | { kind: "never" }
  | { kind: "current"; version: string; at: number };

const RUNNING = new Set(["downloading", "applying", "restarting"]);

/** The reason a check fails when the server reaches no release source: no error, only offline. */
export const SOURCE_UNREACHABLE = "updates.source_unreachable";

/** The state the line shows, from the answer of the Updates page (GET /api/admin/updates). */
export function updateState(status: UpdateStatus): UpdateState {
  if (status.trustedKeys.length === 0) {
    return { kind: "untrusted" };
  }
  if (RUNNING.has(status.job.phase)) {
    return { kind: "running" };
  }
  if (status.available !== null) {
    const { version } = status.available;
    return {
      kind: "available",
      version,
      releasedAt: status.available.releasedAt,
      staged: status.available.staged || status.staged?.version === version,
      scheduledAt: status.schedule?.version === version ? status.schedule.at : null,
    };
  }
  const check = status.lastCheck;
  if (check?.error != null) {
    return check.error.reason === SOURCE_UNREACHABLE
      ? { kind: "offline", at: check.at }
      : {
          kind: "failed",
          at: check.at,
          reason: check.error.reason,
          params: check.error.params,
          message: check.error.message,
        };
  }
  if (!status.checkDaily) {
    return { kind: "off", at: check?.at ?? null };
  }
  if (check == null) {
    return { kind: "never" };
  }
  return { kind: "current", version: status.installed.version, at: check.at };
}

/** A browser by name and major version, and its system, as far as its user agent says. */
export interface BrowserName {
  browser: string;
  version: string | null;
  system: string | null;
}

/**
 * The browser of a user agent string; `null` when it names none this page knows. Edge and Opera
 * carry "Chrome" too, so they are looked for first; Chrome carries "Safari".
 */
export function browserOf(userAgent: string): BrowserName | null {
  const browsers: [string, RegExp][] = [
    ["Edge", /\bEdg(?:e|A|iOS)?\/(\d+)/],
    ["Opera", /\bOPR\/(\d+)/],
    ["Firefox", /\b(?:Firefox|FxiOS)\/(\d+)/],
    ["Chrome", /\b(?:Chrome|CriOS)\/(\d+)/],
    ["Safari", /\bVersion\/(\d+)(?:\.\d+)*(?: Mobile\/\w+)? Safari\//],
  ];
  const found = browsers
    .map(([browser, pattern]) => ({ browser, match: pattern.exec(userAgent) }))
    .find((candidate) => candidate.match !== null);
  if (found === undefined) {
    return null;
  }
  return { browser: found.browser, version: found.match?.[1] ?? null, system: systemOf(userAgent) };
}

function systemOf(userAgent: string): string | null {
  const systems: [string, RegExp][] = [
    ["Android", /\bAndroid\b/],
    ["iOS", /\b(?:iPhone|iPad|iPod)\b/],
    ["Windows", /\bWindows\b/],
    ["macOS", /\bMac OS X\b|\bMacintosh\b/],
    ["ChromeOS", /\bCrOS\b/],
    ["Linux", /\bLinux\b/],
  ];
  return systems.find(([, pattern]) => pattern.test(userAgent))?.[0] ?? null;
}

/** "Firefox 145 on Windows", in English for the report; `null` for a browser this page does not know. */
export function browserLine(name: BrowserName | null): string | null {
  if (name === null) {
    return null;
  }
  const browser = name.version === null ? name.browser : `${name.browser} ${name.version}`;
  return name.system === null ? browser : `${browser} on ${name.system}`;
}

/** The names of the server's systems, as the page and the report show them. */
export const PLATFORM_NAME: Readonly<Record<string, string>> = {
  windows: "Windows",
  linux: "Linux",
  macos: "macOS",
};

/** "Linux x64". */
export function serverLine(about: About): string | null {
  if (about.platform === undefined) {
    return null;
  }
  return `${PLATFORM_NAME[about.platform] ?? about.platform} ${about.arch ?? ""}`.trim();
}

const DATABASE_NAME: Readonly<Record<"sqlite" | "postgres", string>> = {
  sqlite: "SQLite",
  postgres: "PostgreSQL",
};

export function databaseName(database: "sqlite" | "postgres"): string {
  return DATABASE_NAME[database];
}

const DATA_DIR_TEXT: Readonly<Record<"default" | "config" | "env", string>> = {
  default: "default location",
  config: "set in kalzit.toml",
  env: "from the environment",
};

/** `YYYY-MM-DD` of a moment, in UTC: the report is the same wherever it is read. */
function day(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** The update state as the report has it, in English. */
export function updateLine(state: UpdateState): string {
  switch (state.kind) {
    case "untrusted":
      return "cannot be checked (no trusted release key)";
    case "running":
      return "an update is running";
    case "available":
      return `${state.version} available${state.staged ? ", downloaded" : ""}${
        state.scheduledAt === null ? "" : `, scheduled for ${day(state.scheduledAt)}`
      }`;
    case "offline":
      return `update source unreachable, last tried ${day(state.at)}`;
    case "failed":
      return `last check failed (${state.reason}), ${day(state.at)}`;
    case "off":
      return state.at === null
        ? "automatic check off, never checked"
        : `automatic check off, last checked ${day(state.at)}`;
    case "never":
      return "not checked yet";
    case "current":
      return `up to date, last checked ${day(state.at)}`;
  }
}

/** What the report is made of: only what the person sees on the page. */
export interface ReportInput {
  /** The server's answer; `null` when it did not load. */
  about: About | null;
  /** Server administrators only, once it loaded. */
  update: UpdateState | null;
  userAgent: string;
  language: string;
  /** The theme the page shows, by its English name ("graphite"). */
  theme: string;
  width: number;
  height: number;
  /** The page's path: no host, no query, no fragment. */
  path: string;
}

/**
 * The text "Für Fehlerbericht kopieren" puts into the clipboard (frame 6, D6): plain text, always
 * English and always in the same order, so whoever answers the report can read it. Never the
 * server's address or name, paths, names of people or organizations, settings or secrets; the
 * page address without host and parameters.
 */
export function reportText(input: ReportInput): string {
  const lines: string[] = [];
  const { about } = input;
  if (about === null) {
    lines.push("Kalzit: version unknown");
  } else if (about.commit === undefined) {
    lines.push(`Kalzit ${about.version} (${about.buildDate})`);
  } else {
    lines.push(`Kalzit ${about.version} (build ${about.commit}, ${about.buildDate})`);
  }
  if (about !== null) {
    const server = serverLine(about);
    const database = about.database === undefined ? null : databaseName(about.database);
    const parts = [server, database].filter((part) => part !== null);
    if (parts.length > 0) {
      lines.push(`Server: ${parts.join(", ")}`);
    }
    if (about.dataDir !== undefined) {
      lines.push(`Data directory: ${DATA_DIR_TEXT[about.dataDir]}`);
    }
  }
  if (input.update !== null) {
    lines.push(`Updates: ${updateLine(input.update)}`);
  }
  lines.push(`Browser: ${browserLine(browserOf(input.userAgent)) ?? "unknown"}`);
  lines.push(input.userAgent);
  lines.push(
    `Interface: ${input.language}, theme ${input.theme}, window ${input.width} x ${input.height}`,
  );
  lines.push(`Page: ${pathOnly(input.path)}`);
  return lines.join("\n");
}

/** The path of an address, without host, query or fragment, however it was given. */
export function pathOnly(path: string): string {
  const cut = path.replace(/^[a-z][\w+.-]*:\/\/[^/]*/i, "").split(/[?#]/)[0] ?? "";
  return cut.startsWith("/") ? cut : `/${cut}`;
}
