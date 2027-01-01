import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import Graph from "graphology";
import { createRef } from "react";
import type { CameraState } from "sigma/types";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { GraphSet } from "../../api/generated/shapes";
import { installWebGLStub } from "../../test/webglStub";
import { IMAGE_REDRAW, IMAGE_REDRAW_ATTRIBUTE } from "../image";
import { useQuickActions } from "./canvas/QuickActions";
import { DEFAULT_STYLE } from "./drawing";
import { EDGE_CHUNK, handOver } from "./handover";
import { seedPositions } from "./layoutEngine";
import { buildGraphModel, edgeWidths, nodeSizes } from "./model";
import type { CanvasHandle, LiveProps } from "./SigmaCanvas";
import {
  allVisible,
  buildView,
  type GraphView,
  LABEL_BUDGET,
  labelBudgetFor,
  labelRanks,
} from "./view";

/**
 * The real renderer (Sigma 4 with graphology) under a WebGL stand-in: what it does with edges
 * added after the hand-over. Sigma indexes parallel edges for the graph it was constructed with;
 * a graph given to it later with `setGraph` is not indexed, and adding an edge to it throws.
 * The hand-over must therefore build the renderer for its graph and add the later chunks there.
 */
const restore = installWebGLStub();
// Sigma reads WebGL constants while its module loads, so it loads after the stand-in.
// Loaded with the file, not in a hook: a cold import waits for other files' modules, longer than
// a hook's limit (viz.test.tsx).
const { default: SigmaClass } = await import("sigma");
const { countRedraws, createRenderer, FramedSigma, mergeRedraws, SigmaCanvas } = await import(
  "./SigmaCanvas"
);
const { collidingLabels, displayDataOf, drawnFrame, keysStamp } = await import("./labelRoom");

afterAll(() => restore());

function bigModel(edgeCount: number) {
  // Mostly distinct node pairs: large groups of parallel edges are slow in the renderer's index.
  const count = 2_000;
  const nodes = Array.from({ length: count }, (_, i) => ({
    id: `n${i}`,
    labels: ["L"],
    properties: {},
  }));
  const edges = Array.from({ length: edgeCount }, (_, i) => ({
    id: `e${i}`,
    type: "T",
    from: `n${i % count}`,
    to: `n${(i * 7 + 1 + Math.floor(i / count)) % count}`,
    properties: {},
  }));
  const set: GraphSet = {
    nodes,
    edges,
    schema: { labels: ["L"], edgeTypes: ["T"], propertyKeys: {} },
  };
  return buildGraphModel([set], { nodeLimit: 5_000, caption: "" });
}

function bigView(edgeCount: number, model = bigModel(edgeCount)) {
  return buildView(model, {
    sizes: nodeSizes(model, "degree"),
    widths: edgeWidths(model, ""),
    groups: Int32Array.from(model.nodes, (n) => n.label),
    cluster: false,
    open: new Set(),
    clusterCaption: (label) => label,
    unlabelled: "",
  });
}

function canvasProps(view: GraphView, camera: { current: CameraState | null }) {
  return {
    view,
    positions: seedPositions(view.nodes.length),
    palette: {
      series: ["#111111"],
      dimmed: ["#eeeeee"],
      neutral: "#333333",
      neutralDimmed: "#cccccc",
      edge: "#444444",
      edgeDimmed: "#bbbbbb",
      text: "#000000",
      background: "#ffffff",
      font: "sans-serif",
      boldWeight: "600",
      selection: "#eeeeee",
      ramps: { blues: [], gyr: [], grays: [] },
      dimmedRamps: { blues: [], gyr: [], grays: [] },
    },
    visibility: allVisible(view),
    ranks: labelRanks(view),
    selected: new Set<number>(),
    primary: null,
    neighbours: new Set<number>(),
    drawStyle: DEFAULT_STYLE,
    reducedMotion: true,
    camera,
    onPick: () => undefined,
    onGestureHint: () => undefined,
  };
}

const announce = () => undefined;

/** A canvas with its quick actions, wired as in GraphPanelBody. */
function Answered({
  title,
  model,
  canvas,
}: {
  title: string;
  model: ReturnType<typeof bigModel>;
  canvas: ReturnType<typeof canvasProps>;
}) {
  const { view, visibility } = canvas;
  const quick = useQuickActions({ orgId: "o1", model, view, visibility, announce });
  return (
    <section aria-label={title}>
      <button type="button" onClick={() => quick?.path("allShortest", "n0", "n1")}>
        Ask
      </button>
      <button type="button" onClick={() => quick?.step(1)}>
        Next
      </button>
      <output data-testid="strong">{[...(quick?.emphasis?.strong ?? [])].join(",")}</output>
      <SigmaCanvas {...canvas} emphasis={quick?.emphasis ?? null} />
    </section>
  );
}

function host(): HTMLElement {
  const element = document.createElement("div");
  document.body.append(element);
  return element;
}

describe("handing a graph to the renderer", () => {
  it("fails in Sigma when edges are added to a graph given with setGraph", () => {
    const first = new Graph({ type: "directed", multi: true });
    first.addNode("a", { x: 0, y: 0, size: 1 });
    first.addNode("b", { x: 1, y: 1, size: 1 });
    const renderer = new SigmaClass(first, host(), { settings: { allowInvalidContainer: true } });
    const second = first.copy();
    renderer.setGraph(second);
    expect(() => second.addEdgeWithKey("e1", "a", "b", { size: 1 })).toThrow(/could not find/);
    renderer.kill();
  });

  it("draws every edge of a view larger than one chunk, added to the renderer's own graph", () => {
    const view = bigView(EDGE_CHUNK * 2 + 10);
    const frames: (() => void)[] = [];
    const live = { current: { ratioBucket: 0, props: canvasProps(view, { current: null }) } };
    const handover = handOver(
      view,
      live.current.props.positions,
      (graph) => createRenderer(graph, host(), live),
      { schedule: (cb) => frames.push(cb), cancel: () => undefined },
    );
    // Every later chunk goes into the graph the renderer was built for, without an error.
    while (frames.length > 0) frames.shift()?.();
    expect(handover.renderer.getGraph()).toBe(handover.graph);
    expect(handover.graph.size).toBe(view.edges.length);
    // The renderer indexed the last edge too: it has its parallel-edge state.
    const last = `e${view.edges.length - 1}`;
    expect(handover.renderer.getEdgeState(last).parallelCount).toBeGreaterThan(0);
    handover.renderer.kill();
  });
});

describe("edges that follow the first drawing", () => {
  function filled(edges: number) {
    const view = bigView(edges);
    const live = { current: { ratioBucket: 0, props: canvasProps(view, { current: null }) } };
    const chunks: (() => void)[] = [];
    const handover = handOver(
      view,
      live.current.props.positions,
      (graph) => createRenderer(graph, host(), live),
      { schedule: (cb) => chunks.push(cb), cancel: () => undefined },
      undefined,
      (renderer, add, last) => renderer.takeIn(add, last),
    );
    const next = async () => {
      chunks.shift()?.();
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    };
    return { ...handover, chunks, next };
  }

  it("are drawn once, with the last of them", async () => {
    // Three chunks after the first drawing.
    const { renderer, chunks, next } = filled(EDGE_CHUNK * 8);
    const process = vi.fn();
    renderer.on("afterProcess", process);
    try {
      while (chunks.length > 0) await next();
      expect(renderer.getGraph().size).toBe(EDGE_CHUNK * 8);
      expect(process).toHaveBeenCalledTimes(1);
      expect(renderer.getEdgeDisplayData(`e${EDGE_CHUNK * 8 - 1}`)).toBeDefined();
    } finally {
      renderer.kill();
    }
  });

  it("can be drawn again before that, when a selection or the time slider asks", async () => {
    const { renderer, chunks, next } = filled(EDGE_CHUNK * 8);
    try {
      await next();
      expect(chunks).toHaveLength(1);
      const taken = `e${EDGE_CHUNK + 5}`;
      // In place there is nothing to draw it over yet.
      expect(() =>
        renderer.refresh({
          partialGraph: { nodes: ["1"], edges: [taken] },
          skipIndexation: true,
        }),
      ).not.toThrow();
      // From then on there is.
      expect(() =>
        renderer.refresh({ partialGraph: { edges: [taken] }, skipIndexation: true }),
      ).not.toThrow();
      while (chunks.length > 0) await next();
      expect(renderer.getGraph().size).toBe(EDGE_CHUNK * 8);
    } finally {
      renderer.kill();
    }
  });
});

describe("the first drawing's box", () => {
  function twoNodes() {
    const graph = new Graph({ type: "directed", multi: true });
    graph.addNode("a", { x: 0, y: 0, size: 1 });
    graph.addNode("b", { x: 1, y: 1, size: 1 });
    return graph;
  }
  it("is set at the renderer's first refresh only, for the graph it was given to", () => {
    const framed = twoNodes();
    const other = twoNodes();
    const bbox = { x: [-5, 5] as [number, number], y: [-3, 3] as [number, number] };
    FramedSigma.frame(framed, bbox);
    const setBox = vi.spyOn(SigmaClass.prototype, "setCustomBBox");
    try {
      // Another graph's renderer does not take it.
      const plain = new FramedSigma(other, host(), { settings: { allowInvalidContainer: true } });
      expect(setBox).not.toHaveBeenCalled();
      plain.kill();
      // The constructor's own refresh takes it, once; later refreshes leave it alone.
      const renderer = new FramedSigma(framed, host(), {
        settings: { allowInvalidContainer: true },
      });
      expect(setBox).toHaveBeenCalledTimes(1);
      expect(renderer.getCustomBBox()).toEqual(bbox);
      renderer.refresh();
      expect(setBox).toHaveBeenCalledTimes(1);
      renderer.kill();
      // It was used up: a second renderer of the same graph starts without it.
      const again = new FramedSigma(framed, host(), { settings: { allowInvalidContainer: true } });
      expect(setBox).toHaveBeenCalledTimes(1);
      again.kill();
    } finally {
      setBox.mockRestore();
    }
  });
});

describe("label picking", () => {
  it("drops the picking pass of the label programs and keeps the one of nodes", () => {
    // Labels are drawn with a picking shader that writes nothing, which Chromium refuses on
    // every frame (labelPicking.ts); nodes and edges keep theirs, so clicks still pick them.
    const view = bigView(10);
    const live = { current: { ratioBucket: 0, props: canvasProps(view, { current: null }) } };
    const handover = handOver(view, live.current.props.positions, (graph) =>
      createRenderer(graph, host(), live),
    );
    const internals = (
      handover.renderer as unknown as {
        internals: Record<string, { pickProgram: unknown } | null>;
      }
    ).internals;
    expect(internals.labelProgram?.pickProgram).toBeNull();
    expect(internals.edgeLabelProgram?.pickProgram ?? null).toBeNull();
    const nodes = (handover.renderer as unknown as { nodeProgram: { pickProgram: unknown } })
      .nodeProgram;
    expect(nodes.pickProgram).not.toBeNull();
    handover.renderer.kill();
  });
});

describe("a killed renderer", () => {
  it("does nothing when something still holding it refreshes it or moves its camera", () => {
    // Sigma refreshes a moment after a drag ends (a timeout kill() does not clear), and the
    // camera's own listener refreshes the labels; a renderer killed in between must not throw.
    const view = bigView(10);
    const live = { current: { ratioBucket: 0, props: canvasProps(view, { current: null }) } };
    const handover = handOver(view, live.current.props.positions, (graph) =>
      createRenderer(graph, host(), live),
    );
    const renderer = handover.renderer;
    const camera = renderer.getCamera();
    const nodes = renderer.getGraph().nodes();
    renderer.kill();
    expect(renderer.refresh()).toBe(renderer);
    expect(() =>
      renderer.scheduleRefresh({ partialGraph: { nodes }, skipIndexation: true }),
    ).not.toThrow();
    expect(() => camera.setState({ ratio: 0.05 })).not.toThrow();
  });
});

describe("the camera between views", () => {
  it("keeps zoom and centre when a view with other nodes draws in a new canvas", async () => {
    // jsdom has no layout; the stage reports a size so the renderer starts.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 400,
      bottom: 300,
      width: 400,
      height: 300,
      toJSON: () => ({}),
    });
    const camera: { current: CameraState | null } = { current: null };
    const handle = createRef<CanvasHandle>();
    const first = render(<SigmaCanvas {...canvasProps(bigView(10), camera)} ref={handle} />);
    await act(async () => {
      handle.current?.zoom(2);
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    first.unmount();
    const zoomed = camera.current;
    expect(zoomed?.ratio).toBeCloseTo(0.5, 2);

    // A loaded neighbourhood: more nodes, so the panel mounts a new canvas.
    const second = render(<SigmaCanvas {...canvasProps(bigView(20), camera)} />);
    second.unmount();
    expect(camera.current?.ratio).toBeCloseTo(0.5, 2);
    expect(camera.current?.x).toBeCloseTo(zoomed?.x ?? Number.NaN, 5);
  });
});

describe("the label budget", () => {
  /** A stage of this size in px, as the browser would lay it out. */
  function sizedHost(width: number, height: number): HTMLElement {
    const element = host();
    Object.defineProperty(element, "offsetWidth", { configurable: true, value: width });
    Object.defineProperty(element, "offsetHeight", { configurable: true, value: height });
    return element;
  }

  function shownLabels(renderer: InstanceType<typeof SigmaClass>): number {
    return renderer
      .getGraph()
      .nodes()
      .filter((key) => {
        const data = renderer.getNodeDisplayData(key);
        return data !== undefined && data.labelVisibility !== "hidden";
      }).length;
  }

  it("shows a small panel no more labels than its budget from the first drawing, without zoom", () => {
    vi.useFakeTimers();
    try {
      const view = bigView(10);
      const live: { current: LiveProps } = {
        current: { ratioBucket: 0, props: canvasProps(view, { current: null }) },
      };
      const handover = handOver(view, live.current.props.positions, (graph) =>
        createRenderer(graph, sizedHost(320, 160), live),
      );
      const budget = labelBudgetFor(320, 160);
      expect(budget).toBeLessThan(LABEL_BUDGET);
      expect(live.current.budget).toBe(budget);
      const first = shownLabels(handover.renderer);
      expect(first).toBeGreaterThan(0);
      expect(first).toBeLessThanOrEqual(budget);
      // Still within it once the drawing has settled.
      vi.advanceTimersByTime(1_000);
      expect(shownLabels(handover.renderer)).toBeLessThanOrEqual(budget);
      handover.renderer.kill();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("labels with room, on every frame", () => {
  /** Two labelled nodes on top of each other, one square, and a third far away. */
  function crowdedView(): GraphView {
    const set: GraphSet = {
      nodes: [
        { id: "a1", labels: ["UPS"], properties: { name: "UPS A1" } },
        { id: "a2", labels: ["UPS"], properties: { name: "UPS A2" } },
        { id: "grid", labels: ["Utility"], properties: { name: "Grid" } },
      ],
      edges: [],
      schema: { labels: ["UPS", "Utility"], edgeTypes: [], propertyKeys: {} },
    };
    const model = buildGraphModel([set], { nodeLimit: 10, caption: "" });
    return buildView(model, {
      sizes: nodeSizes(model, ""),
      widths: edgeWidths(model, ""),
      groups: Int32Array.from(model.nodes, (n) => n.label),
      cluster: false,
      open: new Set(),
      clusterCaption: (label) => label,
      unlabelled: "",
      labelShape: (label) => (label === 1 ? "square" : "circle"),
    });
  }

  it("hooks the check into the renderer's choice of labels and draws each node's shape", () => {
    const view = crowdedView();
    const live: { current: LiveProps } = {
      current: { ratioBucket: 0, props: canvasProps(view, { current: null }) },
    };
    const handover = handOver(view, Float32Array.from([0, 0, 0.1, 0, 50, 50]), (graph) => {
      const element = host();
      Object.defineProperty(element, "offsetWidth", { configurable: true, value: 400 });
      Object.defineProperty(element, "offsetHeight", { configurable: true, value: 300 });
      return createRenderer(graph, element, live);
    });
    const renderer = handover.renderer;
    renderer.refresh();
    const labels = (renderer as unknown as { labelRenderer: Record<string, unknown> })
      .labelRenderer;
    // The renderer's own method is wrapped on the instance, not on its class.
    expect(Object.hasOwn(labels, "computeDisplayedNodeLabels")).toBe(true);
    expect(renderer.getNodeDisplayData("2")?.shape).toBe("square");
    expect(renderer.getNodeDisplayData("0")?.shape).toBe("circle");

    // Labels of 40 x 14 px to the right of their node.
    const box = (_: unknown, radius: number) => ({
      minX: radius + 2,
      maxX: radius + 42,
      minY: -7,
      maxY: 7,
    });
    const blocked = collidingLabels(renderer, new Set(["0", "1", "2"]), box, {
      rank: (i) => i,
      shape: (i) => view.nodes[i]?.shape ?? "circle",
    });
    // A1 comes first; A2 lies on it, so its label is left out; the far node keeps its label
    // unless it runs out of the panel.
    expect(blocked).toContain(1);
    expect(blocked).not.toContain(0);
    // The test hook reads the frame from the renderer: every node with the shape it is drawn
    // with.
    expect(drawnFrame(renderer)?.nodes.map((n) => n.shape)).toEqual(["circle", "circle", "square"]);
    renderer.kill();
  });

  it("reads the renderer's display data in place, the same as its copy", () => {
    const view = crowdedView();
    const live: { current: LiveProps } = {
      current: { ratioBucket: 0, props: canvasProps(view, { current: null }) },
    };
    const handover = handOver(view, Float32Array.from([0, 0, 0.1, 0, 50, 50]), (graph) =>
      createRenderer(graph, host(), live),
    );
    const renderer = handover.renderer;
    renderer.refresh();
    const read = displayDataOf(renderer);
    for (const key of ["0", "1", "2"]) {
      expect(read(key)).toEqual(renderer.getNodeDisplayData(key));
      // Not a copy: the renderer's own data, read again without copying.
      expect(read(key)).toBe(read(key));
    }
    expect(read("9")).toBeUndefined();
    // A renderer without that cache (another Sigma) is read through its copies.
    const copy = { x: 1, y: 2 };
    const other = { getNodeDisplayData: (key: string) => (key === "0" ? copy : undefined) };
    const fallback = displayDataOf(other as unknown as typeof renderer);
    expect(fallback("0")).toBe(copy);
    expect(fallback("1")).toBeUndefined();
    renderer.kill();
  });

  it("writes the shown labels as a text that differs for sets of the same size and sum", () => {
    expect(keysStamp(["1", "4"])).not.toBe(keysStamp(["2", "3"]));
    expect(keysStamp(["0", "5", "9"])).not.toBe(keysStamp(["1", "4", "9"]));
    expect(keysStamp(["4", "1"])).toBe(keysStamp(["1", "4"]));
    expect(keysStamp([])).toBe(keysStamp(new Set<string>()));
  });
});

describe("the stamp of what the canvas drew", () => {
  it("counts a redraw once the frame that shows it is drawn, not when it is asked for", () => {
    const frames: (() => void)[] = [];
    const asked: unknown[] = [];
    const renderer = {
      refresh: (opts?: unknown) => {
        asked.push(opts);
        return renderer;
      },
      on: (event: string, listener: () => void) => {
        if (event === "afterRender") frames.push(listener);
        return renderer;
      },
    };
    let count = 0;
    const mark = countRedraws(renderer as unknown as Parameters<typeof countRedraws>[0], () => {
      count += 1;
    });
    const drawFrame = () => {
      for (const frame of frames) frame();
    };
    // A scheduled refresh: the reducers' output is asked for now, the labels come next frame.
    renderer.refresh({ schedule: true });
    expect(asked).toEqual([{ schedule: true }]);
    expect(count).toBe(0);
    drawFrame();
    expect(count).toBe(1);
    // Frames with nothing new leave the count.
    drawFrame();
    expect(count).toBe(1);
    // Several changes before one frame count once; a graph event marks the same way.
    renderer.refresh();
    mark();
    expect(count).toBe(1);
    drawFrame();
    expect(count).toBe(2);
  });

  it("keeps the count of a real renderer until its scheduled frame is drawn", async () => {
    const view = bigView(10);
    const live: { current: LiveProps } = {
      current: { ratioBucket: 0, props: canvasProps(view, { current: null }) },
    };
    const handover = handOver(view, seedPositions(view.nodes.length), (graph) => {
      const element = host();
      Object.defineProperty(element, "offsetWidth", { configurable: true, value: 400 });
      Object.defineProperty(element, "offsetHeight", { configurable: true, value: 300 });
      return createRenderer(graph, element, live);
    });
    const renderer = handover.renderer;
    let count = 0;
    countRedraws(renderer, () => {
      count += 1;
    });
    renderer.scheduleRefresh();
    expect(count).toBe(0);
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    expect(count).toBe(1);
    handover.cancel();
    renderer.kill();
  });

  it("changes with a node move, a visibility change, a selection, a redraw and a resize", async () => {
    let width = 400;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      () =>
        ({
          x: 0,
          y: 0,
          top: 0,
          left: 0,
          right: width,
          bottom: 300,
          width,
          height: 300,
          toJSON: () => ({}),
        }) as DOMRect,
    );
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(() => width);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(300);
    const view = bigView(10);
    const base = canvasProps(view, { current: null });
    const handle = createRef<CanvasHandle>();
    const canvas = render(<SigmaCanvas {...base} ref={handle} />);
    const settle = () =>
      act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    await settle();
    const stamps = [handle.current?.drawnStamp() ?? ""];
    const again = async (props: typeof base) => {
      canvas.rerender(<SigmaCanvas {...props} ref={handle} />);
      await settle();
      stamps.push(handle.current?.drawnStamp() ?? "");
    };
    // Nothing changed: the same stamp.
    await again(base);
    expect(stamps[1]).toBe(stamps[0]);
    // A node moves.
    const positions = Float32Array.from(base.positions);
    positions[0] = (positions[0] ?? 0) + 5;
    const moved = { ...base, positions };
    await again(moved);
    // A node is hidden.
    const visibility = allVisible(view);
    visibility.nodes[1] = 0;
    const hidden = { ...moved, visibility };
    await again(hidden);
    // A node is selected: only the reducer draws it larger, with a bold label. Its label may
    // also come into the shown set; the count of redraws changes either way.
    const selected = { ...hidden, selected: new Set([2]) };
    await again(selected);
    const redraws = (stamp: string | undefined) => stamp?.split("|")[6];
    expect(redraws(stamps[4])).not.toBe(redraws(stamps[3]));
    // Another palette: the same nodes and labels, drawn anew by the reducer only.
    await again({ ...selected, palette: { ...base.palette, text: "#222222" } });
    // The panel grows.
    width = 500;
    await act(async () => {
      window.dispatchEvent(new Event("resize"));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    stamps.push(handle.current?.drawnStamp() ?? "");
    canvas.unmount();
    vi.restoreAllMocks();
    expect(stamps[0]).not.toBe("");
    for (let i = 2; i < stamps.length; i++) expect(stamps[i]).not.toBe(stamps[i - 1]);
  });
});

describe("one drawing for changes that come together", () => {
  const { palette: light } = canvasProps(bigView(1), { current: null });
  const THEMES = {
    light,
    dark: {
      ...light,
      series: ["#dddddd"],
      dimmed: ["#222222"],
      neutral: "#cccccc",
      neutralDimmed: "#333333",
      edge: "#bbbbbb",
      edgeDimmed: "#444444",
      text: "#ffffff",
      background: "#000000",
      selection: "#111111",
    },
  };

  /** A canvas of 400 x 300 px (jsdom has no layout) and how often its renderer processed. */
  function drawnCanvas(theme: keyof typeof THEMES = "light") {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 400,
      bottom: 300,
      width: 400,
      height: 300,
      toJSON: () => ({}),
    });
    const base = {
      ...canvasProps(bigView(10), { current: null }),
      palette: THEMES[theme],
      draggable: true,
      suggested: [] as { source: number; target: number }[],
    };
    const canvas = render(<SigmaCanvas {...base} />);
    const refresh = vi.spyOn(SigmaClass.prototype, "refresh");
    return { base, canvas, refresh };
  }

  it("draws a refreshed result once, with the renderer it has", () => {
    const { base, canvas, refresh } = drawnCanvas();
    try {
      // What a refreshed result brings: every object the canvas draws from is another one.
      const view = bigView(10);
      (view.nodes[4] as { size: number }).size = 33;
      const kill = vi.spyOn(SigmaClass.prototype, "kill");
      canvas.rerender(
        <SigmaCanvas
          {...base}
          view={view}
          positions={seedPositions(view.nodes.length)}
          visibility={allVisible(view)}
          ranks={labelRanks(view)}
          selected={new Set()}
          neighbours={new Set()}
          suggested={[]}
        />,
      );
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(kill).not.toHaveBeenCalled();
      const renderer = refresh.mock.contexts[0] as InstanceType<typeof SigmaClass>;
      expect(renderer.getGraph().getNodeAttribute("4", "size")).toBe(33);
    } finally {
      canvas.unmount();
      vi.restoreAllMocks();
    }
  });

  it.each(["light", "dark"] as const)(
    "draws a refreshed result in the %s theme as a renderer built for it does",
    (theme) => {
      // A laid out canvas: places and labels depend on its size.
      vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(400);
      vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(300);
      const { base, canvas, refresh } = drawnCanvas(theme === "light" ? "dark" : "light");
      try {
        const view = bigView(10);
        Object.assign(view.nodes[4] as object, { size: 33, caption: "Renamed" });
        Object.assign(view.edges[2] as object, { width: 7 });
        const positions = seedPositions(view.nodes.length);
        positions.set([...positions.slice(2, 4), ...positions.slice(0, 2)]);
        const next = {
          ...base,
          view,
          positions,
          palette: THEMES[theme],
          visibility: allVisible(view),
          ranks: labelRanks(view),
          selected: new Set([4]),
          neighbours: new Set([5]),
          selectedEdges: new Set([2]),
        };
        const copy = <T extends object>(data: T | undefined): T => {
          if (data === undefined) throw new Error("not drawn");
          return { ...data };
        };
        const drawn = (renderer: InstanceType<typeof SigmaClass>) => {
          const graph = renderer.getGraph();
          return {
            nodes: graph.mapNodes((key) => copy(renderer.getNodeDisplayData(key))),
            edges: graph.mapEdges((key) => copy(renderer.getEdgeDisplayData(key))),
          };
        };
        const newest = () => refresh.mock.contexts.at(-1) as InstanceType<typeof SigmaClass>;
        const kill = vi.spyOn(SigmaClass.prototype, "kill");
        canvas.rerender(<SigmaCanvas {...next} />);
        const kept = newest();
        const shown = drawn(kept);
        expect(kill).not.toHaveBeenCalled();
        const fresh = render(<SigmaCanvas {...next} camera={{ current: null }} />);
        expect(newest()).not.toBe(kept);
        expect(shown).toEqual(drawn(newest()));
        fresh.unmount();
        // What differs from the result and the theme before is really there.
        expect(shown.nodes[4]).toMatchObject({ label: "Renamed" });
        expect(shown.nodes[4]?.size).toBeGreaterThan(shown.nodes[6]?.size ?? 0);
        expect(shown.nodes[4]?.color).toBe(THEMES[theme].series[0]);
        expect(shown.nodes[6]?.color).toBe(THEMES[theme].dimmed[0]);
        expect(shown.edges[2]?.size).toBeGreaterThan(shown.edges[3]?.size ?? 0);
      } finally {
        canvas.unmount();
        vi.restoreAllMocks();
      }
    },
  );

  it("builds another renderer for other edges and draws that result once, too", () => {
    const { base, canvas, refresh } = drawnCanvas();
    try {
      const kill = vi.spyOn(SigmaClass.prototype, "kill");
      const view = bigView(11);
      canvas.rerender(
        <SigmaCanvas
          {...base}
          view={view}
          visibility={allVisible(view)}
          ranks={labelRanks(view)}
          selected={new Set()}
        />,
      );
      expect(kill).toHaveBeenCalledTimes(1);
      expect(refresh).toHaveBeenCalledTimes(1);
    } finally {
      canvas.unmount();
      vi.restoreAllMocks();
    }
  });

  it("draws the same view once when a selection, a filter and the theme change together", () => {
    const { base, canvas, refresh } = drawnCanvas();
    try {
      const visibility = allVisible(base.view);
      visibility.nodes[1] = 0;
      canvas.rerender(
        <SigmaCanvas
          {...base}
          visibility={visibility}
          selected={new Set([2])}
          neighbours={new Set([3])}
          palette={{ ...base.palette, text: "#222222" }}
        />,
      );
      expect(refresh).toHaveBeenCalledTimes(1);
    } finally {
      canvas.unmount();
      vi.restoreAllMocks();
    }
  });

  it("leaves the drawing alone while an answer is open and nothing about it changes", async () => {
    const { base, canvas, refresh } = drawnCanvas();
    canvas.unmount();
    const paths = [
      { nodes: ["n0", "n1"], edges: ["e0"] },
      { nodes: ["n1", "n8"], edges: ["e1"] },
    ];
    vi.stubGlobal("fetch", () =>
      Promise.resolve(Response.json({ results: [{ id: "path", ranIn: "server", paths }] })),
    );
    const model = bigModel(10);
    const view = bigView(10, model);
    const same = { ...base, view, visibility: allVisible(view), ranks: labelRanks(view) };
    const panel = render(<Answered title="Kunden" model={model} canvas={same} />);
    try {
      refresh.mockClear();
      fireEvent.click(screen.getByRole("button", { name: "Ask" }));
      // The answer is on the page before the effect that draws its path has run.
      await waitFor(() => {
        expect(screen.getByTestId("strong").textContent).toBe("0");
        expect(refresh).toHaveBeenCalled();
      });
      refresh.mockClear();
      panel.rerender(<Answered title="Kundinnen" model={model} canvas={same} />);
      expect(screen.getByRole("region", { name: "Kundinnen" })).toBeTruthy();
      expect(refresh).not.toHaveBeenCalled();
      // Another path of the answer is another drawing.
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByTestId("strong").textContent).toBe("1");
      expect(refresh).toHaveBeenCalledTimes(1);
    } finally {
      panel.unmount();
      vi.restoreAllMocks();
    }
  });

  it("does not process the graph when only the tool or the motion changes", () => {
    const { base, canvas, refresh } = drawnCanvas();
    try {
      canvas.rerender(<SigmaCanvas {...base} tool="rect" reducedMotion={false} restEdges={true} />);
      expect(refresh).not.toHaveBeenCalled();
    } finally {
      canvas.unmount();
      vi.restoreAllMocks();
    }
  });

  it("draws at once for a picture of the panel, without evaluating the graph again", () => {
    const { base, canvas } = drawnCanvas();
    try {
      type Own = Record<"addNode" | "addEdge" | "render", () => unknown>;
      const own = SigmaClass.prototype as unknown as Own;
      const nodes = vi.spyOn(own, "addNode");
      const edges = vi.spyOn(own, "addEdge");
      const draws = vi.spyOn(own, "render");
      const drawing = canvas.container.querySelector(`[${IMAGE_REDRAW_ATTRIBUTE}]`);
      drawing?.dispatchEvent(new Event(IMAGE_REDRAW));
      expect(draws).toHaveBeenCalledTimes(1);
      expect(nodes.mock.calls.length).toBeLessThanOrEqual(1);
      expect(edges).not.toHaveBeenCalled();
      // A change that still waits for its frame is in the picture, too.
      const renderer = draws.mock.contexts[0] as InstanceType<typeof SigmaClass>;
      renderer.refresh({ schedule: true });
      nodes.mockClear();
      const processed = vi.fn();
      renderer.on("afterProcess", processed);
      drawing?.dispatchEvent(new Event(IMAGE_REDRAW));
      expect(draws).toHaveBeenCalledTimes(2);
      expect(processed).toHaveBeenCalledTimes(1);
      expect(renderer.getGraph().order).toBe(base.view.nodes.length);
    } finally {
      canvas.unmount();
      vi.restoreAllMocks();
    }
  });

  it("draws a new graph once, its labels checked for room from that first drawing on", async () => {
    const { base, canvas } = drawnCanvas();
    canvas.unmount();
    const draw = vi.spyOn(SigmaClass.prototype as unknown as { render: () => unknown }, "render");
    const frame = vi.fn();
    const again = render(<SigmaCanvas {...base} onFrame={frame} />);
    try {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
      });
      expect(draw).toHaveBeenCalledTimes(1);
      const renderer = draw.mock.contexts[0] as { labelRenderer: object };
      expect(Object.hasOwn(renderer.labelRenderer, "computeDisplayedNodeLabels")).toBe(true);
      // What follows the frames hears of it.
      expect(frame).toHaveBeenCalled();
    } finally {
      again.unmount();
      vi.restoreAllMocks();
    }
  });

  it("merges redraws: everything wins, else the nodes and edges of both", () => {
    const nodes = { partialGraph: { nodes: ["1", "2"] }, skipIndexation: true, schedule: true };
    const more = { partialGraph: { nodes: ["2", "3"], edges: ["e1"] }, skipIndexation: false };
    expect(mergeRedraws(null, nodes)).toBe(nodes);
    expect(mergeRedraws(nodes, more)).toEqual({
      schedule: false,
      skipIndexation: false,
      partialGraph: { nodes: ["1", "2", "3"], edges: ["e1"] },
    });
    expect(mergeRedraws(nodes, { skipIndexation: true, schedule: true })).toEqual({
      schedule: true,
    });
  });
});

describe("moving the picture", () => {
  const twoFrames = async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  };

  /** A renderer of 2,000 nodes, how many it evaluates from now on and how often it draws. */
  function moved() {
    const view = bigView(10);
    const live: { current: LiveProps } = {
      current: { ratioBucket: 0, props: canvasProps(view, { current: null }) },
    };
    const handover = handOver(view, live.current.props.positions, (graph) =>
      createRenderer(graph, host(), live),
    );
    const renderer = handover.renderer;
    type Own = Record<"addNode" | "addEdge" | "render", () => unknown>;
    const own = SigmaClass.prototype as unknown as Own;
    const nodes = vi.spyOn(own, "addNode");
    const edges = vi.spyOn(own, "addEdge");
    const draws = vi.spyOn(own, "render");
    return { renderer, nodes, edges, draws, view };
  }

  it("does not evaluate the graph again when the pointer rests on a node or a pan begins", async () => {
    const { renderer, nodes, edges, draws } = moved();
    try {
      await twoFrames();
      nodes.mockClear();
      edges.mockClear();
      draws.mockClear();
      renderer.setNodeState("3", { isHovered: true });
      await twoFrames();
      renderer.setGraphState({ isPanning: true });
      await twoFrames();
      expect(draws).toHaveBeenCalled();
      expect(nodes).not.toHaveBeenCalled();
      expect(edges).not.toHaveBeenCalled();
    } finally {
      renderer.kill();
      vi.restoreAllMocks();
    }
  });

  it("brings back edges and labels after a drag with a drawing alone", async () => {
    const { renderer, nodes, edges, draws } = moved();
    try {
      await twoFrames();
      const captor = renderer.getMouseCaptor() as unknown as {
        isMouseDown: boolean;
        draggedEvents: number;
        handleUp(event: MouseEvent): void;
      };
      captor.isMouseDown = true;
      captor.draggedEvents = 5;
      nodes.mockClear();
      edges.mockClear();
      draws.mockClear();
      captor.handleUp(new MouseEvent("pointerup"));
      await twoFrames();
      expect(captor.draggedEvents).toBe(0);
      expect(draws).toHaveBeenCalled();
      // One node, for the labels to be laid out anew; no edge.
      expect(nodes.mock.calls.length).toBeLessThanOrEqual(1);
      expect(edges).not.toHaveBeenCalled();
    } finally {
      renderer.kill();
      vi.restoreAllMocks();
    }
  });

  it("draws a graph that changed as a drag ended, with everything processed", async () => {
    const { renderer, nodes, view } = moved();
    try {
      await twoFrames();
      const captor = renderer.getMouseCaptor() as unknown as {
        isMouseDown: boolean;
        draggedEvents: number;
        handleUp(event: MouseEvent): void;
      };
      captor.isMouseDown = true;
      captor.draggedEvents = 5;
      captor.handleUp(new MouseEvent("pointerup"));
      nodes.mockClear();
      const processed = vi.fn();
      renderer.on("afterProcess", processed);
      renderer.refresh({ schedule: true });
      await twoFrames();
      expect(captor.draggedEvents).toBe(0);
      expect(nodes).toHaveBeenCalledTimes(view.nodes.length);
      expect(processed).toHaveBeenCalledTimes(1);
    } finally {
      renderer.kill();
      vi.restoreAllMocks();
    }
  });

  it("evaluates everything when the renderer does not say what is pending", () => {
    const { renderer, nodes, edges, draws, view } = moved();
    try {
      // As in a Sigma that has renamed its private field.
      Object.defineProperty(renderer, "pendingProcess", { get: () => undefined, set: () => {} });
      renderer.drawAgain(false);
      expect(nodes).toHaveBeenCalledTimes(view.nodes.length);
      expect(edges).toHaveBeenCalledTimes(view.edges.length);
      expect(draws).toHaveBeenCalledTimes(1);
    } finally {
      renderer.kill();
      vi.restoreAllMocks();
    }
  });

  it("processes every node and edge again when a lost WebGL context comes back", async () => {
    const { renderer, nodes, edges, draws, view } = moved();
    try {
      await twoFrames();
      const canvas = renderer.getContainer().querySelector("canvas.sigma-stage");
      if (canvas === null) throw new Error("no canvas");
      canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
      await twoFrames();
      nodes.mockClear();
      edges.mockClear();
      draws.mockClear();
      const processed = vi.fn();
      renderer.on("afterProcess", processed);
      canvas.dispatchEvent(new Event("webglcontextrestored"));
      await twoFrames();
      // The new programs' buffers are empty until then.
      expect(processed).toHaveBeenCalledTimes(1);
      expect(nodes).toHaveBeenCalledTimes(view.nodes.length);
      expect(edges).toHaveBeenCalledTimes(view.edges.length);
      expect(draws).toHaveBeenCalled();
    } finally {
      renderer.kill();
      vi.restoreAllMocks();
    }
  });

  it("shows the labels of where a zoom ended, also within one zoom level", async () => {
    const { renderer, view } = moved();
    try {
      await twoFrames();
      const shown = () =>
        view.nodes.filter(
          (_, i) => renderer.getNodeDisplayData(String(i))?.labelVisibility !== "hidden",
        ).length;
      const before = shown();
      // Closer by less than half a level: more labels fit the budget.
      await renderer.getCamera().animate({ ratio: 0.9 }, { duration: 0 });
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(shown()).toBeGreaterThan(before);
    } finally {
      renderer.kill();
      vi.restoreAllMocks();
    }
  });
});
