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
