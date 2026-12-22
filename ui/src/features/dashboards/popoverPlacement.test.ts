import { describe, expect, it } from "vitest";
import { keepInArea } from "./popoverPlacement";

describe("keepInArea", () => {
  it("moves a popover off the sidebar into the main area", () => {
    // 1280 px window, sidebar 240 px: the picker of 704 px would start at 66 px.
    expect(keepInArea(66, 704, { left: 240 }, 1280, 16)).toBe(256);
  });

  it("leaves a popover that already starts in the main area", () => {
    expect(keepInArea(400, 704, { left: 240 }, 1280, 16)).toBe(400);
  });

  it("leaves it where the room right of the sidebar is too narrow, and without an area", () => {
    expect(keepInArea(16, 900, { left: 240 }, 1024, 16)).toBe(16);
    expect(keepInArea(16, 704, null, 1280, 16)).toBe(16);
  });
});
