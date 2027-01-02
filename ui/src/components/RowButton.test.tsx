import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RowButton } from "./RowButton";

describe("RowButton", () => {
  it("answers a click, Enter and Space, and hands on keys of the place", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const onKeyDown = vi.fn();
    render(
      <RowButton data-element="node:a" onClick={onClick} onKeyDown={(e) => onKeyDown(e.key)}>
        <span>Expand</span> <code>Expand(All)</code>
      </RowButton>,
    );
    const row = screen.getByRole("button", { name: "Expand Expand(All)" });
    expect(row.dataset.element).toBe("node:a");
    await user.click(row);
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(onClick).toHaveBeenCalledTimes(3);
    await user.keyboard("{ArrowDown}");
    expect(onKeyDown).toHaveBeenLastCalledWith("ArrowDown");
  });

  it("shows an icon before its words, which stay its whole name", () => {
    render(<RowButton icon="plus">New folder</RowButton>);
    const row = screen.getByRole("button", { name: "New folder" });
    expect(row.firstElementChild?.tagName).toBe("svg");
  });

  it("says whether it is chosen only where it can be", () => {
    const { rerender } = render(<RowButton>Load</RowButton>);
    const row = screen.getByRole("button", { name: "Load" });
    expect(row.hasAttribute("aria-pressed")).toBe(false);
    rerender(<RowButton pressed={false}>Load</RowButton>);
    expect(row.getAttribute("aria-pressed")).toBe("false");
    rerender(<RowButton pressed>Load</RowButton>);
    expect(row.getAttribute("aria-pressed")).toBe("true");
  });

  it("has a layout for lines, for several lines and for an entry with an icon", () => {
    const classOf = () => screen.getByRole("button").className;
    const { rerender } = render(<RowButton>Load</RowButton>);
    expect(classOf()).toBe("row-button");
    rerender(<RowButton layout="stack">Load</RowButton>);
    expect(classOf()).toBe("row-button row-button--stack");
    rerender(<RowButton layout="entry">Load</RowButton>);
    expect(classOf()).toBe("row-button row-button--entry");
  });

  it("cuts the name of an entry and keeps its fact whole at the end", () => {
    render(
      <RowButton layout="entry" pressed detail="19 bis 349">
        weight
      </RowButton>,
    );
    const row = screen.getByRole("button", { name: "weight 19 bis 349", pressed: true });
    expect(row.querySelector(".row-button__name")?.textContent).toBe("weight");
    expect(row.querySelector(".row-button__detail")?.textContent).toBe("19 bis 349");
  });

  it("leaves the content of the other rows as it is", () => {
    render(<RowButton>Load</RowButton>);
    expect(screen.getByRole("button", { name: "Load" }).innerHTML).toBe("Load");
  });

  it("stands in a frame of its own where it is asked to", () => {
    render(
      <RowButton framed icon="ask">
        What is in Sales?
      </RowButton>,
    );
    expect(screen.getByRole("button", { name: "What is in Sales?" }).className).toBe(
      "row-button row-button--icon row-button--framed",
    );
  });

  it("says in its tone that it removes something", () => {
    render(
      <RowButton layout="entry" tone="danger">
        Remove
      </RowButton>,
    );
    expect(screen.getByRole("button", { name: "Remove" }).className).toBe(
      "row-button row-button--entry row-button--danger",
    );
  });
});
