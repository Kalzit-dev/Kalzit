import { describe, expect, it } from "vitest";
import { checkAccent } from "../../../appearance/contrast";
import { closerAccent } from "./closerAccent";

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
