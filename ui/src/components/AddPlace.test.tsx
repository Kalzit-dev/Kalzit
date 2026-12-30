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
