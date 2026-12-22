import type { Language } from "./i18n";

/**
 * The manual UI sweep (.github/workflows/ui-sweep.yml) runs the page guards (glitch-rules,
 * frames, focus-rings, layout-rules) once more in a language of its choice and as a report:
 *
 * - `KALZIT_SWEEP_REPORT=<folder>`: a violation is written into the folder instead of failing its
 *   test, every page of the sweep is walked and every menu opened.
 * - `KALZIT_SWEEP_LANGUAGE=de`: the guard pages are opened in German (the known lists hold the
 *   English pages, so this needs the report).
 * - `KALZIT_SWEEP_BROWSER=firefox|webkit`: the sweep and, with the report, the guards look with
 *   that engine. The known lists hold what Chromium shows.
 *
 * Without the variables, which is every other run, the guards judge exactly as they always did. On
 * CI only the sweep's workflow may set them, so no gate can turn a failure into a report.
 */
export interface SweepMode {
  /** Where the guards write their findings; empty when they judge. */
  reportDir: string;
  language: Language;
  locale: string;
  /** The engine the sweep looks with (`KALZIT_SWEEP_BROWSER`); Chromium everywhere else. */
  browser: SweepBrowser;
}

export const SWEEP_BROWSERS = ["chromium", "firefox", "webkit"] as const;
export type SweepBrowser = (typeof SWEEP_BROWSERS)[number];

/** The name of the one workflow that may ask for the report. */
export const SWEEP_WORKFLOW = "UI sweep";

export function readSweepMode(env: Readonly<Record<string, string | undefined>>): SweepMode {
  const reportDir = env.KALZIT_SWEEP_REPORT ?? "";
  const asked = env.KALZIT_SWEEP_LANGUAGE ?? "";
  if (asked !== "" && asked !== "en" && asked !== "de") {
    throw new Error(`KALZIT_SWEEP_LANGUAGE is "${asked}"; it takes en or de`);
  }
  if (reportDir === "" && asked === "de") {
    throw new Error(
      "KALZIT_SWEEP_LANGUAGE=de needs KALZIT_SWEEP_REPORT: the known lists are English",
    );
  }
  const browser = SWEEP_BROWSERS.find((name) => name === (env.KALZIT_SWEEP_BROWSER || "chromium"));
  if (browser === undefined) {
    throw new Error(`KALZIT_SWEEP_BROWSER takes ${SWEEP_BROWSERS.join(", ")}`);
  }
  const onCi = (env.CI ?? "") !== "";
  if (reportDir !== "" && onCi && env.GITHUB_WORKFLOW !== SWEEP_WORKFLOW) {
    throw new Error(`KALZIT_SWEEP_REPORT is only for the workflow "${SWEEP_WORKFLOW}"`);
  }
  const language: Language = asked === "de" ? "de" : "en";
  return { reportDir, language, locale: language === "de" ? "de-DE" : "en-US", browser };
}

export const SWEEP_MODE = readSweepMode(process.env);
/** Whether the guards report instead of judging. */
export const REPORTING = SWEEP_MODE.reportDir !== "";
