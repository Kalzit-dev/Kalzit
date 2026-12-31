import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SortButton } from "./SortButton";

describe("SortButton", () => {
  it("sorts on a click, Enter and Space", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <SortButton sort="none" onClick={onClick}>
        Duration
      </SortButton>,
    );
    const button = screen.getByRole("button", { name: "Duration" });
    await user.click(button);
    button.focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(onClick).toHaveBeenCalledTimes(3);
  });

  it("marks the order with an icon that is not read out, and none while unsorted", () => {
    const { rerender } = render(<SortButton sort="none">Duration</SortButton>);
    const button = screen.getByRole("button", { name: "Duration" });
    expect(button.querySelector("svg")).toBeNull();
    rerender(<SortButton sort="ascending">Duration</SortButton>);
    const up = button.querySelector("svg")?.outerHTML;
    rerender(<SortButton sort="descending">Duration</SortButton>);
    const down = button.querySelector("svg")?.outerHTML;
    expect(up).not.toBe(down);
    expect(button.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByRole("button", { name: "Duration" })).toBe(button);
  });

  it("fills a head cell with a cut name that keeps its whole text as title", () => {
    render(
      <SortButton sort="ascending" look="fill" end title="Sort by a very long name">
        a very long name
      </SortButton>,
    );
    const button = screen.getByRole("button", { name: "a very long name" });
    expect(button.className).toBe("sort-button sort-button--fill sort-button--end");
    expect(screen.getByText("a very long name").getAttribute("title")).toBe("a very long name");
    // The small chevron of a data grid, after the name, so the cut never takes it.
    expect(button.lastElementChild?.getAttribute("class")).toContain("sort-button__chevron");
  });
});
