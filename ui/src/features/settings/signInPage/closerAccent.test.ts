import { describe, expect, it } from "vitest";
import { checkAccent } from "../../../appearance/contrast";
import { balancedAccent, closerAccent } from "./closerAccent";

describe("closerAccent", () => {
  it("darkens for light pages and lightens for dark ones until text reads", () => {
    const light = closerAccent("#f0d060", "light");
    const dark = closerAccent("#102050", "dark");
    expect(checkAccent(light ?? "")?.onLight).toBeGreaterThanOrEqual(4.5);
    expect(checkAccent(dark ?? "")?.onDark).toBeGreaterThanOrEqual(4.5);
  });

  it("leaves a tone that reads", () => {
    expect(closerAccent("#102050", "light")).toBeNull();
  });
});

describe("balancedAccent", () => {
  it("offers the tone whose weaker side shows best, and one the server takes", () => {
    const better = balancedAccent("#7a8f3a");
    const check = checkAccent(better ?? "");
    expect(check?.passes).toBe(true);
    expect(Math.min(check?.onLight ?? 0, check?.onDark ?? 0)).toBeGreaterThan(3.3);
  });

  it("offers none where no tone is clearly better", () => {
    const better = balancedAccent("#7a8f3a");
    expect(balancedAccent(better ?? "")).toBeNull();
  });
});
