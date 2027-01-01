import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NextStepButton, NextStepContent, nextStepClass } from "./NextStep";

describe("NextStep", () => {
  it("is a button with its title and text; while loading it keeps the focus and does nothing", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const step = (loading: boolean) => (
      <NextStepButton
        icon="explore"
        title="Sample data"
        text="Opens Explore"
        loading={loading}
        onClick={onClick}
      />
    );
    const { rerender } = render(step(false));
    const button = screen.getByRole("button", { name: /Sample data.*Opens Explore/ });
    expect(button.hasAttribute("aria-disabled")).toBe(false);
    await user.click(button);
    await user.keyboard("{Enter}");
    expect(onClick).toHaveBeenCalledTimes(2);
    rerender(step(true));
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(button);
    await user.keyboard("{Enter}");
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("fills a link of the place", () => {
    render(
      <a href="/members" className={nextStepClass}>
        <NextStepContent icon="members" title="Invite people" text="By link" />
      </a>,
    );
    expect(screen.getByRole("link", { name: /Invite people.*By link/ }).className).toBe(
      "next-step",
    );
  });
});
