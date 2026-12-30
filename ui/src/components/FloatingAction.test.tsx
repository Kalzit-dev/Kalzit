import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FloatingAction } from "./FloatingAction";

describe("FloatingAction", () => {
  it("is a named button while it shows, and may change its word", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const at = (label: string, visible = true) => (
      <FloatingAction icon="arrowDown" label={label} visible={visible} onClick={onClick} />
    );
    const { rerender } = render(at("To the end"));
    const button = screen.getByRole("button", { name: "To the end" });
    await user.tab();
    expect(document.activeElement).toBe(button);
    await user.keyboard("{Enter}");
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(at("New answer"));
    expect(screen.getByRole("button", { name: "New answer" })).toBe(button);
    rerender(at("New answer", false));
    expect(screen.queryByRole("button")).toBeNull();
  });
});
