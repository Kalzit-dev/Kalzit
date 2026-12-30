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

test("a list scrolled before it was ever painted starts there; one scrolled later jumps", async ({
  browser,
}) => {
  const { context, page, sentinel } = await watchedPage(browser);
  const jumps = async () => {
    await page.waitForTimeout(2 * THRESHOLDS.scrollQuietAfterMs);
    return (await sentinel.collect()).filter((one) => one.category === "scroll-jump").length;
  };
  const list = (id: string, late: boolean) =>
    page.evaluate(
      async ([name, wait]) => {
        const box = document.createElement("div");
        box.id = String(name);
        box.style.cssText = "height: 100px; overflow: auto";
        box.innerHTML = '<div style="height: 2000px">Entries</div>';
        document.body.append(box);
        for (let frame = 0; wait === true && frame < 3; frame += 1) {
          await new Promise((resolve) => requestAnimationFrame(resolve));
        }
        box.scrollTop = 600;
      },
      [id, late] as const,
    );
  try {
    await page.goto(`${ORIGIN}/a`);
    await page.waitForTimeout(THRESHOLDS.scrollQuietBeforeMs + 200);
    await list("placed", false);
    expect(await jumps()).toBe(0);
    await list("jumping", true);
    expect(await jumps()).toBe(1);
    // Seen before, then taken to another place in the page: still a jump, by a name of its own.
    await page.evaluate(() => {
      const box = document.getElementById("jumping");
      const place = document.createElement("section");
      document.body.append(place);
      if (box !== null) {
        place.append(box);
        box.scrollTop = 1200;
      }
    });
    expect(await jumps()).toBe(2);
  } finally {
    await context.close();
  }
});
