import { describe, expect, it } from "vitest";
import { picturesOf } from "../visual/summary";

describe("the summary of the visual comparison", () => {
  it("names every picture of a test once", () => {
    expect(
      picturesOf([
        "kit 360/kit-values--light-expected.png",
        "kit 360/kit-values--light-actual.png",
        "kit 360/kit-values--light-diff.png",
        "kit 360/kit-tables--light-actual.png",
        "kit 360/kit-tables--light-diff.png",
        // Once more with the style sheets in reverse order.
        "kit 360/kit-values--light-1-actual.png",
        "kit 360/kit-values--light-1-diff.png",
      ]),
    ).toEqual(["kit-values--light", "kit-tables--light"]);
  });

  it("names nothing for a test without pictures", () => {
    expect(picturesOf([])).toEqual([]);
  });
});
