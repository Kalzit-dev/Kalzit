import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/**
 * Watches a page for what the site promises: no request to another address (board UiSite,
 * "nothing from outside"), no error in the console, in the page and in its live examples.
 */
export function watch(page: Page): { external: string[]; errors: string[] } {
  const seen = { external: [] as string[], errors: [] as string[] };
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!["127.0.0.1", "localhost"].includes(url.hostname) && url.protocol !== "data:") {
      seen.external.push(request.url());
    }
  });
  page.on("console", (message) => {
    if (message.type() === "error") seen.errors.push(message.text());
  });
  page.on("pageerror", (error) => seen.errors.push(error.message));
  return seen;
}

/** Sets the site's theme choice before the page loads. */
export async function chooseTheme(page: Page, choice: string): Promise<void> {
  await page.addInitScript((value) => {
    window.localStorage.setItem("kalzit-ui.theme", value);
  }, choice);
}

/** Nothing sticks out sideways: the page never scrolls horizontally. */
export async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

/** axe finds nothing on the page (WCAG 2.2 A and AA). */
export async function expectAxeClean(page: Page): Promise<void> {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    result.violations.map((violation) => ({
      id: violation.id,
      nodes: violation.nodes.map((node) => node.target.join(" ")),
    })),
  ).toEqual([]);
}

/**
 * Waits until every live example in the page is ready, then goes back to the top: scrolled, the
 * header lies over whatever is under it, and axe measures that part as a target cut in half.
 */
export async function waitForExamples(page: Page): Promise<void> {
  const frames = page.locator("iframe[data-example]");
  const count = await frames.count();
  for (let index = 0; index < count; index += 1) {
    const frame = frames.nth(index);
    await frame.scrollIntoViewIfNeeded();
    await expect(frame.contentFrame().locator(".s-stage")).toBeVisible();
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
}
