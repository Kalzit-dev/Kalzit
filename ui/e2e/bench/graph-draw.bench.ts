import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type CDPSession, expect, type Page, test } from "@playwright/test";
import type { Cost, Phase } from "./draw/main";

/**
 * How long drawing a graph holds the page (bench/draw/): the longest single task, the time tasks
 * took beyond 50 ms each, the time to the first picture, the time in the page's own scripts and
 * how long a click next to the graph waited meanwhile, for a small, a middle and a large
 * graph. Each sample a fresh page that gets a first result, the same one again (an auto
 * refresh), one with nodes sized and colored by a number (an algorithm step), then a click on a
 * node, a pan and a picture of the panel. Printed with the smallest and largest sample and written to
 * `.output/bench/graph-draw.json`; not part of tools/bench/baseline.json.
 *
 * `KALZIT_BENCH_PROFILE=1` samples the processor instead, one page per size, and prints the
 * functions that took the most: alone, and with what they called. The profiles go to
 * `.output/bench/` as `.cpuprofile`, which the browser's performance panel opens.
 */

const SIZES = [
  { name: "small", nodes: 150, edges: 300 },
  // The largest graph the panel draws node by node on its own (AUTO_CLUSTER_NODES).
  { name: "middle", nodes: 2_000, edges: 6_000 },
  { name: "large", nodes: 20_000, edges: 60_000 },
] as const;
const PHASES = ["first", "refresh", "result"] as const satisfies readonly Phase[];
const SAMPLES = Math.max(1, Number(process.env.KALZIT_BENCH_SAMPLES ?? "") || 5);
const PROFILE = process.env.KALZIT_BENCH_PROFILE === "1";
const OUTPUT = process.env.KALZIT_E2E_OUTPUT || join(import.meta.dirname, "..", ".output");
const FOLDER = join(OUTPUT, "bench");

type Step = Phase | "select" | "pan" | "picture";
/** What the page measured, and the time in its scripts, in ms (drawing in software is not in it). */
type Measured = Cost & { script: number };

const results: Record<string, Record<string, number[]>> = {};

function spread(values: readonly number[]): string {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted[Math.floor(sorted.length / 2)] ?? 0;
  return `${Math.round(middle)} (${Math.round(sorted[0] ?? 0)}-${Math.round(sorted.at(-1) ?? 0)})`;
}

/** One page through every step; `around` runs each step (a profile records it). */
async function walk(
  page: Page,
  size: (typeof SIZES)[number],
  around: (step: Step, run: () => Promise<Cost>) => Promise<Measured>,
): Promise<Record<Step, Measured>> {
  await page.goto(`/draw/index.html?nodes=${size.nodes}&edges=${size.edges}`);
  await page.waitForFunction(() => window.drawBench?.ready === true, undefined, {
    timeout: 60_000,
  });
  const costs = {} as Record<Step, Measured>;
  for (const phase of PHASES) {
    costs[phase] = await around(phase, async () => {
      let drawing = true;
      const cost = page
        .evaluate((name) => window.drawBench.run(name), phase)
        .finally(() => {
          drawing = false;
        });
      // Clicks beside the graph, one as soon as the page took the last.
      while (drawing) {
        await page.mouse.click(4, 4);
        await new Promise((done) => setTimeout(done, 40));
      }
      return cost;
    });
  }
  const at = await page.evaluate(() => {
    const canvas = document.querySelector(".graph__canvas") as HTMLElement & {
      kalzitNodePosition?: (caption: string) => { x: number; y: number } | null;
    };
    return canvas.kalzitNodePosition?.("Result 3") ?? null;
  });
  if (at === null) throw new Error("the first node is not drawn");
  costs.select = await around("select", async () => {
    const watched = page.evaluate(() => window.drawBench.watch());
    await page.mouse.click(at.x, at.y);
    return watched;
  });
  costs.pan = await around("pan", async () => {
    const watched = page.evaluate(() => window.drawBench.watch());
    const box = await page.locator(".graph__canvas").boundingBox();
    if (box === null) throw new Error("no canvas");
    await page.mouse.move(box.x + 8, box.y + box.height - 8);
    await page.mouse.down();
    await page.mouse.move(box.x + 160, box.y + box.height - 120, { steps: 20 });
    await page.mouse.up();
    return watched;
  });
  costs.picture = await around("picture", () =>
    page.evaluate(() => window.drawBench.picture()),
  );
  return costs;
}

/** Runs a step and adds the time the page spent in scripts meanwhile. */
async function measured(session: CDPSession, run: () => Promise<Cost>): Promise<Measured> {
  const script = async () => {
    const { metrics } = await session.send("Performance.getMetrics");
    return 1_000 * (metrics.find((metric) => metric.name === "ScriptDuration")?.value ?? 0);
  };
  const before = await script();
  const cost = await run();
  return { ...cost, script: (await script()) - before };
}

interface CpuProfile {
  nodes: {
    id: number;
    callFrame: { functionName: string; url: string; lineNumber: number };
    children?: number[];
  }[];
  samples?: number[];
  timeDeltas?: number[];
}

/** The functions of a profile by their own time and by the time with what they called. */
function functionsOf(profile: CpuProfile): { busy: number; own: string[]; total: string[] } {
  const label = (node: CpuProfile["nodes"][number]) =>
    `${node.callFrame.functionName || "(anonymous)"} ${node.callFrame.url.split("/").at(-1) ?? ""}:${node.callFrame.lineNumber + 1}`;
  const byId = new Map(profile.nodes.map((node) => [node.id, node]));
  const parent = new Map<number, number>();
  for (const node of profile.nodes) {
    for (const child of node.children ?? []) parent.set(child, node.id);
  }
  const own = new Map<string, number>();
  const total = new Map<string, number>();
  let busy = 0;
  (profile.samples ?? []).forEach((id, i) => {
    const ms = (profile.timeDeltas?.[i] ?? 0) / 1_000;
    const node = byId.get(id);
    if (node === undefined || node.callFrame.functionName === "(idle)") return;
    busy += ms;
    own.set(label(node), (own.get(label(node)) ?? 0) + ms);
    const seen = new Set<string>();
    for (let at: number | undefined = id; at !== undefined; at = parent.get(at)) {
      const name = label(byId.get(at) as CpuProfile["nodes"][number]);
      if (seen.has(name)) continue;
      seen.add(name);
      total.set(name, (total.get(name) ?? 0) + ms);
    }
  });
  const top = (map: Map<string, number>, count: number) =>
    [...map]
      .sort((a, b) => b[1] - a[1])
      .slice(0, count)
      .map(
        ([name, ms]) =>
          `${ms.toFixed(0).padStart(6)} ms ${((100 * ms) / busy).toFixed(1).padStart(5)} %  ${name}`,
      );
  return { busy, own: top(own, 25), total: top(total, 60) };
}

test.use({ reducedMotion: "reduce", viewport: { width: 1280, height: 800 } });
test.describe.configure({ mode: "serial" });

for (const size of PROFILE ? [] : SIZES) {
  test(`drawing ${size.nodes} nodes and ${size.edges} edges`, async ({ browser }) => {
    for (let i = 0; i < SAMPLES; i++) {
      const page = await browser.newPage();
      try {
        const session = await page.context().newCDPSession(page);
        await session.send("Performance.enable");
        const costs = await walk(page, size, (_, run) => measured(session, run));
        for (const [step, cost] of Object.entries(costs)) {
          const id = `${size.name}/${step}`;
          const kept = results[id] ?? {};
          results[id] = kept;
          for (const [name, value] of Object.entries(cost)) {
            kept[name] = [...(kept[name] ?? []), value];
          }
        }
      } finally {
        await page.close();
      }
    }
    for (const [id, kept] of Object.entries(results).filter(([id]) => id.startsWith(size.name))) {
      expect(kept.longest).toHaveLength(SAMPLES);
      const line = Object.entries(kept).map(([name, values]) => `${name} ${spread(values)}`);
      process.stdout.write(`${id}: ${line.join(", ")}\n`);
    }
  });
}

for (const size of PROFILE ? SIZES : []) {
  test(`profile of ${size.nodes} nodes and ${size.edges} edges`, async ({ page }) => {
    mkdirSync(FOLDER, { recursive: true });
    const session: CDPSession = await page.context().newCDPSession(page);
    await session.send("Performance.enable");
    await session.send("Profiler.enable");
    await session.send("Profiler.setSamplingInterval", { interval: 250 });
    await walk(page, size, async (step, run) => {
      await session.send("Profiler.start");
      const cost = await measured(session, run);
      const { profile } = await session.send("Profiler.stop");
      writeFileSync(join(FOLDER, `${size.name}-${step}.cpuprofile`), JSON.stringify(profile));
      const { busy, own, total } = functionsOf(profile);
      process.stdout.write(
        `\n=== ${size.name}/${step}: ${JSON.stringify(cost)}, busy ${Math.round(busy)} ms\n` +
          `--- alone\n${own.join("\n")}\n--- with what they called\n${total.join("\n")}\n`,
      );
      return cost;
    });
  });
}

test.afterAll(() => {
  if (PROFILE) return;
  mkdirSync(FOLDER, { recursive: true });
  writeFileSync(join(FOLDER, "graph-draw.json"), `${JSON.stringify(results, null, 2)}\n`);
});
