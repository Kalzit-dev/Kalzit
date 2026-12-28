import type { Browser, BrowserContext, Page } from "@playwright/test";
import { FOCUSABLE, measureFocusRings } from "./support/frame-rules";
import { THRESHOLDS } from "./support/glitches";
import { expect, Sentinel, test } from "./support/test";

// The sentinels themselves (support/glitches.ts, support/test.ts) against a real browser: which
// requests count as one document's, and which focus counts as lost. A page of its own on an address that never leaves the browser
// (every request is answered by the route below), so nothing of the app is involved.

const ORIGIN = "http://sentinel.test";
const SAVE = "/api/save";

async function watchedPage(
  browser: Browser,
): Promise<{ context: BrowserContext; page: Page; sentinel: Sentinel }> {
  const context = await browser.newContext();
  const sentinel = new Sentinel(true);
  await sentinel.watch(context);
  await context.route(`${ORIGIN}/**`, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ contentType: "text/html", body: "<!doctype html><title>s</title><p>s</p>" })
      : route.fulfill({ contentType: "application/json", body: "{}" }),
  );
  return { context, page: await context.newPage(), sentinel };
}

function save(page: Page): Promise<void> {
  return page.evaluate(async (path) => {
    await fetch(path, { method: "POST", body: '{"title":"A"}' });
  }, SAVE);
}

async function duplicates(sentinel: Sentinel): Promise<string[]> {
  return (await sentinel.collect())
    .filter((one) => one.category === "duplicate-request")
    .map((one) => one.key);
}

test("a save sent twice around a route change inside the app is a duplicate", async ({
  browser,
}) => {
  const { context, page, sentinel } = await watchedPage(browser);
  try {
    await page.goto(`${ORIGIN}/a`);
    await save(page);
    // A route change as the app's router makes it: no request, the same document.
    await page.evaluate(() => history.pushState({}, "", "/b"));
    await expect(page).toHaveURL(`${ORIGIN}/b`);
    await save(page);
    expect(await duplicates(sentinel)).toEqual([`duplicate-request POST ${SAVE}`]);
  } finally {
    await context.close();
  }
});

test("a save sent once in each of two documents of a page is no duplicate", async ({ browser }) => {
  const { context, page, sentinel } = await watchedPage(browser);
  try {
    await page.goto(`${ORIGIN}/a`);
    await save(page);
    await page.goto(`${ORIGIN}/b`);
    await save(page);
    await page.reload();
    await save(page);
    expect(await duplicates(sentinel)).toEqual([]);
  } finally {
    await context.close();
  }
});

test("a dialog's focus counts as lost when the page drops it, not when the ring check does", async ({
  browser,
}) => {
  const { context, page, sentinel } = await watchedPage(browser);
  const lost = async () => {
    await page.waitForTimeout(3 * THRESHOLDS.focusSettleMs);
    return (await sentinel.collect()).filter((one) => one.category === "focus-lost").length;
  };
  try {
    await page.goto(`${ORIGIN}/a`);
    await page.evaluate(() => {
      document.body.innerHTML =
        '<button>Open</button><div role="dialog"><button>Cancel</button><button>Add</button></div>';
    });
    await page.keyboard.press("Tab");
    const rings = await page.evaluate(measureFocusRings, { focus: FOCUSABLE, max: 10 });
    expect(rings).toHaveLength(3);
    expect(await lost()).toBe(0);
    await page.getByRole("button", { name: "Add" }).focus();
    await page.evaluate(() => document.querySelector('[role="dialog"]')?.remove());
    expect(await lost()).toBe(1);
  } finally {
    await context.close();
  }
});
