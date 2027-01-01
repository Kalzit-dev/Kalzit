import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ActionTile } from "./ActionTile";

describe("ActionTile", () => {
  it("is a button named by its label, whole in the title where it is cut", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<ActionTile icon="table" label="Table" onClick={onClick} />);
    const tile = screen.getByRole("button", { name: "Table" });
    expect(screen.getByText("Table").getAttribute("title")).toBe("Table");
    await user.click(tile);
    tile.focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(onClick).toHaveBeenCalledTimes(3);
  });

  it("does nothing while it is off", async () => {
    const onClick = vi.fn();
    render(<ActionTile icon="table" label="Table" disabled onClick={onClick} />);
    await userEvent.click(screen.getByRole("button", { name: "Table" }));
    expect(onClick).not.toHaveBeenCalled();
  });
});
