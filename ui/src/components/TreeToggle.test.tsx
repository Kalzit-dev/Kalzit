import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TreeLeaf, TreeToggle } from "./TreeToggle";

describe("TreeToggle", () => {
  it("says whether its row is open, and a press opens or closes without choosing the row", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    const onRow = vi.fn();
    const row = (open: boolean) => (
      // biome-ignore lint/a11y/useKeyWithClickEvents: the row only shows that no press reaches it
      // biome-ignore lint/a11y/noStaticElementInteractions: as above
      <div onClick={onRow}>
        <TreeToggle open={open} label={open ? "Close" : "Open"} onToggle={onToggle} />
      </div>
    );
    const { rerender } = render(row(false));
    const button = screen.getByRole("button", { name: "Open" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    await user.click(button);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onRow).not.toHaveBeenCalled();
    rerender(row(true));
    expect(screen.getByRole("button", { name: "Close" }).getAttribute("aria-expanded")).toBe(
      "true",
    );
  });

  it("is no tab stop: the row and the tree's arrow keys do the same", async () => {
    const user = userEvent.setup();
    render(
      <>
        <TreeToggle open label="Close" onToggle={() => undefined} />
        <TreeLeaf />
        <button type="button">After</button>
      </>,
    );
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "After" }));
  });
});
