import "../../../src/styles/index.css";
import { createRoot } from "react-dom/client";
import type { GraphSet } from "../../../src/api/generated/shapes";
import { DEFERRED_AREAS } from "../../../src/i18n/deferred";
import { loadAllLanguages, loadArea } from "../../../src/i18n/i18n";
import type { CanvasHost } from "../../../src/panels/graph/SigmaCanvas";
import { generateGraph } from "../../../src/panels/graph/test/generate";
import { PanelHostContext } from "../../../src/panels/host";
import { panelImage } from "../../../src/panels/image";
import { getPanel } from "../../../src/panels/registry";
import type { AnyPanelPlugin } from "../../../src/panels/types";

/**
 * The network panel alone with a graph of `?nodes=&edges=`, every node drawn on its own, for how
 * long drawing holds the page (graph-draw.bench.ts). `window.drawBench.run(phase)` hands the panel
 * a result and says, once the page has been quiet, what that cost:
 *
 * - `first`: the first result of the panel;
 * - `refresh`: the same graph again as new objects, as an auto refresh brings it;
 * - `result`: the same graph with nodes sized and colored by a number, as an algorithm step
 *   brings it.
 */

export type Phase = "first" | "refresh" | "result";

export interface Cost {
  /** The hand-over to the first frame that shows the new result, in ms. */
  firstPicture: number;
  /** The hand-over to the last long task's end, in ms. */
  quiet: number;
  /** The longest single task, in ms (0: none over 50 ms, which the browser does not report). */
  longest: number;
  /** What the long tasks took beyond 50 ms each, together, in ms. */
  blocking: number;
  tasks: number;
  /** WebGL drawings begun: one per renderer built. */
  renderers: number;
  /** The longest a press of the mouse waited for the page to take it, in ms (0: under 16 ms). */
  wait: number;
}

declare global {
  interface Window {
    drawBench: {
      ready: boolean;
      run(phase: Phase): Promise<Cost>;
      watch(): Promise<Cost>;
      picture(): Promise<Cost>;
    };
    __kalzitTestHooks?: boolean;
  }
}

/** The page counts as quiet after this long without a long task. */
const QUIET_MS = 1_500;

const params = new URLSearchParams(window.location.search);
const nodes = Number(params.get("nodes") ?? "2000");
const edges = Number(params.get("edges") ?? "6000");
document.documentElement.dataset.theme = "light";
window.__kalzitTestHooks = true;

const contexts = new WeakSet<object>();
let renderers = 0;
const getContext = HTMLCanvasElement.prototype.getContext as (
  this: HTMLCanvasElement,
  ...args: unknown[]
) => RenderingContext | null;
HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
  const context = getContext.apply(this, args);
  if (args[0] === "webgl2" && context !== null && !contexts.has(context)) {
    contexts.add(context);
    renderers += 1;
  }
  return context;
} as typeof HTMLCanvasElement.prototype.getContext;

const longTasks: { start: number; duration: number }[] = [];
new PerformanceObserver((list) => {
  for (const entry of list.getEntries()) {
    longTasks.push({ start: entry.startTime, duration: entry.duration });
  }
}).observe({ type: "longtask", buffered: true });

const presses: { start: number; wait: number }[] = [];
new PerformanceObserver((list) => {
  for (const entry of list.getEntries() as PerformanceEventTiming[]) {
    if (entry.name !== "pointerdown") continue;
    presses.push({ start: entry.startTime, wait: entry.processingStart - entry.startTime });
  }
}).observe({ type: "event", buffered: true, durationThreshold: 16 } as PerformanceObserverInit);

await loadAllLanguages();
await Promise.all(DEFERRED_AREAS.map(loadArea));
await import("../../../src/panels/graph/GraphPanels");
// The renderer's code is there: what is measured is drawing, not loading.
await import("../../../src/panels/graph/SigmaCanvas");

const plugin = getPanel("network") as AnyPanelPlugin;
const container = document.getElementById("root") as HTMLElement;
container.style.cssText = "width: 1200px; height: 720px; padding: 16px; box-sizing: border-box";
const root = createRoot(container);

/** The graph as new objects, its first node named after the hand-over it came with. */
function result(name: string): GraphSet {
  const set = generateGraph(nodes, edges);
  const first = set.nodes[0];
  if (first !== undefined) first.properties.name = name;
  return set;
}

function draw(set: GraphSet, more: Record<string, unknown>): void {
  root.render(
    <PanelHostContext value={{}}>
      <plugin.Panel
        frames={[]}
        graphs={[{ refId: "A", datasourceId: "bench", graph: set }]}
        options={plugin.options({ nodeLimit: 20_000, cluster: "off", ...more })}
        timeRange={{ from: 0, to: 1 }}
        title="Benchmark"
      />
    </PanelHostContext>,
  );
}

const frame = () => new Promise<number>((done) => requestAnimationFrame(done));
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const settling = () => document.querySelector(".graph__overlay-note") !== null;

async function costSince(started: number, firstPicture: number, before: number): Promise<Cost> {
  const mine = () => longTasks.filter((task) => task.start + task.duration > started);
  const lastEnd = () => Math.max(started, ...mine().map((task) => task.start + task.duration));
  while (settling() || performance.now() - Math.max(lastEnd(), started + firstPicture) < QUIET_MS) {
    await pause(100);
  }
  const tasks = mine();
  return {
    firstPicture,
    quiet: lastEnd() - started,
    longest: Math.max(0, ...tasks.map((task) => task.duration)),
    blocking: tasks.reduce((sum, task) => sum + task.duration - 50, 0),
    tasks: tasks.length,
    renderers: renderers - before,
    wait: Math.max(0, ...presses.filter((p) => p.start > started).map((p) => p.wait)),
  };
}

let handOvers = 0;
window.drawBench = {
  ready: true,
  async run(phase) {
    handOvers += 1;
    const name = `Result ${handOvers}`;
    const set = result(name);
    await pause(200);
    const before = renderers;
    const started = performance.now();
    draw(
      set,
      phase === "result" ? { sizeBy: "score", colorBy: "property", colorProperty: "score" } : {},
    );
    const drawn = () =>
      document.querySelector<CanvasHost>(".graph__canvas")?.kalzitNodePosition?.(name) ?? null;
    while (drawn() === null) await frame();
    await frame();
    return costSince(started, performance.now() - started, before);
  },
  /** What the page does from now on (a click, a drag the test makes) costs. */
  watch() {
    return costSince(performance.now(), 0, renderers);
  },
  /** Saves the panel as a picture, as its menu does; `firstPicture` is the time until it is there. */
  async picture() {
    const before = renderers;
    const started = performance.now();
    const image = await panelImage(container);
    if (image.size < 5_000) throw new Error("an empty picture");
    return costSince(started, performance.now() - started, before);
  },
};
