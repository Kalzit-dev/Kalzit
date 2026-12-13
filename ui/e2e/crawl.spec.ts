import type { BrowserContext } from "@playwright/test";
import { baseUrl } from "./support/api";
import { appRoutes } from "./support/routes";
import { expect, signInOwner, test } from "./support/test";
import { crawlIds } from "./sweep/ids";
import {
  judgeRedirect,
  type Landed,
  openedAddress,
  type RedirectCase,
  redirectCases,
} from "./sweep/redirects";
import { loadLegacyTable } from "./sweep/routeList";

/**
 * The UI crawler (docs/quality/sweep-088/plan.md, 2.1). Its route list comes from the router
 * (sweep/routeList.ts, held by routeList.test.ts); this spec runs what needs a browser.
 */

/** The longest a redirect may take to land: the app loads, then its router sends on. */
const LANDING_MS = 10_000;

const historyLength = (page: import("@playwright/test").Page) =>
  page.evaluate(() => window.history.length);

/** Opens an earlier address in a fresh tab and reads where it landed. */
async function land(context: BrowserContext, one: RedirectCase): Promise<Landed> {
  // The same steps to the new address directly: the entries a redirect that replaces leaves.
  const direct = await context.newPage();
  let directHistoryLength: number;
  try {
    await direct.goto(one.to);
    await direct.waitForLoadState("load");
    directHistoryLength = await historyLength(direct);
  } finally {
    await direct.close();
  }
  const tab = await context.newPage();
  try {
    await tab.goto(openedAddress(one));
    // A bounded wait for the address, not a retry: a redirect that never lands is a finding.
    await tab
      .waitForURL((url) => url.pathname.replace(/(.)\/$/, "$1") === one.to, {
        timeout: LANDING_MS,
      })
      .catch(() => undefined);
    const url = new URL(tab.url());
    return {
      pathname: url.pathname,
      search: url.search,
      hash: url.hash,
      historyLength: await historyLength(tab),
      directHistoryLength,
    };
  } finally {
    await tab.close();
  }
}

test("UI-14: every earlier address lands on its new address, query and hash kept @smoke", async ({
  browser,
  page,
}) => {
  const { cases, problems } = redirectCases(appRoutes(), await crawlIds(), await loadLegacyTable());
  expect(problems, "the redirect list against the router (sweep/redirects.ts)").toEqual([]);
  await signInOwner(page);
  const visitor = await browser.newContext({ baseURL: baseUrl() });
  const faults: string[] = [];
  try {
    for (const one of cases) {
      faults.push(...judgeRedirect(one, await land(one.guarded ? page.context() : visitor, one)));
    }
  } finally {
    await visitor.close();
  }
  expect(faults).toEqual([]);
  expect(cases.length).toBeGreaterThan(5);
});
