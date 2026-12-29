import type { BrowserContext, Page, Route } from "@playwright/test";
import { baseUrl } from "./support/api";
import { expect, test } from "./support/test";

/**
 * A route handler still under way when a test ends finishes before its context closes
 * (`settleBeforeClose` in support/test.ts). Closing throws the answers away that a handler has
 * fetched and not read yet; the test then failed with "Response has been disposed", now and then,
 * though all its assertions had passed.
 */

/** Longer than a test takes to end and close its context when nothing holds it. */
const HELD_MS = 2_000;
const ADDRESS = /\/api\/setup$/;

const started: string[] = [];
const finished: string[] = [];

const held = () => new Promise<void>((resolve) => setTimeout(resolve, HELD_MS));

/** Fetches the answer and reads it only a while later; `fetched` hears when it is there. */
function slowReader(name: string, fetched: () => void) {
  return async (route: Route) => {
    started.push(name);
    const response = await route.fetch();
    fetched();
    await held();
    await route.fulfill({ response, body: await response.text() });
    finished.push(name);
  };
}

/** A promise and the function that keeps it. */
function signal(): { given: Promise<void>; give: () => void } {
  let give = () => {};
  const given = new Promise<void>((resolve) => {
    give = resolve;
  });
  return { given, give };
}

/** Asks the server from a page that shows, without waiting for the answer. */
async function ask(page: Page): Promise<void> {
  await page.evaluate(() => {
    void fetch("/api/setup").catch(() => {});
  });
}

async function openQuietly(page: Page): Promise<void> {
  await page.goto(`${baseUrl()}/healthz`);
}

async function endsWhileReading(context: BrowserContext, page: Page, name: string): Promise<void> {
  const answer = signal();
  await openQuietly(page);
  await context.route(ADDRESS, slowReader(name, answer.give));
  await ask(page);
  await answer.given;
}

test("a handler of the context finishes after the test's end", async ({ context, page }) => {
  await endsWhileReading(context, page, "context");
});

test("a handler of the context finishes that a page's handler hands on to late", async ({
  context,
  page,
}) => {
  const asked = signal();
  await openQuietly(page);
  await context.route(ADDRESS, slowReader("handed on", asked.give));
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
  await endsWhileReading(own, await own.newPage(), "own context");
  await own.close();
  expect(finished).toContain("own context");
});

// After the tests' contexts have closed.
test.afterAll(() => {
  expect(finished).toEqual(started);
});
