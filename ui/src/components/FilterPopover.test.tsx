import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { stubPhone } from "../test/matchMedia";
import { FilterPopover } from "./FilterPopover";

describe("FilterPopover", () => {
  it("says what is filtered and what is set, and opens the controls", async () => {
    render(
      <FilterPopover label="Zeitraum" value="Letzte 7 Tage">
        <button type="button">Heute</button>
      </FilterPopover>,
    );
    const button = screen.getByRole("button", { name: "Zeitraum Letzte 7 Tage" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    const popover = screen.getByRole("dialog", { name: "Zeitraum" });
    expect(button.getAttribute("aria-controls")).toBe(popover.id);
    // A choice inside leaves it open; Escape closes it and gives the focus back.
    await userEvent.click(within(popover).getByRole("button", { name: "Heute" }));
    expect(screen.getByRole("dialog")).toBe(popover);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("closes on a press on its label, as on its button, and stays closed", async () => {
    render(
      <FilterPopover label="Zeitraum" value="Gesamt">
        Heute
      </FilterPopover>,
    );
    const label = screen.getByText("Zeitraum", { selector: "label" });
    await userEvent.click(label);
    expect(screen.getByRole("dialog", { name: "Zeitraum" })).toBeTruthy();
    await userEvent.click(label);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is a plain button without a value", async () => {
    render(<FilterPopover label="Filter (1)">Organisation</FilterPopover>);
    await userEvent.click(screen.getByRole("button", { name: "Filter (1)" }));
    expect(screen.getByRole("dialog", { name: "Filter (1)" }).textContent).toContain(
      "Organisation",
    );
  });

  it("stands open in the filters' sheet on a phone", () => {
    stubPhone();
    render(
      <>
        <FilterPopover label="Zeitraum" value="Gesamt">
          <button type="button">Heute</button>
        </FilterPopover>
        <FilterPopover label="Filter">
          <button type="button">Organisation</button>
        </FilterPopover>
      </>,
    );
    const group = screen.getByRole("group", { name: "Zeitraum" });
    expect(within(group).getByRole("button", { name: "Heute" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Organisation" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Filter" })).toBeNull();
  });
});
