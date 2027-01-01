import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ChartPicker, type ChartPickerProps } from "./ChartPicker";
import { RESULTS, START } from "./test/results";

function show(props: Partial<ChartPickerProps> = {}) {
  const calls = { onChange: vi.fn(), onAddStep: vi.fn(), onClose: vi.fn() };
  const all: ChartPickerProps = {
    value: "timeseries",
    options: {},
    fieldConfig: {},
    result: RESULTS.time,
    shapes: ["frame"],
    range: { from: START, to: START + 90 * 86_400_000 },
    loading: false,
    failed: false,
    updatedAt: START,
    phone: false,
    ...calls,
    ...props,
  };
  const view = render(<ChartPicker {...all} />);
  return {
    ...calls,
    ...view,
    user: userEvent.setup(),
    again: (next: Partial<ChartPickerProps>) => view.rerender(<ChartPicker {...all} {...next} />),
  };
}

const radio = (name: string) => screen.getByRole<HTMLInputElement>("radio", { name });
const describes = (element: Element) =>
  (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent)
    .join(" ");

describe("the open chart picker", () => {
  it("starts with suggestions and says what speaks for each", () => {
    show();
    expect(radio("Time series").checked).toBe(true);
    expect(describes(radio("Time series"))).toContain("series: 3");
    expect(screen.queryByRole("radio", { name: "Network" })).toBeNull();
  });

  it("draws the types in view from the result", async () => {
    const { container } = show();
    await waitFor(() =>
      expect(container.querySelectorAll("[data-live]").length).toBeGreaterThan(2),
    );
  });

  it("groups every type and says how many fit", async () => {
    const { user } = show();
    await user.click(screen.getByRole("radio", { name: "All types" }));
    expect(
      screen.getByRole("button", {
        name: /Change over time 4 of 5 fit|Change over time 5 of 5 fit/,
      }),
    ).toBeTruthy();
    // Groups where nothing fits come last and are folded.
    const graph = screen.getByRole("button", { name: /^Graph 0 of 3 fit/ });
    expect(graph.getAttribute("aria-expanded")).toBe("false");
    await user.click(graph);
    expect(describes(radio("Network"))).toBe("Needs a graph. Your result is a table.");
  });

  it("does not choose a type that does not fit, but offers its step", async () => {
    const { user, onChange, onAddStep } = show({ value: "documents", result: RESULTS.documents });
    await user.type(screen.getByRole("searchbox"), "pie");
    const pie = await screen.findByRole("radio", { name: "Pie chart" });
    expect(pie.getAttribute("aria-disabled")).toBe("true");
    await user.click(pie);
    expect(onChange).not.toHaveBeenCalled();
    expect(onAddStep).not.toHaveBeenCalled();
    pie.focus();
    await user.keyboard("{Enter}");
    const offer = screen.getByRole("button", { name: /^Add the step/ });
    expect(document.activeElement).toBe(offer);
    await user.click(offer);
    expect(onAddStep).toHaveBeenCalledWith(expect.objectContaining({ type: "toFrame" }));
  });

  it("offers no step where the steps cannot change", async () => {
    const { user } = show({ result: RESULTS.documents, onAddStep: undefined });
    await user.type(screen.getByRole("searchbox"), "pie");
    await screen.findByRole("radio", { name: "Pie chart" });
    expect(screen.queryByRole("button", { name: /^Add the step/ })).toBeNull();
  });

  it("chooses with the arrow keys and says so once", async () => {
    const { user, onChange } = show();
    radio("Time series").focus();
    await user.keyboard("{ArrowRight}");
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toMatch(/ chosen\.$/);
  });

  it("finds a type by a word of the other language, and empties the search with Escape", async () => {
    const { user, onClose } = show();
    radio("Time series").focus();
    await user.keyboard("/");
    const search = screen.getByRole<HTMLInputElement>("searchbox");
    expect(document.activeElement).toBe(search);
    await user.keyboard("torte");
    expect(await screen.findByRole("radio", { name: "Pie chart" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Types found: 1");
    await user.keyboard("{Escape}");
    expect(search.value).toBe("");
    expect(onClose).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("says when no type has the name", async () => {
    const { user } = show();
    await user.type(screen.getByRole("searchbox"), "zzz");
    const none = await screen.findByRole("region", { name: "No type has that name" });
    await user.click(within(none).getByRole("button", { name: "Clear search" }));
    expect(radio("Time series").checked).toBe(true);
  });

  it("says what the pictures show before, during and without a result", () => {
    const { again } = show({ result: null });
    expect(screen.getByText(/^No result yet/)).toBeTruthy();
    expect(screen.queryByRole("radio", { name: "Suggestions" })).toBeNull();
    again({ result: null, failed: true });
    expect(screen.getByText(/^The query failed/)).toBeTruthy();
    again({ result: RESULTS.empty });
    expect(screen.getByText(/^The query returns no rows/)).toBeTruthy();
    again({ result: RESULTS.time, loading: true });
    expect(screen.getByText(/^The query is running/)).toBeTruthy();
  });

  it("names the query of a suggestion where the queries differ in shape", () => {
    show({ result: RESULTS.mixed });
    expect(describes(radio("Network"))).toContain("from query B");
  });

  it("keeps the focus on the type whose step was added, and says so", async () => {
    const { user, again } = show({ value: "table", result: RESULTS.words });
    await user.type(screen.getByRole("searchbox"), "pie");
    const pie = await screen.findByRole("radio", { name: "Pie chart" });
    await user.click(screen.getByRole("button", { name: /^Add the step/ }));
    expect(document.activeElement).toBe(pie);
    expect(screen.getByRole("status").textContent).toMatch(/ added\.$/);
    // The step ran and the type fits: its button is gone, the focus is not.
    again({ value: "table", result: RESULTS.categories });
    expect(screen.queryByRole("button", { name: /^Add the step/ })).toBeNull();
    expect(radio("Pie chart")).toBe(pie);
    expect(document.activeElement).toBe(pie);
  });

  it("keeps the type it was opened with among the suggestions", () => {
    const { again } = show({ value: "text" });
    again({ value: "bar" });
    expect(radio("Text")).toBeTruthy();
    expect(radio("Bar chart").checked).toBe(true);
  });

  it("empties the search with Escape on a phone before the sheet closes", async () => {
    const { user, onClose } = show({ phone: true });
    const search = screen.getByRole<HTMLInputElement>("searchbox");
    await user.type(search, "pie");
    await user.keyboard("{Escape}");
    expect(search.value).toBe("");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("draws the pictures whose code loads with the first graph", async () => {
    const { container } = show({ value: "network", result: RESULTS.graph });
    await vi.waitFor(() => {
      const box = radio("Network").closest("label")?.querySelector("[data-live]");
      expect(box?.querySelectorAll("circle").length).toBeGreaterThan(2);
    });
    expect(container.querySelector("[data-live]")).not.toBeNull();
  });
});
