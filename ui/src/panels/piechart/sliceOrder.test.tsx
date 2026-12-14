import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Frame } from "../../api/generated/shapes";
import type { FieldConfig } from "../fieldConfig/fieldConfig";
import { nameFrame } from "../frame";
import { getPanel } from "../registry";
import type { AnyPanelPlugin } from "../types";
import { orderSlices, pieChartPanel, pieSlices, type Slice, sliceLook } from "./index";
import { moveName, orderNames, SliceOrderList } from "./SliceOrderList";

/** The pie chart's slice order (#663). */

const NONE: FieldConfig = { defaults: {}, overrides: [] };

const regions: Frame = (() => {
  const frame: Frame = {
    fields: [
      { name: "region", type: "string", values: ["Süd", "Nord", "West", "Ost 10", "Ost 9"] },
      { name: "value", type: "number", values: [30, 50, 10, 20, 40] },
    ],
  };
  nameFrame(frame, "A");
  return frame;
})();

const slices = () => pieSlices([regions], NONE, "last", "en");
const names = (list: readonly Slice[]) => list.map((s) => s.name);

describe("the slice order", () => {
  it("is as in the data by default, and stored options without it parse unchanged", () => {
    const options = pieChartPanel.options({ pieType: "donut", labels: "name" });
    expect(options).toMatchObject({ sliceOrder: "data", sliceNames: [], pieType: "donut" });
    expect(names(orderSlices(slices(), options.sliceOrder, [], "en"))).toEqual([
      "Süd",
      "Nord",
      "West",
      "Ost 10",
      "Ost 9",
    ]);
  });

  it("sorts by value both ways and by name as people read numbers", () => {
    expect(names(orderSlices(slices(), "valueDesc", [], "en"))).toEqual([
      "Nord",
      "Ost 9",
      "Süd",
      "Ost 10",
      "West",
    ]);
    expect(names(orderSlices(slices(), "valueAsc", [], "en"))).toEqual([
      "West",
      "Ost 10",
      "Süd",
      "Ost 9",
      "Nord",
    ]);
    expect(names(orderSlices(slices(), "name", [], "de"))).toEqual([
      "Nord",
      "Ost 9",
      "Ost 10",
      "Süd",
      "West",
    ]);
  });

  it("puts the listed names first and the rest after them in data order", () => {
    const ordered = orderSlices(slices(), "manual", ["West", "Gone", "Nord"], "en");
    expect(names(ordered)).toEqual(["West", "Nord", "Süd", "Ost 10", "Ost 9"]);
  });

  it("keeps every slice's colour, whatever the order", () => {
    const colours = (list: readonly Slice[]) =>
      Object.fromEntries(
        list.map((s, i) => [s.name, sliceLook(s, s.place ?? i, list.length).colorClass]),
      );
    const before = colours(orderSlices(slices(), "data", [], "en"));
    expect(colours(orderSlices(slices(), "valueAsc", [], "en"))).toEqual(before);
    expect(colours(orderSlices(slices(), "manual", ["Ost 9"], "en"))).toEqual(before);
  });

  it("keeps the slice of the smallest ones last", () => {
    const many: Frame = {
      fields: [
        { name: "k", type: "string", values: Array.from({ length: 25 }, (_, i) => `k${i}`) },
        { name: "v", type: "number", values: Array.from({ length: 25 }, (_, i) => i + 1) },
      ],
    };
    const all = pieSlices([many], NONE, "last", "en");
    const ordered = orderSlices(all, "valueAsc", [], "en");
    expect(ordered.at(-1)?.other).toBe(true);
    expect(ordered[0]?.value).toBeLessThan(ordered[1]?.value ?? 0);
  });

  it("is the order the panel draws its slices and its legend in", () => {
    const plugin = getPanel("piechart") as AnyPanelPlugin;
    const { Panel } = plugin;
    render(
      <Panel
        frames={[regions]}
        options={plugin.options({ sliceOrder: "manual", sliceNames: ["Ost 9", "West"] })}
        fieldConfig={NONE}
        timeRange={{ from: 0, to: 1 }}
        title="Pie"
        variables={{}}
      />,
    );
    const legend = [...document.querySelectorAll(".ts__legend-item .truncate")];
    expect(legend.map((n) => n.textContent)).toEqual(["Ost 9", "West", "Süd", "Nord", "Ost 10"]);
    expect(document.querySelectorAll(".pie__slice")).toHaveLength(5);
  });
});

describe("the own order's list", () => {
  it("shows the stored names first, then the preview's new ones", () => {
    expect(orderNames(["West", "Gone"], ["Süd", "West", "Nord"])).toEqual([
      "West",
      "Gone",
      "Süd",
      "Nord",
    ]);
    expect(moveName(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveName(["a", "b", "c"], 0, 5)).toEqual(["a", "b", "c"]);
  });

  it("moves a slice with the buttons, stores the whole list and keeps the focus on the row", () => {
    const frames: ((cb: FrameRequestCallback) => number)[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      frames.push(cb as never);
      return frames.length;
    });
    const onChange = vi.fn();
    const { rerender } = render(
      <SliceOrderList value={[]} preview={["Süd", "Nord", "West"]} max={100} onChange={onChange} />,
    );
    const list = screen.getByRole("list", { name: "Slices in your order" });
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((row) => row.textContent),
    ).toEqual(["Süd", "Nord", "West"]);
    expect(screen.getByRole("button", { name: "Move Süd up" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "Move West up" }));
    expect(onChange).toHaveBeenLastCalledWith(["Süd", "West", "Nord"]);
    expect(screen.getByRole("status").textContent).toBe("West is now at place 2 of 3.");
    rerender(
      <SliceOrderList
        value={["Süd", "West", "Nord"]}
        preview={["Süd", "Nord", "West"]}
        max={100}
        onChange={onChange}
      />,
    );
    act(() => {
      for (const cb of frames) (cb as unknown as () => void)();
    });
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Move West up");
    // At the top, the focus goes to the button that still moves it.
    fireEvent.click(screen.getByRole("button", { name: "Move West up" }));
    expect(onChange).toHaveBeenLastCalledWith(["West", "Süd", "Nord"]);
    rerender(
      <SliceOrderList
        value={["West", "Süd", "Nord"]}
        preview={["Süd", "Nord", "West"]}
        max={100}
        onChange={onChange}
      />,
    );
    act(() => {
      for (const cb of frames) (cb as unknown as () => void)();
    });
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Move West down");
    vi.restoreAllMocks();
  });

  it("moves a slice by dragging it onto another row", () => {
    const onChange = vi.fn();
    render(<SliceOrderList value={[]} preview={["a", "b", "c"]} max={100} onChange={onChange} />);
    const rows = screen.getAllByRole("listitem");
    const data = { effectAllowed: "", setData: () => undefined };
    fireEvent.dragStart(rows[0] as HTMLElement, { dataTransfer: data });
    fireEvent.dragOver(rows[2] as HTMLElement, { dataTransfer: data });
    fireEvent.drop(rows[2] as HTMLElement, { dataTransfer: data });
    expect(onChange).toHaveBeenLastCalledWith(["b", "c", "a"]);
  });

  it("marks names the preview lacks and lets them go", () => {
    const onChange = vi.fn();
    render(<SliceOrderList value={["Gone", "a"]} preview={["a"]} max={100} onChange={onChange} />);
    expect(screen.getByText("Not in the current data")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove Gone from the list" }));
    expect(onChange).toHaveBeenLastCalledWith(["a"]);
  });

  it("asks for the data while there is nothing to list", () => {
    render(<SliceOrderList value={[]} preview={undefined} max={100} onChange={() => undefined} />);
    expect(screen.getByText("Run the query to list the slices.")).toBeTruthy();
  });
});
