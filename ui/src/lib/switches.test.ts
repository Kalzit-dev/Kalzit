import { afterEach, describe, expect, it } from "vitest";
import { overrideSwitch, parseSwitches, SWITCH_STORAGE_KEY, switchOn } from "./switches";

afterEach(() => window.localStorage.clear());

describe("feature switches", () => {
  it("are off on main until an area's last step turns it on", () => {
    expect(switchOn("reports")).toBe(false);
    expect(switchOn("alerting")).toBe(false);
  });

  it("read the browser's override: an area to turn on, -area to turn off", () => {
    expect(parseSwitches("reports, -alerting,unknown,")).toEqual({
      reports: true,
      alerting: false,
    });
    expect(parseSwitches(null)).toEqual({});
    window.localStorage.setItem(SWITCH_STORAGE_KEY, "reports");
    expect(switchOn("reports")).toBe(true);
    expect(switchOn("alerting")).toBe(false);
  });

  it("override one area and keep the others", () => {
    overrideSwitch("alerting", true);
    overrideSwitch("reports", false);
    expect(window.localStorage.getItem(SWITCH_STORAGE_KEY)).toBe("-reports,alerting");
    expect(switchOn("alerting")).toBe(true);
    overrideSwitch("alerting", false);
    expect(switchOn("alerting")).toBe(false);
  });
});
