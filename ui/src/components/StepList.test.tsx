import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Step, StepList, type StepStatus } from "./StepList";

const STATES: readonly [StepStatus, string][] = [
  ["done", "done"],
  ["running", "running"],
  ["failed", "failed"],
  ["waiting", "waiting"],
  ["stopped", "stopped"],
];

describe("StepList", () => {
  it("is an ordered list whose steps say their state in a word, not only by a mark", () => {
    render(
      <StepList label="Steps">
        {STATES.map(([status]) => (
          <Step key={status} status={status} title="Read the schema" meta="3 tables" />
        ))}
      </StepList>,
    );
    const list = screen.getByRole("list", { name: "Steps" });
    expect(list.tagName).toBe("OL");
    expect(list.hasAttribute("aria-live")).toBe(false);
    const steps = within(list).getAllByRole("listitem");
    expect(steps.map((step) => step.textContent)).toEqual(
      STATES.map(([, word]) => `${word}: Read the schema 3 tables`),
    );
    // Only the running one turns.
    expect(steps.map((step) => step.querySelector(".icon--busy") !== null)).toEqual([
      false,
      true,
      false,
      false,
      false,
    ]);
    // Without details there is nothing to press.
    expect(within(list).queryByRole("button")).toBeNull();
  });

  it("announces steps politely only when asked", () => {
    render(
      <StepList label="Steps" live>
        <Step status="running" title="Read the schema" />
      </StepList>,
    );
    const list = screen.getByRole("list", { name: "Steps" });
    expect(list.getAttribute("aria-live")).toBe("polite");
    expect(list.getAttribute("aria-relevant")).toBe("additions text");
  });

  it("reads a step as a whole when its state changes in a live list", () => {
    const list = (status: StepStatus, live: boolean) => (
      <StepList live={live}>
        <Step status={status} title="Read the schema" />
      </StepList>
    );
    const { rerender } = render(list("running", true));
    const step = screen.getByRole("listitem");
    expect(step.getAttribute("aria-atomic")).toBe("true");
    rerender(list("done", true));
    // The same item with another word, so the live list has a change to read.
    expect(screen.getByRole("listitem")).toBe(step);
    expect(step.textContent?.trim()).toBe("done: Read the schema");
    rerender(list("done", false));
    expect(step.hasAttribute("aria-atomic")).toBe(false);
  });

  it("folds details open, and shows by itself why a step failed until someone closes it", async () => {
    const user = userEvent.setup();
    const list = (status: StepStatus) => (
      <StepList>
        <Step status={status} title="Run the query" meta="0.2 s">
          <p>No table “racks”.</p>
        </Step>
      </StepList>
    );
    const { rerender } = render(list("running"));
    const toggle = () => screen.getByRole("button");
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    rerender(list("failed"));
    expect(screen.getByRole("button", { name: "failed: Run the query 0.2 s" })).toBe(toggle());
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    await user.click(toggle());
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    rerender(list("done"));
    rerender(list("failed"));
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
  });
});
