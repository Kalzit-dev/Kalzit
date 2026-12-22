import type { Page } from "@playwright/test";
import {
  FOCUSABLE,
  judgeAll,
  type MeasuredRing,
  measureFocusRings,
  RING_WIDTHS,
  type RingState,
} from "./support/frame-rules";
import { openSweepPage, readKnown, settle } from "./support/guard-pages";
import { ratchet, ratchetMessage, type Seen } from "./support/layout-rules";
import { expect, test } from "./support/test";
import { SWEEP_PAGES } from "./sweep/pages";

/**
 * The focus ring stays whole (TG-1 in docs/quality/ui/test-gaps-2026-12-15.md): on every page of
 * the sweep's list, at 1280 and 1500 px, the ring of a focused element is not cut by a list or
 * panel that clips (`ring-clipped`, support/frame-rules.ts). The ring shows in three ways, and
 * each is checked: Tab through the page; a click on the entry of the current page (the sidebar,
 * the settings section list), then ArrowDown, as one scrolls a section right after opening it
 * (the way the cut ring of 0.8.8 showed); and `element.focus()` on every focusable element after
 * a key press, which also reaches the entries a list takes out of the tab order (roving focus).
 *
 * A violation fails the test unless it is known (focus-rings.known.json); a known one that is
 * gone fails it too, until its entry is removed, so the list only shrinks.
 */

const LIST = "focus-rings.known.json";
const KNOWN = readKnown(LIST);

/** The fast gate's pages: the settings frame (both levels), the sidebar, a dashboard header. */
const SMOKE = new Set(["general settings", "account", "home", "dashboard"]);

/** Tab stops per page and width: enough for the header, the navigation and the first content. */
const MAX_TABS = 80;
/** Elements focused one by one per page and width. */
const MAX_FOCUS = 400;
/** Entries of the current page clicked per page and width (sidebar, section list, tabs). */
const MAX_CURRENT = 4;
/** How long a click on such an entry may wait for it to take clicks. */
const CLICK_MS = 3_000;

// On the guard server and its seed alone (support/guard-server.ts): what other specs make on the
// run's server never reaches the pages measured here.
test.use({ reducedMotion: "reduce", guardServer: true });

test("every known ring violation names a page and a width this spec checks @smoke", () => {
  const pages = new Set(SWEEP_PAGES.map((one) => one.name));
  const strays = KNOWN.filter(
    (entry) =>
      entry.rule !== "ring-clipped" ||
      !pages.has(entry.page) ||
      !(RING_WIDTHS as readonly number[]).includes(entry.width),
  ).map((entry) => `${entry.page} at ${entry.width} px: ${entry.rule} ${entry.element}`);
  expect(strays, `entries in ${LIST} this spec never checks`).toEqual([]);
});

/** Whether the element with focus is one this walk has met before (Tab came round). */
function cameRound(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const store = window as unknown as { __ringSeen?: WeakSet<Element> };
    store.__ringSeen ??= new WeakSet();
    const active = document.activeElement;
    if (active === null || active === document.body) {
      return false;
    }
    const again = store.__ringSeen.has(active);
    store.__ringSeen.add(active);
    return again;
  });
}

async function viaTab(page: Page): Promise<MeasuredRing[]> {
  const rings: MeasuredRing[] = [];
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    delete (window as unknown as { __ringSeen?: unknown }).__ringSeen;
  });
  for (let stop = 0; stop < MAX_TABS; stop += 1) {
    await page.keyboard.press("Tab");
    if (await cameRound(page)) {
      break;
    }
    rings.push(...(await page.evaluate(measureFocusRings, { focus: null, max: 1 })));
  }
  return rings;
}

async function viaClick(page: Page, path: string): Promise<MeasuredRing[]> {
  const rings: MeasuredRing[] = [];
  const current = page.locator('[aria-current="page"]:visible');
  const count = Math.min(await current.count(), MAX_CURRENT);
  // The page's title, to know it is shown again after a step back (below).
  const title = page.getByRole("heading", { level: 1 }).first();
  const text = (await title.isVisible()) ? await title.textContent() : null;
  const name = text?.trim() || null;
  for (let index = 0; index < count; index += 1) {
    const entry = current.nth(index);
    if (!(await entry.isVisible())) {
      continue;
    }
    // An entry under an open dialog takes no click, from a person either.
    if (
      !(await entry.click({ timeout: CLICK_MS }).then(
        () => true,
        () => false,
      ))
    ) {
      continue;
    }
    await page.keyboard.press("ArrowDown");
    await settle(page);
    rings.push(...(await page.evaluate(measureFocusRings, { focus: null, max: 1 })));
    // An entry of the current page that leads elsewhere (a parent of the page): back again.
    // The address changes at once, the page it names may draw a moment later: until its title
    // is back, the page left is still on screen and its rings would count for this one.
    if (new URL(page.url()).pathname !== path) {
      await page.goBack();
      if (name !== null) {
        const heading = page.getByRole("heading", { level: 1, name, exact: true });
        await expect(heading.first()).toBeVisible();
      }
      await settle(page);
    }
  }
  return rings;
}

async function viaFocus(page: Page): Promise<MeasuredRing[]> {
  // A key press first: focus() then shows the ring as keyboard focus does.
  await page.keyboard.press("Tab");
  return page.evaluate(measureFocusRings, { focus: FOCUSABLE, max: MAX_FOCUS });
}

for (const one of SWEEP_PAGES) {
  const tag = SMOKE.has(one.name) ? " @smoke" : "";
  test(`${one.name}: focus rings whole at ${RING_WIDTHS.join(", ")} px${tag}`, async ({
    page,
    browser,
  }) => {
    test.setTimeout(5 * 60_000);
    const { opened, close } = await openSweepPage(page, browser, one, RING_WIDTHS[0]);
    const seen: Seen[] = [];
    let measured = 0;
    try {
      const path = new URL(opened.url()).pathname;
      for (const width of RING_WIDTHS) {
        await opened.setViewportSize({ width, height: 900 });
        await settle(opened);
        const states: [RingState, () => Promise<MeasuredRing[]>][] = [
          ["tab", () => viaTab(opened)],
          ["click, then ArrowDown", () => viaClick(opened, path)],
          ["focus() after a key", () => viaFocus(opened)],
        ];
        for (const [state, run] of states) {
          const rings = await run();
          measured += rings.length;
          for (const violation of judgeAll(rings)) {
            seen.push({ page: one.name, width, where: state, violation });
          }
        }
      }
    } finally {
      await close();
    }
    test.info().annotations.push({ type: "rings measured", description: String(measured) });
    const result = ratchet(one.name, RING_WIDTHS, seen, KNOWN);
    expect(
      result.unexpected.length + result.fixed.length,
      ratchetMessage(result, `e2e/${LIST}`),
    ).toBe(0);
  });
}
