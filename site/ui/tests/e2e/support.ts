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

/**
 * Some keyboard rows of the page Accessibility, counted from 1, both ends included. Without `to`
 * it reaches the last row, however many there are.
 */
export interface RowRange {
  from: number;
  to?: number;
}

/** The rows outside a range, as selectors: the ones before it and the ones after it. */
export function rowsOutside({ from, to }: RowRange): string[] {
  return [
    ...(from > 1 ? [`.s-keyrow:nth-of-type(-n + ${from - 1})`] : []),
    ...(to === undefined ? [] : [`.s-keyrow:nth-of-type(n + ${to + 1})`]),
  ];
}

/**
 * Takes the keyboard rows outside a range out of the layout, before the page loads. A jump to a
 * row far down starts every example near the way at once, more than twenty documents, and the one
 * waited for comes last; an example that is not laid out does not load.
 */
export async function layOutOnly(page: Page, rows: RowRange): Promise<void> {
  await page.addInitScript((selector) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`${selector} { display: none; }`);
    document.adoptedStyleSheets = [sheet];
  }, rowsOutside(rows).join(", "));
}

/**
 * axe finds nothing on the page (WCAG 2.2 A and AA). With a range it leaves out the keyboard rows
 * outside it, and only them: everything around the rows is checked every time.
 */
export async function expectAxeClean(page: Page, rows?: RowRange): Promise<void> {
  const axe = new AxeBuilder({ page }).withTags([
    "wcag2a",
    "wcag2aa",
    "wcag21a",
    "wcag21aa",
    "wcag22aa",
  ]);
  for (const outside of rows === undefined ? [] : rowsOutside(rows)) axe.exclude(outside);
  const result = await axe.analyze();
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
 * With a range it leaves out the examples of the keyboard rows outside it.
 */
export async function waitForExamples(page: Page, rows?: RowRange): Promise<void> {
  const outside = rows === undefined ? [] : rowsOutside(rows);
  const frames = page.locator(
    `iframe[data-example]${outside.map((selector) => `:not(${selector} *)`).join("")}`,
  );
  const count = await frames.count();
  for (let index = 0; index < count; index += 1) {
    const frame = frames.nth(index);
    await frame.scrollIntoViewIfNeeded();
    await expect(frame.contentFrame().locator(".s-stage")).toBeVisible();
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
}
