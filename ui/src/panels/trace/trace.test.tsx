import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Frame, Span, TraceSet } from "../../api/generated/shapes";
import { setLanguage } from "../../i18n/i18n";
import { type PanelHost, PanelHostContext } from "../host";
import { getPanel, isTraceList, suggestPanel } from "../registry";
import type { AnyPanelPlugin } from "../types";
import { detailBounds, detailPlace } from "./detailPlace";
import {
  axisTicks,
  criticalPath,
  formatDuration,
  spanRows,
  summariesOfFrame,
  tracesOf,
  treeDepth,
} from "./model";
import { parseTraceOptions } from "./options";
import { coversWaterfall } from "./sheet";
import { checkoutSpans, checkoutTrace, searchFrame, TRACE_ID } from "./test/fixture";
import { overviewLane } from "./Waterfall";

// Whether the detail lies over the whole waterfall is a matter of layout, which jsdom has none
// of: the tests say it.
vi.mock("./sheet", () => ({ coversWaterfall: vi.fn(() => false) }));

const RANGE = { from: 0, to: 1 };

/** Renders the trace panel and waits for its code, which loads with the first use. */
async function renderTrace(
  input: { trace?: TraceSet; frames?: Frame[] },
  options: unknown = {},
  host: PanelHost = {},
) {
  const plugin = getPanel("trace") as AnyPanelPlugin;
  const { Panel } = plugin;
  const view = render(
    <PanelHostContext value={host}>
      <Panel
        frames={input.frames ?? []}
        traces={
          input.trace === undefined ? [] : [{ refId: "A", datasourceId: "ds", trace: input.trace }]
        }
        options={plugin.options(options)}
        timeRange={RANGE}
        title="Checkout"
      />
    </PanelHostContext>,
  );
  await waitFor(() => expect(screen.queryByText("Loading…")).toBeNull(), { timeout: 4_000 });
  return view;
}

const rowNames = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => row.getAttribute("data-span"));

describe("trace model", () => {
  it("groups spans by trace and finds the root, duration, services and errors", () => {
    const [trace] = tracesOf(checkoutTrace());
    expect(trace?.root.operation).toBe("GET /checkout");
    expect(trace?.duration).toBe(1_240_000);
    expect(trace?.services).toEqual([
      "frontend",
      "checkout",
      "redis",
      "inventory",
      "postgres",
      "payment",
    ]);
    expect(trace?.errors).toBe(3);
    const other = { ...checkoutSpans()[0], traceId: "ab", spanId: "x" } as Span;
    expect(tracesOf({ spans: [...checkoutSpans(), other] })).toHaveLength(2);
  });

  it("orders the spans as a tree and shows every span once, orphans and cycles included", () => {
    const rows = spanRows(checkoutSpans());
    expect(rows.map((row) => row.depth)).toEqual([0, 1, 2, 3, 2, 3, 3, 2, 3, 3, 2, 1]);
    expect(rows[0]?.descendants).toBe(11);
    expect(treeDepth(rows)).toBe(4);
    // A span whose parent was cut, and two spans that name each other as parent.
    const loose: Span[] = [
      { ...(checkoutSpans()[3] as Span), parentSpanId: "gone" },
      { ...(checkoutSpans()[4] as Span), spanId: "p", parentSpanId: "q" },
      { ...(checkoutSpans()[5] as Span), spanId: "q", parentSpanId: "p" },
    ];
    const tree = spanRows(loose);
    expect(tree).toHaveLength(3);
    expect(tree[0]).toMatchObject({ depth: 0, orphan: true });
    expect(tree.map((row) => row.span.spanId).sort()).toEqual(["a1redis000000001", "p", "q"]);
  });

  it("picks the critical path as the server's step does", () => {
    const path = criticalPath(checkoutSpans());
    const operations = checkoutSpans()
      .filter((span) => path.has(span.spanId))
      .map((span) => span.operation);
    // From the root's end backwards: the render, the API call, its order, the charge (with the
    // fraud score and the authorization), the reservation (with its update and lookup), the cart.
    expect(operations).toEqual([
      "GET /checkout",
      "POST /api/checkout",
      "cart.load",
      "GET cart:8812",
      "ReserveItems",
      "stock.lookup",
      "UPDATE stock",
      "Charge",
      "psp.authorize",
      "fraud.score",
      "order.create",
      "render checkout",
    ]);
    // A span running beside a slower one is left out.
    const beside: Span = {
      ...(checkoutSpans()[9] as Span),
      spanId: "beside",
      start: (checkoutSpans()[8] as Span).start + 10_000,
      duration: 50_000,
    };
    expect(criticalPath([...checkoutSpans(), beside]).has("beside")).toBe(false);
  });

  it("reads a search's answer as rows and leaves other tables alone", () => {
    const rows = summariesOfFrame(searchFrame());
    expect(rows?.[0]).toMatchObject({ traceId: TRACE_ID, duration: 1240, spans: 12, errors: 3 });
    expect(isTraceList(searchFrame())).toBe(true);
    const plain: Frame = { fields: [{ name: "v", type: "number", values: [1] }] };
    expect(summariesOfFrame(plain)).toBeNull();
    expect(isTraceList(plain)).toBe(false);
    // Tempo counts the matched spans only: no errors, so no status is claimed.
    const tempo: Frame = {
      fields: [
        ...searchFrame().fields.filter((f) => !["spans", "errors", "services"].includes(f.name)),
        { name: "matchedSpans", type: "number", values: [3, 1] },
      ],
    };
    expect(summariesOfFrame(tempo)?.[0]).toMatchObject({ spans: 3, errors: undefined });
  });

  it("writes durations as people read them, in the language's number format", () => {
    expect(formatDuration(1_240_000, "de")).toBe("1,24 s");
    expect(formatDuration(1_240_000, "en")).toBe("1.24 s");
    expect(formatDuration(85_000, "en")).toBe("85 ms");
    expect(formatDuration(6_400, "en")).toBe("6.4 ms");
    expect(formatDuration(420, "en")).toBe("420 µs");
    expect(formatDuration(90_000_000, "en")).toBe("1.5 min");
    expect(axisTicks(1000)).toEqual([0, 250, 500, 750, 1000]);
    expect(axisTicks(0)).toEqual([0]);
  });

  it("fills in defaults for stored options and bounds them", () => {
    expect(parseTraceOptions(undefined)).toMatchObject({
      view: "auto",
      chart: true,
      events: true,
      collapseDepth: 0,
      variable: "",
    });
    expect(
      parseTraceOptions({
        view: "flame",
        columns: ["start", "nope", "root"],
        variable: "$trace_id",
        collapseDepth: 999,
      }),
    ).toMatchObject({ view: "auto", columns: ["root", "start"], variable: "trace_id" });
    expect(parseTraceOptions({ collapseDepth: 999 }).collapseDepth).toBe(50);
  });

  it("is suggested for traces and for tables of traces", () => {
    expect(suggestPanel([{ shape: "trace", trace: checkoutTrace() }])).toBe("trace");
    expect(suggestPanel([{ shape: "frame", frame: searchFrame() }])).toBe("trace");
  });
});

/** A root with `count` children, more rows than a panel shows at once. */
function wideTrace(count: number): TraceSet {
  const root = checkoutSpans()[0] as Span;
  return {
    spans: [
      root,
      ...Array.from({ length: count }, (_, i) => ({
        ...root,
        spanId: `child-${i}`,
        parentSpanId: root.spanId,
        operation: `step ${i}`,
        start: root.start + i,
        duration: 10,
      })),
    ],
  };
}

describe("large and deep traces", () => {
  it("walks a trace thousands of spans deep without running out of stack", () => {
    const root = checkoutSpans()[0] as Span;
    const deep: Span[] = Array.from({ length: 20_000 }, (_, i) => ({
      ...root,
      spanId: `s${i}`,
      ...(i === 0 ? {} : { parentSpanId: `s${i - 1}` }),
      start: root.start + i,
      duration: 100_000 - i,
    }));
    const rows = spanRows(deep);
    expect(rows).toHaveLength(20_000);
    expect(rows.at(-1)?.depth).toBe(19_999);
    expect(rows[0]?.descendants).toBe(19_999);
    expect(criticalPath(deep).size).toBe(20_000);
  });

  it("keeps the keyboard focus on a row that is far outside the rows drawn", async () => {
    const user = userEvent.setup();
    const { container } = await renderTrace({ trace: wideTrace(300) });
    const grid = screen.getByRole("treegrid", { name: "Checkout" });
    // The header row counts: 301 rows of spans and the header.
    expect(grid.getAttribute("aria-rowcount")).toBe("302");
    // Only the rows in view are on the page (the panel measures 220 px here).
    expect(container.querySelectorAll("[data-span]").length).toBeLessThan(60);
    const first = container.querySelector('[data-span="b7ad6b7169203331"]') as HTMLElement;
    expect(first.getAttribute("aria-rowindex")).toBe("2");
    first.focus();
    await user.keyboard("{End}");
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("data-span")).toBe("child-299"),
    );
    expect(document.activeElement?.getAttribute("aria-rowindex")).toBe("302");
    // The arrows still work from there, and Home leads back.
    await user.keyboard("{ArrowUp}");
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("data-span")).toBe("child-298"),
    );
    await user.keyboard("{Home}");
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("data-span")).toBe("b7ad6b7169203331"),
    );
    // Scrolled away, the focused row stays on the page, so the focus does not fall to the body.
    await user.keyboard("{End}");
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("data-span")).toBe("child-299"),
    );
    grid.scrollTop = 0;
    fireEvent.scroll(grid);
    expect(document.activeElement?.getAttribute("data-span")).toBe("child-299");
    expect(document.activeElement).not.toBe(document.body);
  });

  it("closes the span detail with Escape from inside it", async () => {
    const user = userEvent.setup();
    const { container } = await renderTrace({ trace: checkoutTrace() });
    await user.click(container.querySelector('[data-span="00f067aa0ba902b7"]') as HTMLElement);
    const detail = screen.getByRole("complementary", { name: "Span" });
    within(detail)
      .getByRole("tab", { name: /Events/ })
      .focus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("complementary", { name: "Span" })).toBeNull();
  });
});

describe("trace panel: waterfall", () => {
  it("shows one trace as a treegrid with a bar and a duration per span", async () => {
    await renderTrace({ trace: checkoutTrace() });
    const grid = screen.getByRole("treegrid", { name: "Checkout" });
    const rows = within(grid).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(12);
    expect(rows[0]?.getAttribute("aria-level")).toBe("1");
    expect(rows[3]?.getAttribute("aria-level")).toBe("4");
    expect(rows[0]?.getAttribute("aria-expanded")).toBe("true");
    expect(rows[3]?.getAttribute("aria-expanded")).toBeNull();
    expect(within(rows[0] as HTMLElement).getByText("1.24 s")).toBeTruthy();
    // The facts above: id, spans, services, depth and the failed spans.
    expect(screen.getByText(TRACE_ID)).toBeTruthy();
    expect(screen.getByText("3 spans")).toBeTruthy();
  });

  it("says an error as a word, not only with a red bar", async () => {
    const { container } = await renderTrace({ trace: checkoutTrace() });
    const failed = container.querySelector('[data-span="00f067aa0ba902b7"]') as HTMLElement;
    expect(within(failed).getByText("Error")).toBeTruthy();
    expect(failed.querySelector(".trace-row__span--error")).not.toBeNull();
    const fine = container.querySelector('[data-span="a1cart0000000001"]') as HTMLElement;
    expect(within(fine).queryByText("Error")).toBeNull();
    // The word sits after the name, in room the name column keeps for it on a trace with errors.
    const grid = screen.getByRole("treegrid", { name: "Checkout" });
    expect(grid.hasAttribute("data-errors")).toBe(true);
    const flag = within(failed).getByText("Error");
    expect(flag.closest(".trace-row__name")).not.toBeNull();
    expect(flag.previousElementSibling?.className).toBe("trace-row__operation");
    // Bars carry no colour per service: one neutral class, one for errors.
    const classes = new Set(
      [...container.querySelectorAll(".trace-row__span")].map((bar) => bar.className),
    );
    expect([...classes].sort()).toEqual([
      "trace-row__span",
      "trace-row__span trace-row__span--error",
    ]);
  });

  it("opens and closes spans, with the number of hidden spans on a closed one", async () => {
    const user = userEvent.setup();
    const { container } = await renderTrace({ trace: checkoutTrace() });
    const inventory = container.querySelector('[data-span="a1inv00000000001"]') as HTMLElement;
    await user.click(within(inventory).getByRole("button", { name: "Hide child spans" }));
    expect(rowNames()).not.toContain("a1inv00000000002");
    expect(within(inventory).getByText("2 spans")).toBeTruthy();
    expect(inventory.getAttribute("aria-expanded")).toBe("false");
    await user.click(screen.getByRole("button", { name: "Collapse all" }));
    expect(rowNames()).toEqual(["b7ad6b7169203331"]);
    await user.click(screen.getByRole("button", { name: "Expand all" }));
    expect(rowNames()).toHaveLength(12);
  });

  it("starts closed from the depth the options name", async () => {
    await renderTrace({ trace: checkoutTrace() }, { collapseDepth: 2 });
    expect(rowNames()).toEqual(["b7ad6b7169203331", "5f2a90c1d4e8b001", "a1render00000001"]);
  });

  it("moves with the arrow keys and opens the detail with Enter", async () => {
    const user = userEvent.setup();
    const { container } = await renderTrace({ trace: checkoutTrace() });
    const first = container.querySelector('[data-span="b7ad6b7169203331"]') as HTMLElement;
    first.focus();
    await user.keyboard("{ArrowDown}");
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("data-span")).toBe("5f2a90c1d4e8b001"),
    );
    await user.keyboard("{ArrowLeft}");
    expect(rowNames()).toEqual(["b7ad6b7169203331", "5f2a90c1d4e8b001", "a1render00000001"]);
    await user.keyboard("{ArrowRight}");
    expect(rowNames()).toHaveLength(12);
    await user.keyboard("{Enter}");
    const detail = screen.getByRole("complementary", { name: "Span" });
    expect(within(detail).getByText("checkout: POST /api/checkout")).toBeTruthy();
    expect(
      container.querySelector('[data-span="5f2a90c1d4e8b001"]')?.getAttribute("aria-selected"),
    ).toBe("true");
  });

  it("filters to the failed spans and to a text, keeping their ancestors", async () => {
    const user = userEvent.setup();
    await renderTrace({ trace: checkoutTrace() });
    await user.click(screen.getByRole("radio", { name: "Errors only" }));
    expect(rowNames()).toEqual([
      "b7ad6b7169203331",
      "5f2a90c1d4e8b001",
      "a1pay00000000001",
      "00f067aa0ba902b7",
    ]);
    await user.click(screen.getByRole("radio", { name: "All" }));
    await user.type(screen.getByRole("searchbox", { name: "Find in spans" }), "redis");
    expect(rowNames()).toEqual([
      "b7ad6b7169203331",
      "5f2a90c1d4e8b001",
      "a1cart0000000001",
      "a1redis000000001",
    ]);
  });

  it("shows a span's attributes, events, links and resource", async () => {
    const user = userEvent.setup();
    const open = vi.fn();
    const { container } = await renderTrace({ trace: checkoutTrace() }, {}, { traces: { open } });
    await user.click(container.querySelector('[data-span="00f067aa0ba902b7"]') as HTMLElement);
    const detail = screen.getByRole("complementary", { name: "Span" });
    expect(within(detail).getByText("upstream timeout after 3 retries")).toBeTruthy();
    expect(within(detail).getByText("payment: Charge")).toBeTruthy();
    expect(within(detail).getByRole("tab", { name: /Attributes\s*5/ })).toBeTruthy();
    expect(within(detail).getByText("504")).toBeTruthy();

    await user.click(within(detail).getByRole("tab", { name: /Events\s*2/ }));
    expect(within(detail).getByText("+30 ms")).toBeTruthy();
    expect(within(detail).getByText("connect timeout")).toBeTruthy();
    // The stack trace is folded away, with its length.
    expect(within(detail).getByText("Stack trace (3 lines)")).toBeTruthy();
    expect(within(detail).queryByText("exception.stacktrace")).toBeNull();

    await user.click(within(detail).getByRole("tab", { name: /Links\s*1/ }));
    expect(within(detail).getByText("queued for settlement")).toBeTruthy();
    await user.click(within(detail).getByRole("button", { name: "Open trace" }));
    expect(open).toHaveBeenCalledWith("9e1d0c2b5a6f47d08c3e1b2a4d6f71f4");

    await user.click(within(detail).getByRole("tab", { name: "Resource" }));
    expect(within(detail).getByText("pay-7c9f4-2")).toBeTruthy();
    expect(within(detail).getByText("io.opentelemetry.okhttp-3.0")).toBeTruthy();

    await user.click(within(detail).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("complementary", { name: "Span" })).toBeNull();
  });

  it("keeps the waterfall out of reach under a detail that covers it, and gives the focus back", async () => {
    const user = userEvent.setup();
    vi.mocked(coversWaterfall).mockReturnValue(true);
    try {
      const { container } = await renderTrace({ trace: checkoutTrace() });
      const row = container.querySelector('[data-span="00f067aa0ba902b7"]') as HTMLElement;
      const waterfall = container.querySelector(".trace-main") as HTMLElement;
      expect(waterfall.hasAttribute("inert")).toBe(false);
      await user.click(row);
      // The sheet takes the focus; what it covers can be reached by neither pointer nor keyboard.
      const detail = screen.getByRole("complementary", { name: "Span" });
      expect(document.activeElement).toBe(detail);
      expect(waterfall.hasAttribute("inert")).toBe(true);

      await user.keyboard("{Escape}");
      expect(screen.queryByRole("complementary", { name: "Span" })).toBeNull();
      expect(waterfall.hasAttribute("inert")).toBe(false);
      await waitFor(() =>
        expect(document.activeElement).toBe(
          container.querySelector('[data-span="00f067aa0ba902b7"]'),
        ),
      );
    } finally {
      vi.mocked(coversWaterfall).mockReturnValue(false);
    }
  });

  it("takes the focus once, not on every change of size while it covers the waterfall", async () => {
    const user = userEvent.setup();
    // jsdom has no ResizeObserver: one that keeps its callbacks, to call them as a resize would.
    const resized: ((entries: unknown[]) => void)[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: (entries: unknown[]) => void) {
          resized.push(callback);
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.mocked(coversWaterfall).mockReturnValue(true);
    const elsewhere = document.createElement("button");
    document.body.append(elsewhere);
    try {
      const { container } = await renderTrace({ trace: checkoutTrace() });
      const waterfall = container.querySelector(".trace-main") as HTMLElement;
      await user.click(container.querySelector('[data-span="00f067aa0ba902b7"]') as HTMLElement);
      const detail = screen.getByRole("complementary", { name: "Span" });
      expect(document.activeElement).toBe(detail);

      // On to the toolbar; then the window changes its size.
      elsewhere.focus();
      for (const callback of resized) callback([]);
      expect(document.activeElement).toBe(elsewhere);
      expect(waterfall.hasAttribute("inert")).toBe(true);

      // No longer covered, then covered again: that is a new sheet, which takes the focus.
      vi.mocked(coversWaterfall).mockReturnValue(false);
      for (const callback of resized) callback([]);
      expect(waterfall.hasAttribute("inert")).toBe(false);
      expect(document.activeElement).toBe(elsewhere);
      vi.mocked(coversWaterfall).mockReturnValue(true);
      for (const callback of resized) callback([]);
      expect(waterfall.hasAttribute("inert")).toBe(true);
      expect(document.activeElement).toBe(detail);
    } finally {
      elsewhere.remove();
      vi.mocked(coversWaterfall).mockReturnValue(false);
      vi.unstubAllGlobals();
    }
  });

  it("leaves the waterfall in reach beside a detail that does not cover it", async () => {
    const user = userEvent.setup();
    const { container } = await renderTrace({ trace: checkoutTrace() });
    const row = container.querySelector('[data-span="00f067aa0ba902b7"]') as HTMLElement;
    await user.click(row);
    const detail = screen.getByRole("complementary", { name: "Span" });
    expect(document.activeElement).not.toBe(detail);
    expect(container.querySelector(".trace-main")?.hasAttribute("inert")).toBe(false);
  });

  it("offers a value as a filter where the page can search, and as a variable on a dashboard", async () => {
    const user = userEvent.setup();
    const filter = vi.fn();
    const set = vi.fn();
    const host: PanelHost = {
      traces: { filter },
      variables: { names: ["order"], accepts: () => true, set },
    };
    const { container } = await renderTrace(
      { trace: checkoutTrace() },
      { variable: "order", variableSource: "order.id" },
      host,
    );
    // The click on the span sets the variable from the attribute the options name.
    await user.click(container.querySelector('[data-span="00f067aa0ba902b7"]') as HTMLElement);
    expect(set).toHaveBeenCalledWith("order", "A-2026-118204");
    expect(screen.getByRole("status").textContent).toBe("$order is now A-2026-118204");
    const detail = screen.getByRole("complementary", { name: "Span" });
    await user.click(within(detail).getByRole("button", { name: "Filter by retry.count" }));
    expect(filter).toHaveBeenCalledWith("retry.count", "3");
    await user.click(within(detail).getByRole("button", { name: "Set $order to POST" }));
    expect(set).toHaveBeenLastCalledWith("order", "POST");
  });

  it("zooms into a part of the trace from the overview and back", async () => {
    const user = userEvent.setup();
    const { container } = await renderTrace({ trace: checkoutTrace() });
    const overview = container.querySelector(".trace-overview") as HTMLElement;
    overview.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 1000, height: 40, right: 1000, bottom: 40 }) as DOMRect;
    overview.setPointerCapture = () => undefined;
    fireEvent.pointerDown(overview, { clientX: 500, pointerId: 1 });
    fireEvent.pointerMove(overview, { clientX: 1000, pointerId: 1 });
    fireEvent.pointerUp(overview, { clientX: 1000, pointerId: 1 });
    // The axis now starts in the middle of the trace.
    expect(screen.getByText("620 ms")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Whole trace" }));
    expect(screen.queryByRole("button", { name: "Whole trace" })).toBeNull();
  });

  it("says when a trace was cut", async () => {
    const cut: TraceSet = {
      ...checkoutTrace(),
      truncated: { limit: 10_000, reason: "trace.span_limit" },
      notices: [
        {
          severity: "warning",
          code: "trace.span_limit",
          params: { limit: "10000", traces: "1", kept: "10000" },
          text: "cut",
        },
      ],
    };
    await renderTrace({ trace: cut });
    expect(screen.getByRole("status").textContent).toContain("1 traces have more than 10000 spans");
  });

  it("reads German", async () => {
    setLanguage("de");
    await renderTrace({ trace: checkoutTrace() });
    expect(screen.getByRole("radio", { name: "Nur Fehler" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Kritischer Pfad" })).toBeTruthy();
    expect(screen.getAllByText("1,24 s").length).toBeGreaterThan(0);
  });
});

describe("trace panel: list", () => {
  it("lists a search's traces, the slowest first, with what the source counted", async () => {
    await renderTrace({ frames: [searchFrame()] });
    const table = screen.getByRole("table", { name: "Checkout" });
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(within(rows[1] as HTMLElement).getByText("GET /checkout")).toBeTruthy();
    expect(within(rows[1] as HTMLElement).getByText("Error")).toBeTruthy();
    expect(within(rows[2] as HTMLElement).getByText("OK")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Duration per trace over time" })).toBeTruthy();
    // Its axes: the longest duration, its half and zero on the left, the first and last start
    // below.
    const ticks = [...document.querySelectorAll(".trace-chart__tick")].map(
      (tick) => tick.textContent,
    );
    expect(ticks).toEqual(["1.24 s", "620 ms", "0 ms"]);
    expect(document.querySelectorAll(".trace-chart__x > span")).toHaveLength(2);
    // The search found as many traces as it asked for, and says so.
    expect(screen.getByRole("status").textContent).toContain("asked for 2 traces");
  });

  it("stacks on a narrow panel and keeps its table roles while it does", async () => {
    await renderTrace({ frames: [searchFrame()] });
    const table = screen.getByRole("table", { name: "Checkout" });
    // Spelled out: a stacked row is a flex box to the browser, which may drop the implicit roles.
    expect(table.getAttribute("role")).toBe("table");
    for (const group of table.querySelectorAll("thead, tbody")) {
      expect(group.getAttribute("role")).toBe("rowgroup");
    }
    for (const row of table.querySelectorAll("tr")) {
      expect(row.getAttribute("role")).toBe("row");
    }
    for (const header of table.querySelectorAll("th")) {
      expect(header.getAttribute("role")).toBe("columnheader");
    }
    for (const cell of table.querySelectorAll("td")) {
      expect(cell.getAttribute("role")).toBe("cell");
    }
    // The stacking itself is the panel's container query.
    const css = readFileSync(resolve(import.meta.dirname, "trace.css"), "utf8");
    const narrow = css.slice(css.lastIndexOf("@container (width < 28rem)"));
    expect(narrow).toMatch(/\.trace-list__table[^{]*\{[^}]*display: block/);
    expect(narrow).toMatch(/\.trace-list__table tbody tr[^{]*\{[^}]*display: flex/);
    // Its counts carry their words there, where no header names them, and the start gives way.
    const [first] = within(table).getAllByRole("row").slice(1);
    const labels = [...(first?.querySelectorAll(".trace-list__count") ?? [])].map((cell) =>
      cell.getAttribute("data-label"),
    );
    expect(labels).toEqual(["spans", "services"]);
    expect(narrow).toMatch(/\.trace-list__count\[data-label\]::after \{[^}]*attr\(data-label\)/);
    expect(narrow).toMatch(/\.trace-list__extra:not\(\.trace-list__count\) \{[^}]*display: none/);
  });

  it("names one span and one service in the singular, in both languages", async () => {
    const one: Frame = {
      ...searchFrame(),
      fields: searchFrame().fields.map((field) =>
        field.name === "spans" || field.name === "services"
          ? { ...field, values: field.values.map(() => 1) }
          : field,
      ),
    };
    const labels = () =>
      [...document.querySelectorAll(".trace-list__count")]
        .slice(0, 2)
        .map((cell) => cell.getAttribute("data-label"));
    const view = await renderTrace({ frames: [one] });
    expect(labels()).toEqual(["span", "service"]);
    view.unmount();
    setLanguage("de");
    await renderTrace({ frames: [one] });
    expect(labels()).toEqual(["Span", "Dienst"]);
  });

  it("claims no status when the source did not count errors", async () => {
    const tempo: Frame = {
      ...searchFrame(),
      fields: searchFrame().fields.filter((f) => f.name !== "errors"),
    };
    await renderTrace({ frames: [tempo] });
    expect(screen.queryByRole("columnheader", { name: "Status" })).toBeNull();
    expect(screen.queryByText("with errors")).toBeNull();
  });

  it("sorts by start time on demand and shows only the chosen columns", async () => {
    const user = userEvent.setup();
    await renderTrace({ frames: [searchFrame()] }, { columns: ["duration", "start"] });
    expect(screen.queryByRole("columnheader", { name: "Spans" })).toBeNull();
    const start = screen.getByRole("columnheader", { name: /Start/ });
    await user.click(within(start).getByRole("button"));
    expect(start.getAttribute("aria-sort")).toBe("descending");
    await user.click(within(start).getByRole("button"));
    expect(start.getAttribute("aria-sort")).toBe("ascending");
    const rows = screen.getAllByRole("row");
    expect(within(rows[1] as HTMLElement).getByText("a3c01e77")).toBeTruthy();
  });

  it("opens a trace through the page in Explore", async () => {
    const user = userEvent.setup();
    const open = vi.fn();
    await renderTrace({ frames: [searchFrame()] }, {}, { traces: { open } });
    await user.click(screen.getByRole("button", { name: "Open trace 4bf92f35" }));
    expect(open).toHaveBeenCalledWith(TRACE_ID);
  });

  it("sets a dashboard variable from a click on a row and says so", async () => {
    const user = userEvent.setup();
    const set = vi.fn();
    const host: PanelHost = {
      variables: { names: ["trace_id"], accepts: () => true, set },
      linkValues: { trace_id: TRACE_ID },
    };
    await renderTrace({ frames: [searchFrame()] }, { variable: "trace_id" }, host);
    expect(screen.getByText("A click on a row sets $trace_id.")).toBeTruthy();
    // The trace the variable holds is marked in the list.
    expect(screen.getAllByRole("row")[1]?.getAttribute("aria-current")).toBe("true");
    await user.click(screen.getByRole("button", { name: "Open trace a3c01e77" }));
    expect(set).toHaveBeenCalledWith("trace_id", "a3c01e77aa11bb22cc33dd44ee55ff66");
  });

  it("lists several traces of one result and opens one in place", async () => {
    const user = userEvent.setup();
    const second = checkoutSpans().map((span) => ({ ...span, traceId: "ab12cd34ef567890" }));
    await renderTrace({ trace: { spans: [...checkoutSpans(), ...second] } });
    expect(screen.getAllByRole("row")).toHaveLength(3);
    await user.click(screen.getByRole("button", { name: "Open trace ab12cd34" }));
    expect(screen.getByRole("treegrid", { name: "Checkout" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Result list" }));
    expect(screen.getByRole("table", { name: "Checkout" })).toBeTruthy();
  });

  it("is plain rows without anything to open", async () => {
    await renderTrace({ frames: [searchFrame()] });
    expect(screen.queryByRole("button", { name: /Open trace/ })).toBeNull();
  });

  it("says there is no data for an empty result", async () => {
    await renderTrace({ trace: { spans: [] } });
    expect(screen.getByText("The query returned no data.")).toBeTruthy();
  });
});

describe("trace panel: options", () => {
  it("edits the view, the columns and what a click sets", async () => {
    const user = userEvent.setup();
    const plugin = getPanel("trace") as AnyPanelPlugin;
    const { Editor } = plugin;
    const onChange = vi.fn();
    const host: PanelHost = {
      variables: { names: ["trace_id"], accepts: () => true, set: vi.fn() },
    };
    render(
      <PanelHostContext value={host}>
        <Editor options={plugin.options({})} onChange={onChange} />
      </PanelHostContext>,
    );
    await waitFor(() => expect(screen.queryByText("Loading…")).toBeNull(), { timeout: 4_000 });
    await user.click(screen.getByRole("checkbox", { name: "Spans" }));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ columns: ["root", "services", "duration", "start", "status"] }),
    );
    await user.click(screen.getByRole("checkbox", { name: "Events in the bar" }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ events: false }));
    fireEvent.change(screen.getByLabelText("Closed from depth"), { target: { value: "4" } });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ collapseDepth: 4 }));
  });
});

describe("trace panel: the detail as a part of the trace", () => {
  const FAILED = "00f067aa0ba902b7";
  const host: PanelHost = { userId: "me", traces: { splitDetail: true } };
  const rowOf = (container: HTMLElement) =>
    container.querySelector(`[data-span="${FAILED}"]`) as HTMLElement;

  it("stands beside from 44rem, else below, and is a sheet on a phone", () => {
    expect(detailPlace(704, 16, false)).toBe("beside");
    expect(detailPlace(703, 16, false)).toBe("below");
    expect(detailPlace(1200, 16, true)).toBe("sheet");
    // The line takes 12 px; the two parts share the rest.
    expect(detailBounds("beside", 40, 1012, 16)).toMatchObject({ min: 352, max: 600, value: 400 });
    // Below, the waterfall keeps its 9rem; too low for both, the detail keeps its 10rem.
    expect(detailBounds("below", 60, 352, 16)).toMatchObject({ min: 160, max: 196, value: 196 });
    expect(detailBounds("below", 40, 200, 16)).toMatchObject({ min: 160, max: 160, value: 160 });
  });

  it("is moved with the keyboard, and remembers its size", async () => {
    const user = userEvent.setup();
    // Without layout the trace counts as 640 px wide and 220 px high: the detail is below it.
    const first = await renderTrace({ trace: checkoutTrace() }, {}, host);
    await user.click(rowOf(first.container));
    const detail = screen.getByRole("complementary", { name: "Span" });
    expect(first.container.querySelector(".trace-body--below")).not.toBeNull();
    expect(first.container.querySelector(".trace-main")?.hasAttribute("inert")).toBe(false);
    const line = screen.getByRole("separator", { name: "Height of the span" });
    expect(line.getAttribute("aria-controls")).toBe(detail.id);
    // What is drawn is what the line says, not the 40 % that the least height forbids.
    const body = first.container.querySelector(".trace-body--below") as HTMLElement;
    const drawn = () => Number.parseFloat(body.style.getPropertyValue("--detail"));
    expect(line.getAttribute("aria-valuenow")).toBe("160");
    expect(drawn()).toBeCloseTo((160 / 208) * 100);
    line.focus();
    await user.keyboard("{End}");
    expect(line.getAttribute("aria-valuenow")).toBe(line.getAttribute("aria-valuemax"));
    expect(window.localStorage.getItem("kalzit.traces.detail.below.me")).not.toBeNull();
    // Escape on the line closes the detail too.
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("complementary", { name: "Span" })).toBeNull();
    window.localStorage.clear();
  });

  it("takes the focus to its heading when opened with the keyboard, not with a click", async () => {
    const user = userEvent.setup();
    const { container } = await renderTrace({ trace: checkoutTrace() }, {}, host);
    await user.click(rowOf(container));
    const heading = () => screen.getByRole("heading", { name: "payment: psp.authorize" });
    expect(document.activeElement).not.toBe(heading());
    // Enter on the row whose detail a click opened goes there as well, each time.
    for (let times = 0; times < 2; times += 1) {
      rowOf(container).focus();
      await user.keyboard("{Enter}");
      expect(document.activeElement).toBe(heading());
    }
    await user.keyboard("{Escape}");
    await waitFor(() => expect(document.activeElement).toBe(rowOf(container)));
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(heading());
    await user.keyboard("{Escape}");
    await waitFor(() => expect(document.activeElement).toBe(rowOf(container)));
  });

  it("gives the focus back to the row as it closes", async () => {
    const user = userEvent.setup();
    const { container } = await renderTrace({ trace: checkoutTrace() }, {}, host);
    await user.click(rowOf(container));
    const detail = screen.getByRole("complementary", { name: "Span" });
    await user.click(within(detail).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("separator")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(rowOf(container)));
  });

  it("is a sheet from the bottom on a phone", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(width < 48rem)",
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    try {
      const { container } = await renderTrace({ trace: checkoutTrace() }, {}, host);
      await user.click(rowOf(container));
      const sheet = screen.getByRole("dialog", { name: /^payment/ });
      expect(within(sheet).getByText("upstream timeout after 3 retries")).toBeTruthy();
      expect(within(sheet).getByText("Error")).toBeTruthy();
      // Its tabs are one select, and the panel has the chosen one's name.
      expect(within(sheet).getByRole("combobox", { name: "Span" })).toBeTruthy();
      expect(within(sheet).getByRole("tabpanel", { name: "Attributes" })).toBeTruthy();
      expect(screen.queryByRole("separator")).toBeNull();
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(rowOf(container)));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("scrolls the row above the sheet and keeps it in the waterfall, in a long trace", async () => {
    const user = userEvent.setup();
    const ROW = 28;
    const SHEET = 325;
    const HEIGHT = 600;
    // The waterfall is 600 px high and starts 100 px down the page; the sheet begins at 325.
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(width < 48rem)",
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const page = document.createElement("div");
    page.style.overflowY = "auto";
    document.body.append(page);
    const grid = () => page.querySelector('[role="treegrid"]') as HTMLElement;
    const rects = vi.spyOn(Element.prototype, "getBoundingClientRect");
    rects.mockImplementation(function (this: Element) {
      const top = 100 - page.scrollTop;
      if (this.matches('[role="dialog"]')) return new DOMRect(0, SHEET, 375, 487);
      if (this.matches('[role="treegrid"]')) return new DOMRect(0, top, 375, HEIGHT);
      if (this.matches("[data-span]")) {
        // Below the header row, which takes one row's height.
        const index = Number(this.getAttribute("aria-rowindex")) - 1;
        return new DOMRect(0, top + index * ROW - grid().scrollTop, 375, ROW);
      }
      return new DOMRect(0, 0, 375, 0);
    });
    const clientHeight = vi.spyOn(Element.prototype, "clientHeight", "get");
    clientHeight.mockReturnValue(HEIGHT);
    try {
      const base = checkoutTrace();
      const first = base.spans[0] as Span;
      const spans = Array.from({ length: 300 }, (_, index) => ({
        ...first,
        spanId: `s${index}`,
        ...(index === 0 ? {} : { parentSpanId: "s0" }),
      }));
      const { container } = await renderTrace({ trace: { ...base, spans } }, {}, host);
      page.append(container);
      // The first row, one low in the first part, and two further down, ten rows into the view.
      for (const at of [0, 12, 150, 299]) {
        const id = `s${at}`;
        page.scrollTop = 0;
        grid().scrollTop = at < 20 ? 0 : (at - 10) * ROW;
        fireEvent.scroll(grid());
        const row = () => container.querySelector(`[data-span="${id}"]`) as HTMLElement;
        await user.click(row());
        const box = row().getBoundingClientRect();
        const frame = grid().getBoundingClientRect();
        expect(box.bottom, id).toBeLessThanOrEqual(SHEET);
        expect(box.top, id).toBeGreaterThanOrEqual(frame.top + ROW);
        expect(box.bottom, id).toBeLessThanOrEqual(frame.bottom);
        await user.keyboard("{Escape}");
      }
    } finally {
      page.remove();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });

  it("stays an overlay on a dashboard", async () => {
    const user = userEvent.setup();
    const { container } = await renderTrace({ trace: checkoutTrace() });
    await user.click(rowOf(container));
    expect(container.querySelector(".span-detail--split")).toBeNull();
    expect(screen.queryByRole("separator")).toBeNull();
  });
});

describe("trace panel: the overview strip", () => {
  it("spreads the levels a trace has over the strip's height", () => {
    // Five levels (depth 4): the rows fill the strip from top to bottom, 2 to 38 of its 40.
    const first = overviewLane(0, 5);
    expect(first.y).toBeCloseTo(2);
    expect(first.height).toBeCloseTo(4.8);
    expect(overviewLane(4, 5).y + 7.2).toBeCloseTo(38);
    // Twelve levels or more: rows of 3, deeper spans in the last row.
    expect(overviewLane(11, 30)).toEqual(overviewLane(29, 30));
    expect(overviewLane(0, 12)).toEqual({ y: 2, height: 2 });
    // One level: a bar of a shallow row, centred, not a block over the whole strip.
    const one = overviewLane(0, 1);
    expect(one.height).toBeLessThan(6);
    expect(one.y).toBe(16);
  });
});
