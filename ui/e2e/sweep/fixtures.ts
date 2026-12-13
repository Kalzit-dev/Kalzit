import type { BrowserContext, Page, Request } from "@playwright/test";
import { baseUrl, OWNER, OWNER_DE } from "../support/api";
import { test as base, expect } from "../support/test";
import {
  applyState,
  type PageState,
  reachState,
  STATE_MS,
  type StateHandle,
  stateConsole,
} from "./states";
import {
  applyTheme,
  contextOptions,
  shownTheme,
  showsTheme,
  type Variant,
  variantsOf,
} from "./variants";

/**
 * The crawler's fixtures: a test names its variant (`test.use({ variant })`) and gets `crawl`,
 * which opens any address in that variant and in any page state, signed in as the owner (the
 * German twin for German) or signed out, as the address needs. Contexts are made once per test
 * and watched by the console guard and the glitch sentinels like every other page.
 */

/** Where a crawl goes: an address and whether it is behind the sign-in. */
export interface Place {
  path: string;
  guarded: boolean;
}

/** Waits until a page in the loaded state shows what it is for. */
export type Ready = (page: Page) => Promise<void>;

/** The page shows its content: the first heading, in the app's main region or anywhere. */
export const anyHeading: Ready = async (page) => {
  await expect(page.locator("main h1, main h2, h1").first()).toBeVisible();
};

export interface Opened {
  page: Page;
  handle: StateHandle;
  /** Lets held answers through and closes the page. */
  close(): Promise<void>;
}

export interface Crawl {
  readonly variant: Variant;
  /**
   * Opens a place in a fresh page of the variant, in a state, and waits until it shows. `ready`
   * decides the loaded state (default: a heading); `prepare` runs before the page opens, such as
   * answers a fresh server cannot give (sweep/pages.ts).
   */
  open(
    place: Place,
    state?: PageState,
    ready?: Ready,
    prepare?: (page: Page) => Promise<void>,
  ): Promise<Opened>;
}

/** Requests whose end a page waits for: data and code, not streams, documents or pictures. */
const AWAITED = new Set(["fetch", "xhr", "script", "stylesheet"]);

/** Counts a page's awaited requests under way. */
function trackRequests(page: Page): () => number {
  let pending = 0;
  const awaited = (request: Request) => AWAITED.has(request.resourceType());
  page.on("request", (request) => {
    if (awaited(request)) pending += 1;
  });
  const done = (request: Request) => {
    if (awaited(request)) pending = Math.max(0, pending - 1);
  };
  page.on("requestfinished", done);
  page.on("requestfailed", done);
  return () => pending;
}

/** Rounds of "nothing under way, two frames drawn, same address" a page gets to hold still. */
const STILL_ROUNDS = 5;

/**
 * Waits until the page holds still: no awaited request under way, two frames drawn, and the
 * address the same as before them. A page that sends people on once its data is in (a read page
 * for someone who manages) lands first, so the crawl judges where it ends, not a moment on the
 * way. Waits on conditions only, within the usual limit per round.
 */
export async function holdStill(page: Page, path: string, pending: () => number): Promise<void> {
  for (let round = 0; round < STILL_ROUNDS; round += 1) {
    const before = page.url();
    await expect
      .poll(pending, { message: `${path}: requests still under way`, timeout: STATE_MS })
      .toBe(0);
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    if (page.url() === before && pending() === 0) {
      return;
    }
  }
  throw new Error(`${path} did not hold still within ${STILL_ROUNDS} rounds`);
}

const [DEFAULT_VARIANT] = variantsOf({ themes: ["light"], widths: [1280], languages: ["en"] });

export const test = base.extend<{ variant: Variant; crawl: Crawl }>({
  // biome-ignore lint/style/noNonNullAssertion: variantsOf returns one variant for one value per axis
  variant: [DEFAULT_VARIANT!, { option: true }],
  crawl: async ({ browser, pageAs, glitches, consoleGuard, variant }, use) => {
    const options = contextOptions(variant);
    const owner = variant.language === "de" ? OWNER_DE : OWNER;
    // Signed in through the sign-in page, in the variant's browser settings.
    const first = await pageAs(owner.email, owner.password, options);
    const signedIn = first.context();
    await applyTheme(signedIn, variant, "signed in");
    await first.close();
    const visitor: BrowserContext = await browser.newContext({ baseURL: baseUrl(), ...options });
    await glitches.watch(visitor);
    await applyTheme(visitor, variant, "visitor");
    try {
      await use({
        variant,
        open: async (place, state = "loaded", ready = anyHeading, prepare) => {
          if (state !== "loaded" && !place.guarded) {
            throw new Error(`${place.path}: the pages before sign-in have no ${state} state`);
          }
          for (const pattern of stateConsole(state)) {
            consoleGuard.allow(pattern);
          }
          const page = await (place.guarded ? signedIn : visitor).newPage();
          const pending = trackRequests(page);
          const handle = await applyState(page, state);
          // Answers a fresh server cannot give stand in for the server: added after the state's
          // handlers, they come first, and no state changes them.
          await prepare?.(page);
          const close = async () => {
            await handle.release();
            await page.close();
          };
          try {
            await page.goto(place.path);
            if (state === "loaded") {
              await ready(page);
            } else {
              await reachState(page, handle);
            }
            await holdStill(page, place.path, state === "loading" ? () => 0 : pending);
            // The account's preferences arrive after the first paint (System until then): wait
            // until the page applied them, within the usual limit.
            let shown = await shownTheme(page);
            await expect
              .poll(
                async () => {
                  shown = await shownTheme(page);
                  return showsTheme(variant, shown);
                },
                { message: `${place.path} does not show the theme ${variant.theme}` },
              )
              .toBe(true)
              .catch(() => {
                throw new Error(
                  `${place.path} shows ${JSON.stringify(shown)}, not the theme ${variant.theme}`,
                );
              });
          } catch (error) {
            await close();
            throw error;
          }
          return { page, handle, close };
        },
      });
    } finally {
      await visitor.close();
    }
  },
});

export { expect };
