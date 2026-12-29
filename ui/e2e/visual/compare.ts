import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { readPng } from "../support/png";
import { around, marked, strongPixels } from "../support/strongPixels";
import { expect, test } from "../support/test";
import { baselineDir } from "./baselines";
import { STRONG } from "./variants";

/**
 * A picture against its baseline, in two checks (docs/process.md, "Threshold"): Playwright's
 * comparison, strict but blind for what it takes for the smoothing of an edge, and behind it a
 * count of the strong differences with nothing left out (STRONG in variants.ts). Both are soft,
 * so a test reports every picture that differs. `npm run visual:update` writes the pictures that
 * either check finds: Playwright writes its own, and what only the count finds is written here.
 */
export async function expectPicture(
  target: Page | Locator,
  name: string[],
  mask: Locator[] = [],
): Promise<void> {
  const before = test.info().errors.length;
  await expect.soft(target).toHaveScreenshot(name, { mask });
  if (test.info().errors.length > before) {
    return;
  }
  const scale = test.info().project.use.deviceScaleFactor === 2 ? "device" : "css";
  const taken = await target.screenshot({ animations: "disabled", caret: "hide", scale, mask });
  await expectNoStrong(taken, name);
}

/** The same two checks for a picture taken earlier (the setup steps). */
export async function expectTaken(taken: Buffer, name: string[]): Promise<void> {
  const before = test.info().errors.length;
  expect.soft(taken).toMatchSnapshot(name);
  if (test.info().errors.length === before) {
    await expectNoStrong(taken, name);
  }
}

async function expectNoStrong(taken: Buffer, name: string[]): Promise<void> {
  const baseline = join(baselineDir(), ...name);
  const file = readFileSync(baseline);
  if (file.equals(taken)) {
    return;
  }
  const expected = readPng(file);
  const strong = strongPixels(expected, readPng(taken), STRONG.threshold);
  if (strong.length <= STRONG.maxPixels) {
    return;
  }
  if (test.info().config.updateSnapshots !== "none") {
    writeFileSync(baseline, taken);
    return;
  }
  // Named as Playwright names its own, so the summary of the run (summary.ts) shows them too.
  const base = basename(name.at(-1) ?? "picture", ".png");
  const pictures = { expected: file, actual: taken, diff: marked(expected, strong) };
  for (const [kind, picture] of Object.entries(pictures)) {
    const path = test.info().outputPath(`${base}-strong-${kind}.png`);
    writeFileSync(path, picture);
    await test.info().attach(`${base}-${kind}.png`, { path, contentType: "image/png" });
  }
  const where = around(strong, expected.width);
  expect
    .soft(
      strong.length,
      `${name.join("/")}: pixels that differ strongly, edges and lines included (${where})`,
    )
    .toBeLessThanOrEqual(STRONG.maxPixels);
}
