import type { BrowserContext, Page, Route } from "@playwright/test";
import { baseUrl } from "./support/api";
import { test as base, expect } from "./support/test";

/**
 * A route handler still under way when a test ends finishes before its context closes
 * (`settleContext` in support/test.ts). Closing throws the answers away that a handler has fetched
 * and not read yet; the test, or the one after it, then failed with "Response has been disposed",
 * now and then, though all its assertions had passed.
 */

/** Longer than a test takes to end and close its context when nothing holds it. */
const HELD_MS = 2_000;
const ADDRESS = /\/api\/setup$/;

let started = 0;
let finished = 0;

const test = base.extend({
  // The context is made with this address, so what follows `use` runs after it has closed.
  baseURL: async ({ baseURL }, use) => {
    started = 0;
    finished = 0;
    await use(baseURL);
    expect(finished, "handlers that finished, of those that started").toBe(started);
  },
});

const held = () => new Promise<void>((resolve) => setTimeout(resolve, HELD_MS));

/** A promise and the function that keeps it. */
function signal(): { given: Promise<void>; give: () => void } {
  let give = () => {};
  const given = new Promise<void>((resolve) => {
    give = resolve;
  });
  return { given, give };
}

/** Fetches the answer and reads it only a while later; `fetched` hears when it is there. */
function slowReader(fetched: () => void) {
  return async (route: Route) => {
    started += 1;
    const response = await route.fetch();
    fetched();
    await held();
    await route.fulfill({ response, body: await response.text() });
    finished += 1;
  };
}

/** Opens a page without the app and asks the server from it, without waiting for the answer. */
async function ask(page: Page): Promise<void> {
  await page.goto(`${baseUrl()}/healthz`);
  await page.evaluate(() => {
    void fetch("/api/setup").catch(() => {});
  });
}

/** Asks, and comes back while the context's handler has the answer and has not read it. */
async function askedAndUnread(context: BrowserContext, page: Page): Promise<void> {
  const answer = signal();
  await context.route(ADDRESS, slowReader(answer.give));
  await ask(page);
  await answer.given;
}

test("a handler of the context finishes after the test's end", async ({ context, page }) => {
  await askedAndUnread(context, page);
});

test("so does one that a page's handler has handed the request to", async ({ context, page }) => {
  await page.route(ADDRESS, (route) => route.fallback());
  await askedAndUnread(context, page);
});

test("a page's handler may hand its request on after the test's end", async ({ context, page }) => {
  const asked = signal();
  await context.route(
    ADDRESS,
    slowReader(() => {}),
  );
  await page.route(ADDRESS, async (route) => {
    asked.give();
    await held();
    await route.fallback();
  });
  await ask(page);
  await asked.given;
});

test("a handler finishes before a context the test opened itself closes", async ({ browser }) => {
  const own = await browser.newContext();
  await askedAndUnread(own, await own.newPage());
  await own.close();
  expect(finished).toBe(1);
});
