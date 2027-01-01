import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NavToggle } from "./NavToggle";

describe("NavToggle", () => {
  it("is named by its label, says whether the part is shown and brings only the place's class", () => {
    const { rerender } = render(
      <NavToggle label="Sidebar" expanded={false} className="shell__toggle">
        icon
      </NavToggle>,
    );
    const button = screen.getByRole("button", { name: "Sidebar" });
    expect(button.className).toBe("shell__toggle");
    expect(button.getAttribute("type")).toBe("button");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    for (const name of ["aria-controls", "aria-haspopup", "title"]) {
      expect(button.hasAttribute(name)).toBe(false);
    }
    rerender(
      <NavToggle
        label="Sidebar"
        expanded
        controls="nav"
        dialog
        hint="Sidebar (B)"
        aria-keyshortcuts="B"
      >
        icon
      </NavToggle>,
    );
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(button.getAttribute("aria-controls")).toBe("nav");
    expect(button.getAttribute("aria-haspopup")).toBe("dialog");
    expect(button.getAttribute("title")).toBe("Sidebar (B)");
    expect(button.getAttribute("aria-keyshortcuts")).toBe("B");
  });

  it("answers a click, Enter and Space", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <NavToggle label="Pages" expanded onClick={onClick}>
        icon
      </NavToggle>,
    );
    await user.click(screen.getByRole("button", { name: "Pages" }));
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(onClick).toHaveBeenCalledTimes(3);
  });
});
