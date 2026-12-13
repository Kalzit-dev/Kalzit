import type { BrowserContext, Page } from "@playwright/test";
import { baseUrl } from "./support/api";
import { t } from "./support/i18n";
import { readRouteSeed } from "./support/routeSeed";
import { appRoutes } from "./support/routes";
import { signInOwner } from "./support/test";
import { crawlBatch, type Detector, pageHelp, REACH } from "./sweep/crawler";
import { expect, test } from "./sweep/fixtures";
import { crawlIds } from "./sweep/ids";
import { SWEEP_PAGES } from "./sweep/pages";
import { listFaults, loadKnown, verdict, verdictMessage } from "./sweep/ratchet";
import {
  judgeRedirect,
  type Landed,
  openedAddress,
  type RedirectCase,
  redirectCases,
} from "./sweep/redirects";
import {
  crawlTargets,
  loadLegacyTable,
  PLACEHOLDER_IDS,
  settingsAddresses,
  staleEntries,
} from "./sweep/routeList";
import {
  type Batch,
  type Changed,
  changedAreas,
  gateTargets,
  readChangedFiles,
  type Stage,
  stageBatches,
} from "./sweep/select";
import type { PageState } from "./sweep/states";
import { LANGUAGES, themeSettings, variantKey, variantsOf, WIDTHS } from "./sweep/variants";

/**
 * The UI crawler (docs/quality/sweep-088/plan.md, 2.1). Its route list comes from the router
 * (sweep/routeList.ts, held by routeList.test.ts); this spec runs what needs a browser.
 */

/** The longest a redirect may take to land: the app loads, then its router sends on. */
const LANDING_MS = 10_000;

const historyLength = (page: Page) => page.evaluate(() => window.history.length);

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

/**
 * The variant fixtures (sweep/fixtures.ts): each theme setting, width and language shows on a
 * page behind the sign-in and on one before it. The gate's variants (light and dark at 360 and
 * 1280, English) are in the smoke set.
 */
const GATE_VARIANTS = new Set(
  variantsOf({ themes: ["light", "dark"], widths: [360, 1280], languages: ["en"] }).map(variantKey),
);
const FIXTURE_VARIANTS = [
  ...variantsOf({ themes: themeSettings(), widths: [1280], languages: ["en"] }),
  ...variantsOf({ themes: ["light"], widths: WIDTHS, languages: LANGUAGES }),
  ...variantsOf({ themes: ["dark"], widths: [360], languages: ["en"] }),
].filter(
  (one, index, all) => all.findIndex((other) => variantKey(other) === variantKey(one)) === index,
);

for (const variant of FIXTURE_VARIANTS) {
  test.describe(`variant ${variantKey(variant)}`, () => {
    test.use({ variant });
    const tag = GATE_VARIANTS.has(variantKey(variant)) ? " @smoke" : "";
    test(`shows behind the sign-in and before it${tag}`, async ({ crawl }) => {
      for (const place of [
        { path: "/dashboards", guarded: true },
        { path: "/login", guarded: false },
      ]) {
        // `open` holds the theme; the size and the language are checked here.
        const opened = await crawl.open(place);
        try {
          const shown = await opened.page.evaluate(() => ({
            width: window.innerWidth,
            lang: document.documentElement.lang,
          }));
          expect(shown, place.path).toEqual({ width: variant.width, lang: variant.language });
        } finally {
          await opened.close();
        }
      }
    });
  });
}

/** The page states (sweep/states.ts) on the dashboard list, each with what it has to show. */
const STATE_PROOFS: Record<Exclude<PageState, "loaded">, (page: Page) => Promise<void>> = {
  empty: async (page) => {
    await expect(page.locator("main .empty-state").first()).toBeVisible();
  },
  error: async (page) => {
    await expect(page.locator("main").getByRole("alert").first()).toBeVisible();
  },
  forbidden: async (page) => {
    await expect(page.locator("main").getByRole("alert").first()).toBeVisible();
  },
  unreachable: async (page) => {
    await expect(page.locator("main").getByRole("alert").first()).toBeVisible();
  },
  loading: async (page) => {
    await expect(page.locator("main").getByText(t("common.loading")).first()).toBeVisible();
  },
};

for (const [state, proof] of Object.entries(STATE_PROOFS) as [
  Exclude<PageState, "loaded">,
  (page: Page) => Promise<void>,
][]) {
  const tag = state === "error" || state === "loading" ? " @smoke" : "";
  test(`state ${state}: the dashboard list shows it${tag}`, async ({ crawl }) => {
    const opened = await crawl.open({ path: "/dashboards", guarded: true }, state);
    try {
      await proof(opened.page);
      expect(opened.handle.changed()).toBeGreaterThan(0);
    } finally {
      await opened.close();
    }
  });
}

test("state loading: the page loads once its answers are let through", async ({ crawl }) => {
  const opened = await crawl.open({ path: "/dashboards", guarded: true }, "loading");
  try {
    await opened.handle.release();
    await expect(opened.page.locator("main").getByText(t("common.loading"))).toHaveCount(0);
    await expect(opened.page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  } finally {
    await opened.close();
  }
});

/**
 * The crawl itself (sweep/select.ts): the gate's batches in the smoke set, the full stage's in
 * the full run on main, the nightly stage's instead with `KALZIT_CRAWL_STAGE=nightly`. Each batch
 * is one variant and one state over its routes; the detectors' findings are held against their
 * known-lists (sweep/ratchet.ts, sweep/known/).
 */
const LEGACY = await loadLegacyTable();
const ROUTES = appRoutes();
const PATTERNS = ROUTES.filter((route) => !route.redirectOnly).map((route) => route.pattern);
// Made before the seed exists: the keys hold no ids, the addresses are made again in each test.
const PLANNED = crawlTargets(ROUTES, PLACEHOLDER_IDS, settingsAddresses(LEGACY));
const CHANGED_FILES = readChangedFiles();
const CHANGED: Changed =
  CHANGED_FILES === null ? { areas: new Set(), shared: true } : changedAreas(CHANGED_FILES);
/** The detectors of the crawl besides `reach`; S4 and later add theirs here. */
const DETECTORS: readonly Detector[] = [];

test("crawl: the route list, the gate's choice and the known-lists hold together @smoke", () => {
  expect(PLANNED.problems, "the route list against the router (sweep/routeList.ts)").toEqual([]);
  expect(staleEntries(ROUTES)).toEqual([]);
  for (const detector of [REACH, ...DETECTORS.map((one) => one.id)]) {
    expect(listFaults(detector, loadKnown(detector)), `known/${detector}.known.json`).toEqual([]);
  }
  const gate = gateTargets(PLANNED.targets, CHANGED);
  test.info().annotations.push({
    type: "gate",
    description:
      `${CHANGED_FILES === null ? "changes unknown, taken as shared" : `${CHANGED_FILES.length} changed files`}; ` +
      `areas ${[...CHANGED.areas].join(", ") || "none"}${CHANGED.shared ? ", shared code" : ""}; ` +
      `${gate.length} routes: ${gate.map((target) => target.key).join(", ")}`,
  });
});

function crawlTests(stage: Stage, batches: readonly Batch[], tag: string): void {
  for (const batch of batches) {
    test.describe(`crawl ${stage}: ${variantKey(batch.variant)}, ${batch.state}`, () => {
      test.use({ variant: batch.variant });
      test(`${batch.targets.length} routes${tag}`, async ({ crawl }) => {
        test.setTimeout(60_000 + batch.targets.length * 20_000);
        const { world, extras } = readRouteSeed();
        const real = crawlTargets(ROUTES, await crawlIds(), settingsAddresses(LEGACY));
        const { findings, cells } = await crawlBatch(
          crawl,
          batch,
          new Map(real.targets.map((target) => [target.key, target])),
          PATTERNS,
          pageHelp(SWEEP_PAGES, world, extras, batch.variant.language),
          DETECTORS,
        );
        if (findings.length > 0) {
          await test.info().attach("findings", {
            body: JSON.stringify(findings, null, 2),
            contentType: "application/json",
          });
        }
        const failures: string[] = [];
        for (const detector of [REACH, ...DETECTORS.map((one) => one.id)]) {
          const result = verdict(
            findings.filter((finding) => finding.detector === detector),
            loadKnown(detector),
            cells,
          );
          if (result.unexpected.length + result.fixed.length > 0) {
            failures.push(verdictMessage(detector, result));
          }
        }
        expect(failures, failures.join("\n")).toEqual([]);
      });
    });
  }
}

if (process.env.KALZIT_CRAWL_STAGE === "nightly") {
  crawlTests("nightly", stageBatches("nightly", PLANNED.targets), "");
} else {
  crawlTests("gate", stageBatches("gate", gateTargets(PLANNED.targets, CHANGED)), " @smoke");
  crawlTests("full", stageBatches("full", PLANNED.targets), "");
}
