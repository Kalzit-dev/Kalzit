import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Calendar } from "./Calendar";

describe("Calendar", () => {
  for (const { month, name, year, weeks } of [
    { month: 2, name: "February", year: 2027, weeks: 4 },
    { month: 7, name: "July", year: 2026, weeks: 5 },
    { month: 8, name: "August", year: 2026, weeks: 6 },
  ]) {
    it(`draws six weeks for ${name} ${year}, which takes ${weeks}`, () => {
      const day = { year, month, day: 1 };
      render(
        <Calendar start={day} end={day} today={day} firstDay={1} onPick={() => {}} label="Tag" />,
      );
      const grid = screen.getByRole("table");
      expect(grid.querySelectorAll("tbody tr")).toHaveLength(6);
      // An empty week is there for the height alone: nobody hears it.
      expect(screen.getAllByRole("row")).toHaveLength(1 + weeks);
      expect(grid.querySelectorAll("tbody td")).toHaveLength(42);
    });
  }
});
