import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AddPlace } from "./AddPlace";

describe("AddPlace", () => {
  it("is a button named by what it adds", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <AddPlace className="place" onClick={onClick}>
        Pin dashboard
      </AddPlace>,
    );
    const add = screen.getByRole("button", { name: "Pin dashboard" });
    expect(add.className).toBe("add-place place");
    await user.click(add);
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(onClick).toHaveBeenCalledTimes(3);
  });

  it("is higher at the end of a canvas, and carries what the place looks for", () => {
    render(
      <AddPlace size="area" data-place="">
        Add panel
      </AddPlace>,
    );
    const add = screen.getByRole("button", { name: "Add panel" });
    expect(add.className).toBe("add-place add-place--area");
    expect(add.hasAttribute("data-place")).toBe(true);
  });

  it("does nothing while it is off", async () => {
    const onClick = vi.fn();
    render(
      <AddPlace disabled onClick={onClick}>
        Pin dashboard
      </AddPlace>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Pin dashboard" }));
    expect(onClick).not.toHaveBeenCalled();
  });
});
