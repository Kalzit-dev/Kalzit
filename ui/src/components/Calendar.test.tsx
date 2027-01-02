import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setRegionalFormat } from "../lib/regionalFormat";
import { setWeekStart } from "../lib/timeSettings";
import { Calendar, type CalendarProps, type Day } from "./Calendar";

const day = (year: number, month: number, on: number): Day => ({ year, month, day: on });

function calendar(props: Partial<CalendarProps> = {}) {
  const onPick = vi.fn();
  const at = props.start ?? day(2026, 10, 20);
  render(<Calendar start={at} end={at} today={at} onPick={onPick} label="Day" {...props} />);
  return { onPick };
}

/** The day with the focus, as a screen reader names it. */
const focused = () => document.activeElement?.getAttribute("aria-label");
const tabStops = () => screen.getByRole("grid").querySelectorAll('button[tabindex="0"]');

function enter() {
  expect(tabStops()).toHaveLength(1);
  (tabStops()[0] as HTMLElement).focus();
}

afterEach(() => {
  setWeekStart(null);
  setRegionalFormat(null);
});

describe("Calendar", () => {
  for (const { month, name, year, weeks } of [
    { month: 2, name: "February", year: 2027, weeks: 4 },
    { month: 7, name: "July", year: 2026, weeks: 5 },
    { month: 8, name: "August", year: 2026, weeks: 6 },
  ]) {
    it(`draws six weeks for ${name} ${year}, which takes ${weeks}`, () => {
      calendar({ start: day(year, month, 1) });
      const grid = screen.getByRole("grid");
      expect(grid.querySelectorAll("tbody tr")).toHaveLength(6);
      // An empty week is there for the height alone: nobody hears it.
      expect(screen.getAllByRole("row")).toHaveLength(1 + weeks);
      expect(grid.querySelectorAll("tbody td")).toHaveLength(42);
    });
  }

  it("moves by day, week, month and year, one tab stop at a time", () => {
    calendar();
    enter();
    for (const [key, shiftKey, name] of [
      ["ArrowRight", false, /October 21, 2026$/],
      ["ArrowDown", false, /October 28, 2026$/],
      ["ArrowDown", false, /November 4, 2026$/],
      ["ArrowLeft", false, /November 3, 2026$/],
      ["ArrowUp", false, /October 27, 2026$/],
      // The week from Monday the 26th to Sunday the 1st.
      ["Home", false, /October 26, 2026$/],
      ["End", false, /November 1, 2026$/],
      ["PageUp", false, /October 1, 2026$/],
      ["PageDown", true, /October 1, 2027$/],
      ["PageUp", true, /October 1, 2026$/],
    ] as const) {
      fireEvent.keyDown(document.activeElement as Element, { key, shiftKey });
      expect(focused(), `${shiftKey ? "Shift+" : ""}${key}`).toMatch(name);
      expect(tabStops()).toHaveLength(1);
    }
    // The page's and the browser's own shortcuts stay theirs.
    expect(
      fireEvent.keyDown(document.activeElement as Element, { key: "ArrowLeft", altKey: true }),
    ).toBe(true);
    expect(focused()).toMatch(/October 1, 2026$/);
  });

  it("keeps the day over a shorter month only as far as that month goes", () => {
    calendar({ start: day(2028, 2, 29) });
    enter();
    fireEvent.keyDown(document.activeElement as Element, { key: "PageDown", shiftKey: true });
    expect(focused()).toMatch(/February 28, 2029$/);
  });

  it("picks with a click, Enter and Space", async () => {
    const user = userEvent.setup();
    const { onPick } = calendar();
    await user.click(screen.getByRole("button", { name: /October 5, 2026$/ }));
    expect(onPick).toHaveBeenLastCalledWith(day(2026, 10, 5));
    await user.keyboard("{ArrowRight}{Enter}");
    expect(onPick).toHaveBeenLastCalledWith(day(2026, 10, 6));
    await user.keyboard("{ArrowRight} ");
    expect(onPick).toHaveBeenLastCalledWith(day(2026, 10, 7));
  });

  it("goes on from the month its buttons show", async () => {
    const user = userEvent.setup();
    calendar();
    await user.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByRole("grid", { name: "Day, November 2026" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Next month" }));
    await user.tab();
    expect(focused()).toMatch(/November 20, 2026$/);
    await user.keyboard("{ArrowRight}");
    expect(focused()).toMatch(/November 21, 2026$/);
  });

  it("goes no further than min and max", async () => {
    const user = userEvent.setup();
    const { onPick } = calendar({ min: day(2026, 10, 18), max: day(2026, 11, 3) });
    const back = screen.getByRole("button", { name: "Previous month" });
    const next = screen.getByRole("button", { name: "Next month" });
    expect(back.getAttribute("aria-disabled")).toBe("true");
    await user.click(back);
    expect(screen.getByRole("grid", { name: "Day, October 2026" })).toBeTruthy();

    const before = screen.getByRole("button", { name: /October 17, 2026$/ });
    expect(before.getAttribute("aria-disabled")).toBe("true");
    await user.click(before);
    expect(onPick).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: /October 18, 2026$/ }).getAttribute("aria-disabled"),
    ).toBeNull();

    enter();
    await user.keyboard("{ArrowUp}");
    expect(focused()).toMatch(/October 18, 2026$/);
    await user.keyboard("{PageDown}");
    expect(focused()).toMatch(/November 3, 2026$/);
    expect(next.getAttribute("aria-disabled")).toBe("true");
    await user.keyboard("{ArrowRight}");
    expect(focused()).toMatch(/November 3, 2026$/);
  });

  it("opens on the nearest day that can be picked", () => {
    calendar({ start: null, end: null, today: day(2026, 10, 20), min: day(2027, 1, 5) });
    expect(screen.getByRole("grid", { name: "Day, January 2027" })).toBeTruthy();
    expect(tabStops()[0]?.getAttribute("aria-label")).toMatch(/January 5, 2027$/);
  });

  it("names the days, and marks today and both ends of a range", () => {
    calendar({ start: day(2026, 10, 20), end: day(2026, 10, 22), today: day(2026, 10, 21) });
    const grid = within(screen.getByRole("grid"));
    expect(
      grid.getAllByRole("button", { pressed: true }).map((one) => one.getAttribute("aria-label")),
    ).toEqual([
      expect.stringMatching(/^Tuesday.*October 20/),
      expect.stringMatching(/^Thursday.*October 22/),
    ]);
    expect(
      grid.getByRole("button", { name: /October 21, 2026$/ }).getAttribute("aria-current"),
    ).toBe("date");
  });

  it("starts the week as the person set it and names the days in their format", () => {
    setWeekStart("sunday");
    setRegionalFormat("de");
    calendar();
    const heads = screen.getAllByRole("columnheader").map((head) => head.getAttribute("abbr"));
    expect(heads[0]).toBe("Sunday");
    expect(heads[6]).toBe("Saturday");
    // An English UI in the German layout: the day comes before the month.
    expect(screen.getByRole("button", { pressed: true }).getAttribute("aria-label")).toMatch(
      /20\. October 2026$/,
    );
  });

  it("turns to the month of a day changed from outside, and leaves the focus where it is", () => {
    const props = { today: day(2026, 10, 20), onPick: () => undefined, label: "Day" };
    const grid = (name: RegExp) => screen.queryByRole("grid", { name });
    const { rerender } = render(
      <Calendar {...props} start={day(2026, 10, 20)} end={day(2026, 10, 21)} />,
    );
    rerender(<Calendar {...props} start={day(2026, 3, 15)} end={day(2026, 10, 21)} />);
    expect(grid(/March 2026/)).toBeTruthy();
    expect(tabStops()[0]?.getAttribute("aria-label")).toContain("March 15, 2026");
    expect(document.activeElement).toBe(document.body);
    // The end alone; a text that is no day any more leaves the month.
    rerender(<Calendar {...props} start={day(2026, 3, 15)} end={day(2026, 5, 2)} />);
    expect(grid(/May 2026/)).toBeTruthy();
    rerender(<Calendar {...props} start={day(2026, 3, 15)} end={null} />);
    expect(grid(/May 2026/)).toBeTruthy();
  });
});
