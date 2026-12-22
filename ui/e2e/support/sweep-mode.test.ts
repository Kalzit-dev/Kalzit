import { describe, expect, it } from "vitest";
import { readSweepMode, SWEEP_WORKFLOW } from "./sweep-mode";

describe("the sweep mode of the page guards", () => {
  it("judges, in English, when nothing is set", () => {
    expect(readSweepMode({ CI: "true", GITHUB_WORKFLOW: "CI" })).toEqual({
      reportDir: "",
      language: "en",
      locale: "en-US",
      browser: "chromium",
    });
  });

  it("reports in the asked language in the sweep's workflow and by hand", () => {
    const asked = { KALZIT_SWEEP_REPORT: "out", KALZIT_SWEEP_LANGUAGE: "de" };
    const mode = { reportDir: "out", language: "de", locale: "de-DE", browser: "chromium" };
    expect(readSweepMode({ ...asked, CI: "true", GITHUB_WORKFLOW: SWEEP_WORKFLOW })).toEqual(mode);
    expect(readSweepMode(asked)).toEqual(mode);
  });

  it("refuses to report in any other workflow, so a gate cannot lose a failure", () => {
    expect(() =>
      readSweepMode({ KALZIT_SWEEP_REPORT: "out", CI: "true", GITHUB_WORKFLOW: "CI" }),
    ).toThrow(SWEEP_WORKFLOW);
  });

  it("takes the three engines and no other", () => {
    expect(readSweepMode({ KALZIT_SWEEP_BROWSER: "webkit" }).browser).toBe("webkit");
    expect(() => readSweepMode({ KALZIT_SWEEP_BROWSER: "opera" })).toThrow("webkit");
  });

  it("refuses German without the report, and an unknown language", () => {
    expect(() => readSweepMode({ KALZIT_SWEEP_LANGUAGE: "de" })).toThrow("KALZIT_SWEEP_REPORT");
    expect(() => readSweepMode({ KALZIT_SWEEP_LANGUAGE: "fr" })).toThrow("en or de");
  });
});
