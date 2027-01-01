import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { PickerCost } from "./picker/main";

/**
 * What the live pictures of the chart picker cost over 100,000 rows with four number fields
 * (bench/picker/), against the limits of the board (ChartPicker09, frame 10): the sample 10 ms, a
 * picture 6 ms, the first picture 100 ms and all in view 300 ms after opening. The limits here
 * leave room for a slow runner; the numbers are printed and written to
 * `.output/bench/chart-picker.json`.
 */

const OUTPUT = process.env.KALZIT_E2E_OUTPUT || join(import.meta.dirname, "..", ".output");
const FOLDER = join(OUTPUT, "bench");
/** How much slower than the board's limits a shared runner may be; KALZIT_BENCH_ASSERT=1 allows nothing. */
const ROOM = process.env.KALZIT_BENCH_ASSERT === "1" ? 1 : 3;

const middle = (values: readonly number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

test("the chart picker's pictures over 100,000 rows", async ({ page }) => {
  await page.goto("/picker/index.html?rows=100000");
  await page.waitForFunction(() => window.pickerBench?.ready === true, undefined, {
    timeout: 60_000,
  });
  const cost: PickerCost = await page.evaluate(() => window.pickerBench.run());
  mkdirSync(FOLDER, { recursive: true });
  writeFileSync(join(FOLDER, "chart-picker.json"), `${JSON.stringify(cost, null, 2)}\n`);
  const slowest = Math.max(...Object.values(cost.pictures));
  process.stdout.write(
    `sample ${middle(cost.sample).toFixed(1)} ms (${cost.sample.map((v) => v.toFixed(1)).join(", ")}); ` +
      `pictures ${Object.entries(cost.pictures)
        .map(([type, took]) => `${type} ${took.toFixed(1)}`)
        .join(", ")} ms; numbers ${cost.numbers.toFixed(1)} ms\n`,
  );
  for (const [name, { first, all, live }] of Object.entries({
    suggested: cost.suggested,
    every: cost.every,
  })) {
    process.stdout.write(
      `${name}: first ${first.toFixed(0)} ms, all ${live} in view ${all.toFixed(0)} ms\n`,
    );
    expect(live).toBeGreaterThan(2);
    expect(first).toBeLessThan(100 * ROOM);
    expect(all).toBeLessThan(300 * ROOM);
  }
  expect(middle(cost.sample)).toBeLessThan(10 * ROOM);
  expect(slowest).toBeLessThan(6 * ROOM);
});
