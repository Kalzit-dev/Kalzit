import type { Page } from "@playwright/test";
import {
  FRAME_TOLERANCE_PX,
  FRAME_WIDTHS,
  judgeAll,
  type MeasuredFrame,
  measureFrames,
} from "./support/frame-rules";
import { guardVerdict, openSweepPage, readKnown, settle } from "./support/guard-pages";
import { ratchet, ratchetMessage, type Seen } from "./support/layout-rules";
import { expect, test } from "./support/test";
import { GUARD_PAGES } from "./sweep/more-pages";
import { SWEEP_PAGES } from "./sweep/pages";

/**
 * Everything stays inside its frame (TG-2 in docs/quality/ui/test-gaps-2026-12-15.md): on every
 * page of the sweep's list, at 360, 900, 1280, 1500 and 2560 px, no element runs past the padding
 * box of its nearest ancestor that draws a frame (`box-outside-frame`, support/frame-rules.ts),
 * such as the settings search field of 0.8.8, 10 px wider than its card. A visual baseline only
 * finds changes; this finds the glitch that was in the first picture.
 *
 * A violation fails the test unless it is known (frames.known.json); a known one that is gone
 * fails it too, until its entry is removed, so the list only shrinks.
 */

const LIST = "frames.known.json";
const KNOWN = readKnown(LIST);

/** The fast gate's pages: the settings frame (both levels), Start, a dashboard. */
const SMOKE = new Set(["general settings", "account", "home", "dashboard"]);

/** Settled: two measurements, a frame apart, agree. At most this many tries, 100 ms apart. */
const SETTLE_TRIES = 20;

// On the guard server and its seed alone (support/guard-server.ts): what other specs make on the
// run's server never reaches the pages measured here.
test.use({ reducedMotion: "reduce", guardServer: true });

test("every known frame violation names a page and a width this spec checks @smoke", () => {
  const pages = new Set(SWEEP_PAGES.map((one) => one.name));
  const strays = KNOWN.filter(
    (entry) =>
      entry.rule !== "box-outside-frame" ||
      !pages.has(entry.page) ||
      !(FRAME_WIDTHS as readonly number[]).includes(entry.width),
  ).map((entry) => `${entry.page} at ${entry.width} px: ${entry.rule} ${entry.element}`);
  expect(strays, `entries in ${LIST} this spec never checks`).toEqual([]);
});

/** Measures the page once it holds still: lazy parts and fonts in, nothing moving. */
async function settledFrames(page: Page): Promise<MeasuredFrame[]> {
  let last = "";
  for (let attempt = 0; attempt < SETTLE_TRIES; attempt += 1) {
    await settle(page);
    const measured = await page.evaluate(measureFrames, FRAME_TOLERANCE_PX);
    const text = JSON.stringify(measured);
    if (text === last) {
      return measured;
    }
    last = text;
    await page.waitForTimeout(100);
  }
  throw new Error(`the page did not hold still within ${SETTLE_TRIES} measurements`);
}

for (const one of GUARD_PAGES) {
  const tag = SMOKE.has(one.name) ? " @smoke" : "";
  test(`${one.name}: inside its frames at ${FRAME_WIDTHS.join(", ")} px${tag}`, async ({
    page,
    browser,
  }) => {
    test.setTimeout(3 * 60_000);
    // Opened once and then resized, as a window is: some pages are states a second visit would
    // not reach the same way (an open dialog, an editor with a draft).
    const { opened, close, again } = await openSweepPage(page, browser, one, FRAME_WIDTHS[0]);
    const seen: Seen[] = [];
    try {
      for (const width of FRAME_WIDTHS) {
        await opened.setViewportSize({ width, height: 900 });
        if (one.perWidth === true) await again();
        for (const violation of judgeAll(await settledFrames(opened))) {
          seen.push({ page: one.name, width, where: "light", violation });
        }
      }
    } finally {
      await close();
    }
    const result = ratchet(one.name, FRAME_WIDTHS, seen, KNOWN);
    guardVerdict({
      guard: "frames",
      run: "desktop",
      page: one.name,
      widths: FRAME_WIDTHS,
      ...result,
      message: ratchetMessage(result, `e2e/${LIST}`),
    });
  });
}
