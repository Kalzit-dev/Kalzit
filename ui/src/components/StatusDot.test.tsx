import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StatusDot } from "./StatusDot";

describe("StatusDot", () => {
  it("is hidden from screen readers beside the word that says the state", () => {
    const { container } = render(
      <p>
        <StatusDot tone="danger" /> Firing
      </p>,
    );
    const dot = container.querySelector(".status-dot");
    expect(dot?.className).toBe("status-dot status-dot--danger");
    expect(dot?.getAttribute("aria-hidden")).toBe("true");
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("carries the state's name where no word stands beside it", () => {
    render(<StatusDot tone="none" label="Paused" className="place" />);
    const dot = screen.getByRole("img", { name: "Paused" });
    expect(dot.className).toBe("status-dot status-dot--none place");
    expect(dot.hasAttribute("aria-hidden")).toBe(false);
  });
});
