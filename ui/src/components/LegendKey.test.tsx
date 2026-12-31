import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { LegendKey } from "./LegendKey";

function Toggle() {
  const [shown, setShown] = useState(true);
  return (
    <LegendKey swatch={<svg />} count={12} shown={shown} onClick={() => setShown(!shown)}>
      Person
    </LegendKey>
  );
}

describe("LegendKey", () => {
  it("shows and hides with a click, Enter and Space, and says which", async () => {
    const user = userEvent.setup();
    render(<Toggle />);
    const key = screen.getByRole("button", { name: "Person 12", pressed: true });
    await user.click(key);
    expect(key.getAttribute("aria-pressed")).toBe("false");
    await user.keyboard("{Enter}");
    expect(key.getAttribute("aria-pressed")).toBe("true");
    await user.keyboard(" ");
    expect(key.getAttribute("aria-pressed")).toBe("false");
  });

  it("is a plain button without a state where a click does something else", () => {
    render(
      <LegendKey swatch={<svg />} hiddenText="(community is 3)" onClick={() => undefined}>
        Community 3
      </LegendKey>,
    );
    const key = screen.getByRole("button", { name: "Community 3 (community is 3)" });
    expect(key.hasAttribute("aria-pressed")).toBe(false);
  });

  it("hands the event on, for Ctrl and click", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <LegendKey swatch={<svg />} shown onClick={(event) => onClick(event.ctrlKey)}>
        Error
      </LegendKey>,
    );
    await user.keyboard("{Control>}");
    await user.click(screen.getByRole("button", { name: "Error" }));
    await user.keyboard("{/Control}");
    expect(onClick).toHaveBeenCalledWith(true);
  });

  it("is text where it only explains", () => {
    render(
      <LegendKey swatch={<svg />} title="weight above 3">
        Strong
      </LegendKey>,
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByTitle("weight above 3").textContent).toBe("Strong");
  });
});
