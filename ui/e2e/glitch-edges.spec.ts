import type { Page } from "@playwright/test";
import {
  CLOSE_LABELS,
  type GlitchViolation,
  judgeGlitches,
  measureGlitches,
  WRAP_MAX_ITEMS,
  WRAP_MIN_WIDTH,
  WRAP_SHORT_LABEL,
} from "./support/glitch-rules";
import { expect, test } from "./support/test";

/**
 * The `edge-misaligned` measurement in the browser, on small fixed pages without the server:
 * glitch-rules.test.ts judges measured numbers, this checks the numbers the page gives.
 *
 * Two refinements keep states and pictures from moving the edge: the fill of an entry under the
 * pointer or with keyboard focus is a state (its border still counts), and a framed part inside a
 * control (a logo on its tile) is the edge one sees. Both must still catch a real step: a label
 * or a framed part 8 px off the text above it.
 *
 * No server and about two seconds: tagged @smoke, so the fast gate runs it too.
 */

const STYLE = `
  * { box-sizing: border-box; margin: 0; }
  body { font: 16px/1.5 sans-serif; padding: 40px; background: #fff; color: #111; }
  .box { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; width: 320px; }
  .ghost { border: 0; background: transparent; padding: 4px 8px; font: inherit; color: inherit; }
  .ghost:hover { background: #e4e4e4; }
  .pulled { margin-inline-start: -8px; }
  .plain { border: 0; background: transparent; padding: 0; font: inherit; display: flex; }
  .tile { display: inline-flex; padding: 4px; border: 1px solid #888; border-radius: 6px; }
  .tile svg { display: block; }
  .inset { margin-inline-start: 8px; }
`;

/** A logo: a picture a few pixels inside its framed tile. */
const MARK = `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect width="16" height="16" fill="#444"/></svg>`;

async function edges(page: Page, body: string, hover?: string): Promise<GlitchViolation[]> {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.setContent(`<!doctype html><style>${STYLE}</style><body>${body}</body>`);
  if (hover !== undefined) {
    await page.hover(hover);
  }
  const measured = await page.evaluate(measureGlitches, {
    width: 1280,
    closeLabels: CLOSE_LABELS,
    volatile: "[data-volatile]",
    wrapMinWidth: WRAP_MIN_WIDTH,
    wrapMaxItems: WRAP_MAX_ITEMS,
    wrapShortLabel: WRAP_SHORT_LABEL,
  });
  return judgeGlitches(measured).filter((one) => one.rule === "edge-misaligned");
}

test.describe("edge-misaligned in the page", () => {
  test("a hovered ghost button whose label starts 8 px right of the text still reports @smoke @glitch", async ({
    page,
  }) => {
    const found = await edges(
      page,
      `<div class="box"><p>Recent dashboards</p><button class="ghost" type="button">Open all</button></div>`,
      "button",
    );
    expect(found.map((one) => one.detail)).toEqual([
      "button.ghost starts 8 px right of the text p",
    ]);
  });

  test("a hovered button whose fill reaches past the text but whose label lines up reports nothing @smoke @glitch", async ({
    page,
  }) => {
    const found = await edges(
      page,
      `<div class="box"><p>Recent dashboards</p><button class="ghost pulled" type="button">Open all</button></div>`,
      "button",
    );
    expect(found).toEqual([]);
  });

  test("the same button with a border reports its frame even while hovered @smoke @glitch", async ({
    page,
  }) => {
    const found = await edges(
      page,
      `<div class="box"><p>Recent dashboards</p><button class="ghost pulled" style="border: 1px solid #888" type="button">Open all</button></div>`,
      "button",
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.detail).toMatch(/^button\.ghost\.pulled starts 8 px left of the text p$/);
  });

  test("a framed part 8 px inside the text's edge still reports @smoke @glitch", async ({
    page,
  }) => {
    const found = await edges(
      page,
      `<div class="box"><p>Kalzit</p><a class="plain" href="#top"><span class="tile inset">${MARK}</span></a></div>`,
    );
    expect(found.map((one) => one.detail)).toEqual(["a.plain starts 8 px right of the text p"]);
  });

  test("a framed part on the text's edge with its picture inside reports nothing @smoke @glitch", async ({
    page,
  }) => {
    const found = await edges(
      page,
      `<div class="box"><p>Kalzit</p><a class="plain" href="#top"><span class="tile">${MARK}</span></a></div>`,
    );
    expect(found).toEqual([]);
  });
});
