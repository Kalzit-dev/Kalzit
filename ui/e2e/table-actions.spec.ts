import type { Page } from "@playwright/test";
import { OWNER } from "./support/api";
import {
  openAiProviders,
  openSignInProviders,
  openSourceDetails,
  openSourceList,
} from "./support/filled-lists";
import {
  CLOSE_LABELS,
  judgeGlitches,
  measureGlitches,
  WRAP_MAX_ITEMS,
  WRAP_MIN_WIDTH,
  WRAP_SHORT_LABEL,
} from "./support/glitch-rules";
import { fixGuardClock } from "./support/guard-clock";
import { settle } from "./support/guard-pages";
import type { Language } from "./support/i18n";
import { readRouteSeed } from "./support/routeSeed";
import { expect, signIn, test } from "./support/test";
import { SWEEP_PAGES } from "./sweep/pages";

/**
 * The actions at the end of a table's rows are in view without scrolling sideways, at the widths
 * of common screens (glitch-rules.spec.ts walks other ones, in English), in English and German,
 * with the sidebar open. A table gives way by the room it has: the four with filled rows never
 * scroll sideways; the others may, and keep their actions at the end (components/table.css).
 */

const WIDTHS = [1280, 1366, 1440, 1600, 1920] as const;

const FILLED = [
  { name: "sign-in providers", open: openSignInProviders, table: ".sso-table" },
  { name: "AI providers", open: openAiProviders, table: ".ai-table" },
  { name: "data sources", open: openSourceList, table: ".ds-table" },
  { name: "data sources, side panel open", open: openSourceDetails, table: ".ds-table" },
];

/** The pages of the sweep whose tables have row actions with the guard seed. */
const PAGES = [
  "dashboards",
  "alert rules",
  "contact points",
  "silences",
  "registration requests",
  "plugins",
];

test.use({ reducedMotion: "reduce", guardServer: true });
test.beforeEach(async ({ context }) => {
  await fixGuardClock(context);
});

/** Signs in as the guard's owner, whose stored language is English, with this one instead. */
async function signInAs(page: Page, language: Language): Promise<void> {
  await page.route(/\/api\/me\/preferences$/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const answer = await route.fetch();
    return route.fulfill({ json: { ...((await answer.json()) as object), language } });
  });
  await signIn(page, OWNER.email, OWNER.password, language);
}

async function cutActions(page: Page, width: number): Promise<string[]> {
  await page.setViewportSize({ width, height: 900 });
  await settle(page);
  const measured = await page.evaluate(measureGlitches, {
    width,
    closeLabels: CLOSE_LABELS,
    volatile: ".help-tip",
    wrapMinWidth: WRAP_MIN_WIDTH,
    wrapMaxItems: WRAP_MAX_ITEMS,
    wrapShortLabel: WRAP_SHORT_LABEL,
  });
  return judgeGlitches(measured)
    .filter((one) => one.rule === "action-cut")
    .map((one) => `${width} px: ${one.element}: ${one.detail}`);
}

for (const language of ["en", "de"] as const satisfies readonly Language[]) {
  test.describe(`row actions in ${language}`, () => {
    test.use({ locale: language === "de" ? "de-DE" : "en-GB" });

    for (const one of FILLED) {
      test(`${one.name}: the table fits and its actions show`, async ({ page }) => {
        await page.setViewportSize({ width: WIDTHS[0], height: 900 });
        await signInAs(page, language);
        await one.open(page, readRouteSeed().world, language);
        const found: string[] = [];
        for (const width of WIDTHS) {
          found.push(...(await cutActions(page, width)));
          const table = page.locator(one.table).first();
          const past = await table.evaluate((element) => {
            const frame = element.parentElement as HTMLElement;
            return frame.scrollWidth - frame.clientWidth;
          });
          // The tap area of a row's checkbox reaches past its cell on purpose (.check-target).
          const spilled = await table.evaluate((element) =>
            [...element.querySelectorAll("td:not(:has(.check-target))")]
              .filter((cell) => cell.scrollWidth > cell.clientWidth + 1)
              .map((cell) => cell.textContent ?? ""),
          );
          found.push(...spilled.map((text) => `${width} px: "${text}" runs out of its cell`));
          if (past > 1) found.push(`${width} px: the table is ${past} px wider than its frame`);
        }
        expect(found).toEqual([]);
      });
    }

    for (const name of PAGES) {
      test(`${name}: the actions show`, async ({ page }) => {
        const one = SWEEP_PAGES.find((each) => each.name === name);
        if (one === undefined) throw new Error(`no sweep page ${name}`);
        const { world, extras } = readRouteSeed();
        await page.setViewportSize({ width: WIDTHS[0], height: 900 });
        await signInAs(page, language);
        await one.prepare?.(page, world);
        await page.goto(one.path(world, extras));
        await one.ready(page, world, language);
        await expect(page.locator("tbody td:last-child :is(button, a)").first()).toBeVisible();
        const found: string[] = [];
        for (const width of WIDTHS) found.push(...(await cutActions(page, width)));
        expect(found).toEqual([]);
      });
    }
  });
}
