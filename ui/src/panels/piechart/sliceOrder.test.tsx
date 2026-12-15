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
      <SliceOrderList
        value={[]}
        preview={["Süd", "Nord", "West"]}
        max={100}
        maxChars={200}
        onChange={onChange}
      />,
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
        maxChars={200}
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
        maxChars={200}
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
    render(
      <SliceOrderList
        value={[]}
        preview={["a", "b", "c"]}
        max={100}
        maxChars={200}
        onChange={onChange}
      />,
    );
    const rows = screen.getAllByRole("listitem");
    const data = { effectAllowed: "", setData: () => undefined };
    fireEvent.dragStart(rows[0] as HTMLElement, { dataTransfer: data });
    fireEvent.dragOver(rows[2] as HTMLElement, { dataTransfer: data });
    fireEvent.drop(rows[2] as HTMLElement, { dataTransfer: data });
    expect(onChange).toHaveBeenLastCalledWith(["b", "c", "a"]);
  });

  it("marks names the preview lacks and lets them go", () => {
    const onChange = vi.fn();
    render(
      <SliceOrderList
        value={["Gone", "a"]}
        preview={["a"]}
        max={100}
        maxChars={200}
        onChange={onChange}
      />,
    );
    expect(screen.getByText("Not in the current data")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove Gone from the list" }));
    expect(onChange).toHaveBeenLastCalledWith(["a"]);
  });

  it("after a removal moves the focus to the next remove button, then to the list, and says so", () => {
    const frames: (() => void)[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      frames.push(cb as unknown as () => void);
      return frames.length;
    });
    const flush = () =>
      act(() => {
        for (const cb of frames.splice(0)) cb();
      });
    const onChange = vi.fn();
    const props = { preview: ["a"], max: 100, maxChars: 200, onChange };
    const { rerender } = render(<SliceOrderList value={["Gone", "Old", "a"]} {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove Gone from the list" }));
    expect(onChange).toHaveBeenLastCalledWith(["Old", "a"]);
    expect(screen.getByRole("status").textContent).toBe("Gone was taken out of the list.");
    rerender(<SliceOrderList value={["Old", "a"]} {...props} />);
    flush();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Remove Old from the list");
    fireEvent.click(screen.getByRole("button", { name: "Remove Old from the list" }));
    rerender(<SliceOrderList value={["a"]} {...props} />);
    flush();
    expect(document.activeElement).toBe(screen.getByRole("list", { name: "Slices in your order" }));
    vi.restoreAllMocks();
  });

  it("after removing the last name without a preview moves the focus to the empty line", () => {
    const frames: (() => void)[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      frames.push(cb as unknown as () => void);
      return frames.length;
    });
    const onChange = vi.fn();
    const props = { preview: [], max: 100, maxChars: 200, onChange };
    const { rerender } = render(<SliceOrderList value={["Gone"]} {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove Gone from the list" }));
    expect(onChange).toHaveBeenLastCalledWith([]);
    rerender(<SliceOrderList value={[]} {...props} />);
    act(() => {
      for (const cb of frames.splice(0)) cb();
    });
    expect(screen.queryByRole("list")).toBeNull();
    expect(document.activeElement).toBe(screen.getByText("Run the query to list the slices."));
    expect(screen.getByRole("status").textContent).toBe("Gone was taken out of the list.");
    vi.restoreAllMocks();
  });

  it("orders at most the stored maximum and says how many keep their data place", () => {
    const many = Array.from({ length: 101 }, (_, i) => `s${i}`);
    const onChange = vi.fn();
    render(
      <SliceOrderList value={[]} preview={many} max={100} maxChars={200} onChange={onChange} />,
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(100);
    expect(
      screen.getByText(
        "The list orders the first 100 slices; 1 more keep their place in the data.",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Move s99 up" }));
    const stored = onChange.mock.lastCall?.[0] as string[];
    expect(stored).toHaveLength(100);
    expect(stored.slice(97, 100)).toEqual(["s97", "s99", "s98"]);
  });

  it("shows names too long to store without move buttons, and never stores them", () => {
    const long = "x".repeat(201);
    const onChange = vi.fn();
    render(
      <SliceOrderList
        value={[]}
        preview={["a", long, "b"]}
        max={100}
        maxChars={200}
        onChange={onChange}
      />,
    );
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    const longRow = rows[2] as HTMLElement;
    expect(within(longRow).getByText(long)).toBeTruthy();
    expect(
      within(longRow).getByText("Longer than 200 characters: keeps its place in the data."),
    ).toBeTruthy();
    expect(within(longRow).queryAllByRole("button")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Move b up" }));
    expect(onChange).toHaveBeenLastCalledWith(["b", "a"]);
  });

  it("counts characters as the server does, so an umlaut or a letter beyond the BMP counts once", () => {
    // 200 characters but 300 UTF-16 units; one more character is too long.
    const fits = "ä\u{1D538}".repeat(100);
    const over = `${fits}ö`;
    expect(fits.length).toBe(300);
    const onChange = vi.fn();
    render(
      <SliceOrderList
        value={[]}
        preview={["a", fits, over]}
        max={100}
        maxChars={200}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: `Move ${fits} up` }));
    expect(onChange).toHaveBeenLastCalledWith([fits, "a"]);
    const overRow = screen.getAllByRole("listitem")[2] as HTMLElement;
    expect(within(overRow).getByText(over)).toBeTruthy();
    expect(within(overRow).queryAllByRole("button")).toHaveLength(0);
    const stored = pieChartPanel.options({ sliceOrder: "manual", sliceNames: [fits, over, "a"] });
    expect(stored.sliceNames).toEqual([fits, "a"]);
  });

  it("names an unnamed slice in its buttons and its announcement", () => {
    const onChange = vi.fn();
    render(
      <SliceOrderList
        value={[]}
        preview={["a", ""]}
        max={100}
        maxChars={200}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Move (no name) up" }));
    expect(onChange).toHaveBeenLastCalledWith(["", "a"]);
    expect(screen.getByRole("status").textContent).toBe("(no name) is now at place 1 of 2.");
  });

  it("asks for the data while there is nothing to list", () => {
    render(
      <SliceOrderList
        value={[]}
        preview={undefined}
        max={100}
        maxChars={200}
        onChange={() => undefined}
      />,
    );
    expect(screen.getByText("Run the query to list the slices.")).toBeTruthy();
  });
});
