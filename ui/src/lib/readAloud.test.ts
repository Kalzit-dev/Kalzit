import { describe, expect, it } from "vitest";
import { nextAnnouncement, spoken, withoutCode } from "./readAloud";

describe("reading an answer out", () => {
  it("leaves code out, also while it is still being written, and keeps every place", () => {
    const text = "The query: ```sql\nSELECT 1. FROM a\n``` It ran. Done";
    const blank = withoutCode(text);
    expect(blank).toHaveLength(text.length);
    expect(blank).not.toContain("SELECT");
    expect(blank.indexOf("It ran.")).toBe(text.indexOf("It ran."));
    // Half written: blank to the end, and nothing in it ends a sentence.
    const half = withoutCode("Now. ```sql\nSELECT 1. FROM");
    expect(nextAnnouncement(half, 0, false)).toEqual({ say: "Now.", upTo: 4 });
  });

  it("says the words without their marks", () => {
    expect(spoken("**Hall B.** It has `B2-06`, the [warmest](/dashboards/1) rack.")).toBe(
      "Hall B. It has B2-06, the warmest rack.",
    );
    expect(spoken("## Result\n\n- first\n- second\n1. third")).toBe("Result first second third");
    expect(spoken("| Hall | Rack |\n|---|---|\n| B | B2-06 |")).toBe("Hall Rack B B2-06");
    // A mark at the end of a line takes nothing from the next one.
    expect(spoken("Total:\n-\nHall B")).toBe("Total: Hall B");
    expect(spoken(`One.${"\n   ".repeat(500)}\n  - two`)).toBe("One. two");
    expect(spoken("rack_metrics stays, 3 - 1 too")).toBe("rack_metrics stays, 3 - 1 too");
  });
});
