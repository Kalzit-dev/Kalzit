import "../../../src/styles/index.css";
import { createRoot } from "react-dom/client";
import type { Frame } from "../../../src/api/generated/shapes";
import { DEFERRED_AREAS } from "../../../src/i18n/deferred";
import { loadAllLanguages, loadArea } from "../../../src/i18n/i18n";
import { EMPTY_FIELD_CONFIG } from "../../../src/panels/fieldConfig/fieldConfig";
import { ChartPicker } from "../../../src/panels/picker/ChartPicker";
import { ENTRIES } from "../../../src/panels/picker/entries";
import { factsOf, type PickerResult } from "../../../src/panels/picker/facts";
import { unfitReason } from "../../../src/panels/picker/needs";
import { sampleOf } from "../../../src/panels/picker/sample";
import { getPanel } from "../../../src/panels/registry";

/**
 * The chart picker alone over a result of `?rows=` rows with four number fields, for what its
 * pictures cost (chart-picker.bench.ts): the sample, each picture, and how long after opening the
 * first and the last picture in view are there.
 */

export interface PickerCost {
  /** Taking the sample, ms, each from a result of its own. */
  sample: number[];
  /** The longest time one type's picture took of several, ms, by type. */
  pictures: Record<string, number>;
  /** Reducing every row to the numbers of stat, gauge and bar gauge, once per result, ms. */
  numbers: number;
  /** From opening to the first and to the last live picture in view, ms. */
  suggested: Shown;
  /** The same from choosing "All types". */
  every: Shown;
}

export interface Shown {
  first: number;
  all: number;
  live: number;
}

declare global {
  interface Window {
    pickerBench: { ready: boolean; run: () => Promise<PickerCost> };
  }
}

const rows = Number(new URLSearchParams(window.location.search).get("rows") ?? "100000");
const START = Date.UTC(2026, 11, 1);
const RANGE = { from: START, to: START + rows * 1000 };

function resultOf(): PickerResult {
  const frame: Frame = {
    fields: [
      {
        name: "time",
        type: "time",
        values: Array.from({ length: rows }, (_, i) => START + i * 1000),
      },
      ...[1, 2, 3, 4].map((n) => ({
        name: `value ${n}`,
        type: "number" as const,
        values: Array.from({ length: rows }, (_, i) => Math.sin(i / 700 + n) * 50 + (i % 13)),
      })),
    ],
  };
  return { frames: [{ name: "A", frame }], documents: [], graphs: [], traces: [] };
}

const context = {
  range: RANGE,
  config: EMPTY_FIELD_CONFIG,
  dateLocale: "en-US",
  timeZone: "UTC",
};

function timed<T>(run: () => T): { took: number; value: T } {
  const start = performance.now();
  const value = run();
  return { took: performance.now() - start, value };
}

/** How long after `act` the live pictures in view are there. */
async function shown(act: () => void): Promise<Shown> {
  const start = performance.now();
  act();
  let [first, all, live] = [0, 0, 0];
  while (performance.now() - start < 1500) {
    await new Promise((done) => requestAnimationFrame(done));
    const count = document.querySelectorAll("[data-live]").length;
    if (count > live) {
      all = performance.now() - start;
      if (live === 0) first = all;
      live = count;
    }
  }
  return { first, all, live };
}

async function run(): Promise<PickerCost> {
  const sample = Array.from({ length: 5 }, () => {
    const result = resultOf();
    return timed(() => sampleOf(result, context)).took;
  });
  const result = resultOf();
  const facts = factsOf(result, []);
  const taken = sampleOf(result, context);
  const numbers = timed(() => taken.reduced("last")).took;
  const pictures: Record<string, number> = {};
  for (const entry of ENTRIES) {
    const { mini } = entry;
    if (mini === undefined || unfitReason(entry.needs, facts) !== null) continue;
    const options: unknown = getPanel(entry.type)?.options({});
    const input = { sample: taken, options, config: EMPTY_FIELD_CONFIG };
    pictures[entry.type] = Math.max(
      ...Array.from({ length: 5 }, () => timed(() => mini(input)).took),
    );
  }
  const root = document.getElementById("root");
  if (root === null) throw new Error("no root");
  const none = () => undefined;
  const suggested = await shown(() =>
    createRoot(root).render(
      <ChartPicker
        value="timeseries"
        options={{}}
        fieldConfig={{}}
        result={result}
        shapes={["frame"]}
        range={RANGE}
        loading={false}
        failed={false}
        updatedAt={START}
        onChange={none}
        onAddStep={none}
        onClose={none}
        phone={false}
      />,
    ),
  );
  const every = await shown(() =>
    [...document.querySelectorAll("button")]
      .find((one) => one.textContent === "All types")
      ?.click(),
  );
  return { sample, numbers, pictures, suggested, every };
}

window.pickerBench = { ready: false, run };
await loadAllLanguages();
await Promise.all(DEFERRED_AREAS.map((area) => loadArea(area)));
window.pickerBench.ready = true;
