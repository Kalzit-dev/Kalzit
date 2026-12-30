import { afterEach, describe, expect, it } from "vitest";
import { overrideSwitch, parseSwitches, SWITCH_STORAGE_KEY, switchOn } from "./switches";

afterEach(() => window.localStorage.clear());

describe("feature switches", () => {
  it("are off on main until an area's last step turns it on", () => {
    expect(switchOn("explore_091")).toBe(false);
  });

  it("read the browser's override: an area to turn on, -area to turn off", () => {
    expect(parseSwitches("unknown, explore_091,")).toEqual({ explore_091: true });
    expect(parseSwitches("-explore_091")).toEqual({ explore_091: false });
    expect(parseSwitches(null)).toEqual({});
    window.localStorage.setItem(SWITCH_STORAGE_KEY, "explore_091");
    expect(switchOn("explore_091")).toBe(true);
  });

  it("override an area and take it back", () => {
    overrideSwitch("explore_091", true);
    expect(switchOn("explore_091")).toBe(true);
    overrideSwitch("explore_091", false);
    expect(window.localStorage.getItem(SWITCH_STORAGE_KEY)).toBe("-explore_091");
    expect(switchOn("explore_091")).toBe(false);
  });
});
