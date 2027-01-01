import { afterEach, describe, expect, it } from "vitest";
import { overrideSwitch, parseSwitches, SWITCH_STORAGE_KEY, switchOn } from "./switches";

afterEach(() => window.localStorage.clear());

describe("feature switches", () => {
  it("are off on main until an area's last step turns it on", () => {
    expect(switchOn("chart_picker")).toBe(false);
  });

  it("read the browser's override: an area to turn on, -area to turn off", () => {
    expect(parseSwitches("unknown, chart_picker,")).toEqual({ chart_picker: true });
    expect(parseSwitches("-chart_picker")).toEqual({ chart_picker: false });
    expect(parseSwitches(null)).toEqual({});
    window.localStorage.setItem(SWITCH_STORAGE_KEY, "chart_picker");
    expect(switchOn("chart_picker")).toBe(true);
  });

  it("override an area and take it back", () => {
    overrideSwitch("chart_picker", true);
    expect(switchOn("chart_picker")).toBe(true);
    overrideSwitch("chart_picker", false);
    expect(window.localStorage.getItem(SWITCH_STORAGE_KEY)).toBe("-chart_picker");
    expect(switchOn("chart_picker")).toBe(false);
  });
});
