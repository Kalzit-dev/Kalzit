import type { Page, Request } from "@playwright/test";
import { OWNER } from "./support/api";
import { quietNetwork } from "./support/guard-pages";
import { expect, signInByRequest, test } from "./support/test";

/**
 * Leaving by the address bar or a bookmark while a page's code is still on its way. Firefox and
 * Safari stop the page's loads as soon as the way out begins, before the next address answers, so
 * the code fails as it does after an update of the server. A reload for it would call the way out
 * off (lib/staleBuild.ts). The code is held here and fails once the next address is asked for, in
 * every browser alike.
 */

const NAV = "nav, aside";

/** Holds the code of the next page, and lets it fail as soon as the page is being left. */
async function failCodeOnLeaving(page: Page, next: string, answer: "page" | "nothing") {
  let left = () => {};
  const leaving = new Promise<void>((resolve) => {
    left = resolve;
  });
  let held = 0;
  let over = false;
  await page.route(/\/assets\//, async (route) => {
    if (over) return route.fallback();
    held += 1;
    await leaving;
    // The browser may have stopped it by itself already.
    await route.abort("aborted").catch(() => undefined);
  });
  await page.route(
    (url) => url.pathname === next,
    async (route) => {
      if (!route.request().isNavigationRequest()) return route.fallback();
      left();
      // Room for the failed code to do what it does before the next page is there.
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      over = true;
      if (answer === "nothing") return route.fulfill({ status: 204 });
      return route.fallback();
    },
  );
  return () => held;
}

/**
 * Waits for the data a page asks for beside its code (app/primePage.ts): these tests are about the
 * code alone, and WebKit reports a request that leaving cuts off as an error of the page.
 */
function dataRequests(page: Page) {
  const open = new Set<Request>();
  let asked = false;
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/")) open.add(request);
    // One of the rules page's own, which are all asked for at once.
    asked ||= pathname.endsWith("/datasources");
  });
  page.on("requestfinished", (request) => open.delete(request));
  page.on("requestfailed", (request) => open.delete(request));
  return () => expect.poll(() => asked && open.size === 0, "the page's data is here").toBe(true);
}

test.beforeEach(async ({ page, consoleGuard, glitches }) => {
  consoleGuard.allow(/\/assets\//);
  consoleGuard.allow(/dynamically imported module|Unable to preload|Importing a module script/);
  // WebKit says this of every document whose way there was held up by the test (page.route).
  consoleGuard.allow(/^warning: This document is not cross-origin isolated/);
  glitches.allow("chunk-load-failed", /\/assets\/|preload|import/i, "provoked");
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInByRequest(page, OWNER.email, OWNER.password);
  await page.goto("/admin/server/general");
  await expect(page.locator("#settings-section-title")).toBeVisible();
  await quietNetwork(page);
});

test("another address opens while the code of a page is still loading", async ({ page }) => {
  const held = await failCodeOnLeaving(page, "/reports", "page");
  const dataIsHere = dataRequests(page);
  await page.locator(NAV).locator('a[href$="/alerting"]:visible').first().click();
  await expect.poll(held, "code of the page on its way").toBeGreaterThan(0);
  await dataIsHere();

  const documents: string[] = [];
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      documents.push(new URL(request.url()).pathname);
    }
  });
  await page.goto("/reports");
  await expect(page).toHaveURL(/\/reports$/);
  await expect(page.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
  expect(documents, "the page left did not load again").toEqual(["/reports"]);
});

test("a page that stays after all goes on working", async ({ page }) => {
  // An address that answers with nothing to show, as a download does.
  const held = await failCodeOnLeaving(page, "/nothing-to-show", "nothing");
  const dataIsHere = dataRequests(page);
  await page.locator(NAV).locator('a[href$="/alerting"]:visible').first().click();
  await expect.poll(held, "code of the page on its way").toBeGreaterThan(0);
  await dataIsHere();
  await page.evaluate(() => {
    location.href = "/nothing-to-show";
  });

  // The page says what failed; the way back and the next way in the app lead to their pages.
  await expect(page.getByRole("button", { name: "Reload" })).toBeVisible({ timeout: 15_000 });
  await page.goBack();
  await expect(page.locator("#settings-section-title")).toBeVisible();
  await page.locator(NAV).locator('a[href$="/dashboards"]:visible').first().click();
  await expect(page).toHaveURL(/\/dashboards/);
  await expect(page.getByRole("heading", { level: 1, name: "Dashboards" })).toBeVisible();
});
