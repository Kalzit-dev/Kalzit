import type { Page } from "@playwright/test";
import { OWNER } from "./support/api";
import {
  LONG_SOURCE,
  openAiProviders,
  openManagedResources,
  openMembers,
  openRequests,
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
import { type Language, t } from "./support/i18n";
import { readRouteSeed } from "./support/routeSeed";
import { expect, signIn, test, type World } from "./support/test";
import { SWEEP_PAGES } from "./sweep/pages";

/**
 * The actions at the end of a table's rows are in view without scrolling sideways, at the widths
 * of common screens (glitch-rules.spec.ts walks other ones, in English), in English and German,
 * with the sidebar open. A table gives way by the room it has: those with filled rows never
 * scroll sideways; the others may, and keep their actions at the end (components/table.css). What
 * a provider table leaves out as a column stands under the name instead, once at any width.
 */

const WIDTHS = [1280, 1366, 1440, 1600, 1920] as const;

/** The settings' own list stands above these below 1280 px, so 1024 px is their narrowest place. */
const SETTINGS_WIDTHS = [1024, ...WIDTHS] as const;

interface Filled {
  name: string;
  open: (page: Page, world: World, language: Language) => Promise<void>;
  table: string;
  widths?: readonly number[];
}

const FILLED: readonly Filled[] = [
  { name: "sign-in providers", open: openSignInProviders, table: ".sso-table" },
  { name: "AI providers", open: openAiProviders, table: ".ai-table" },
  { name: "data sources", open: openSourceList, table: ".ds-table" },
  { name: "data sources, side panel open", open: openSourceDetails, table: ".ds-table" },
  { name: "members", open: openMembers, table: ".admin-members", widths: SETTINGS_WIDTHS },
  { name: "registration requests", open: openRequests, table: ".signups", widths: SETTINGS_WIDTHS },
  {
    name: "managed resources",
    open: openManagedResources,
    table: ".prov-resources",
    widths: SETTINGS_WIDTHS,
  },
];

/** Lists with narrow columns of single words, by the name of their page. */
const WORDS = ["dashboards", "saved analyses", "data sources"];

/** What a row of the two provider tables says at every width, in a column or under the name. */
const SAID = [
  {
    name: "sign-in providers",
    open: openSignInProviders,
    row: "Partnerportal",
    texts: (language: Language) => [
      t("sso.kind.saml", {}, language),
      t("sso.providers.placeButton", { place: 2 }, language),
      "https://sso.partner.example/adfs/services/trust",
    ],
  },
  {
    name: "AI providers",
    open: openAiProviders,
    row: "Cloud-Anbieter Europa",
    texts: (language: Language) => [
      t("ai.admin.kind.openai", {}, language),
      t("ai.admin.providers.cloud", {}, language),
      t("ai.admin.providers.estimated", {}, language),
      "https://api.eu-central.ai-provider.example/v1",
      "large-2026-10-instruct",
    ],
  },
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

/** What does not fit in a table's frame or in one of its cells, at each width. */
async function tooWide(page: Page, one: Filled): Promise<string[]> {
  const found: string[] = [];
  for (const width of one.widths ?? WIDTHS) {
    found.push(...(await cutActions(page, width)));
    const table = page.locator(one.table).first();
    const past = await table.evaluate((element) => {
      const frame = element.parentElement as HTMLElement;
      return frame.scrollWidth - frame.clientWidth;
    });
    const spilled = await table.evaluate((element) =>
      [...element.querySelectorAll("td")]
        .filter((cell) => cell.scrollWidth > cell.clientWidth + 1)
        .map((cell) => cell.textContent ?? ""),
    );
    found.push(...spilled.map((text) => `${width} px: "${text}" runs out of its cell`));
    if (past > 1) found.push(`${width} px: the table is ${past} px wider than its frame`);
  }
  return found;
}

/** The words of letters alone, in heads and cells, that stand on more than one line. */
function brokenWords(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found = new Set<string>();
    for (const cell of document.querySelectorAll("main :is(th, td)")) {
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        for (const match of (node.textContent ?? "").matchAll(/\p{L}{4,16}/gu)) {
          const range = document.createRange();
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
          const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
          if (lines.size > 1) found.add(match[0]);
        }
      }
    }
    return [...found];
  });
}

for (const language of ["en", "de"] as const satisfies readonly Language[]) {
  test.describe(`row actions in ${language}`, () => {
    test.use({ locale: language === "de" ? "de-DE" : "en-GB" });

    for (const one of FILLED) {
      const smoke = language === "en" && one.name === "sign-in providers" ? ["@smoke"] : [];
      test(`${one.name}: the table fits and its actions show`, { tag: smoke }, async ({ page }) => {
        await page.setViewportSize({ width: WIDTHS[0], height: 900 });
        await signInAs(page, language);
        await one.open(page, readRouteSeed().world, language);
        expect(await tooWide(page, one)).toEqual([]);
      });
    }

    test("members: a missing second factor is said on one line", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await signInAs(page, language);
      await openMembers(page, readRouteSeed().world, language);
      const said = page.locator(".admin-members__folded .security-status");
      await expect(said.first()).toBeVisible();
      await expect(said.first()).toContainText(t("security.admin.none", {}, language));
      const lines = await said.evaluateAll((all) =>
        all.map((one) => {
          // The text itself, without the hidden label before it.
          const range = document.createRange();
          range.selectNodeContents(one.lastChild ?? one);
          return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
        }),
      );
      expect(Math.max(...lines)).toBe(1);
    });

    for (const name of WORDS) {
      test(`${name}: no word is broken in two`, async ({ page }) => {
        const one = SWEEP_PAGES.find((each) => each.name === name);
        if (one === undefined) throw new Error(`no sweep page ${name}`);
        const { world, extras } = readRouteSeed();
        await page.setViewportSize({ width: 1024, height: 900 });
        await signInAs(page, language);
        await one.prepare?.(page, world);
        await page.goto(one.path(world, extras));
        await one.ready(page, world, language);
        await expect(page.locator("main tbody tr").first()).toBeVisible();
        const found: string[] = [];
        for (const width of [900, 1024, ...WIDTHS]) {
          await page.setViewportSize({ width, height: 900 });
          await settle(page);
          found.push(...(await brokenWords(page)).map((word) => `${width} px: ${word}`));
          const past = await page
            .locator("main table")
            .first()
            .evaluate((table) => {
              const place = table.parentElement as HTMLElement;
              return table.getBoundingClientRect().right - place.getBoundingClientRect().right;
            });
          if (past > 1) found.push(`${width} px: the table is ${Math.round(past)} px too wide`);
        }
        expect(found).toEqual([]);
      });
    }

    for (const touch of [false, true]) {
      test.describe(touch ? "by touch" : "with a mouse", () => {
        test.use({ hasTouch: touch, isMobile: touch });

        // Beside the sidebar a tablet's list is narrower than a phone's: cards, not columns.
        test("saved analyses: whole words and Open or the name from 700 to 1100 px", async ({
          page,
        }) => {
          const one = SWEEP_PAGES.find((each) => each.name === "saved analyses");
          if (one === undefined) throw new Error("no sweep page saved analyses");
          const { world, extras } = readRouteSeed();
          await page.setViewportSize({ width: 1100, height: 900 });
          await signInAs(page, language);
          await one.prepare?.(page, world);
          await page.goto(one.path(world, extras));
          await one.ready(page, world, language);
          const row = page.locator(".analysis-table tbody tr").first();
          await expect(row).toBeVisible();
          const found: string[] = [];
          const looks = new Set<string>();
          for (const sidebar of ["expanded", "collapsed"]) {
            for (let width = 1100; width >= 700; width -= 25) {
              await page.setViewportSize({ width, height: 900 });
              await page.evaluate(
                () =>
                  new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn))),
              );
              const at = `${width} px, sidebar ${sidebar}`;
              found.push(...(await brokenWords(page)).map((word) => `${at}: ${word}`));
              const look = await row.evaluate((element) => {
                const table = element.closest("table") as HTMLElement;
                const place = table.parentElement as HTMLElement;
                const cards = getComputedStyle(element).display === "grid";
                const open = element.querySelector(".analysis-table__open") as HTMLElement;
                return {
                  cards,
                  open: open.getClientRects().length > 0,
                  past: table.getBoundingClientRect().right - place.getBoundingClientRect().right,
                };
              });
              if (look.past > 1) found.push(`${at}: ${Math.round(look.past)} px too wide`);
              if (look.cards && !look.open) found.push(`${at}: a card without Open`);
              looks.add(`${look.cards ? "cards" : "columns"}${look.open ? "" : " without Open"}`);
            }
            await page.setViewportSize({ width: 1100, height: 900 });
            await page.keyboard.press("ControlOrMeta+B");
          }
          expect(found).toEqual([]);
          expect([...looks].sort()).toEqual(["cards", "columns", "columns without Open"]);
        });
      });
    }

    for (const one of SAID) {
      test(`${one.name}: nothing vanishes with its column`, async ({ page }) => {
        await page.setViewportSize({ width: WIDTHS[0], height: 900 });
        await signInAs(page, language);
        await one.open(page, readRouteSeed().world, language);
        const row = page.getByRole("row").filter({ hasText: one.row });
        for (const width of [360, 390, 900, ...WIDTHS]) {
          await page.setViewportSize({ width, height: 900 });
          await settle(page);
          for (const text of one.texts(language)) {
            const shown = row.getByText(text, { exact: true }).filter({ visible: true });
            await expect(shown, `${width} px: ${text}`).toHaveCount(1);
          }
        }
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

test.describe("data sources with American dates", () => {
  test.use({ locale: "en-US" });

  test("the date keeps to its cell and a long name shows whole", async ({ page }) => {
    await page.setViewportSize({ width: WIDTHS[0], height: 900 });
    await signInAs(page, "en");
    await openSourceList(page, readRouteSeed().world, "en");
    const name = page.locator(".ds-table__lines").filter({ hasText: LONG_SOURCE });
    const cut = await name.evaluate((element) => element.scrollHeight - element.clientHeight);
    expect(cut, "px of the name cut off").toBeLessThanOrEqual(1);
    expect(await tooWide(page, { name: "", open: openSourceList, table: ".ds-table" })).toEqual([]);
  });
});

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`a table wider than its frame, ${colorScheme}`, () => {
    test.use({ colorScheme });

    test("keeps its actions in view on the surface of their row", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await signInAs(page, "en");
      await openSignInProviders(page, readRouteSeed().world, "en");
      const table = page.locator(".sso-table");
      await table.evaluate((element) => {
        (element as HTMLElement).style.minWidth = "1600px";
      });
      const frame = page.locator(".table-scroll").filter({ has: table });
      await expect(frame).toHaveAttribute("data-overflows");
      expect(await cutActions(page, 1440)).toEqual([]);

      /** The background of the first and of the last cell of a row. */
      const surfaces = (row: string) =>
        table.locator(row).evaluate((element) => {
          const surface = (one: Element) => getComputedStyle(one).backgroundColor;
          const cells = [...element.children].map(surface);
          return { first: cells[0], last: cells.at(-1), row: surface(element) };
        });
      const head = await surfaces("thead tr");
      expect(head.last).toBe(head.first);
      const rest = await surfaces("tbody tr:first-child");
      expect(rest.last).toBe(rest.row);
      expect(rest.last).not.toBe("rgba(0, 0, 0, 0)");

      // A row whose menu is open is tinted as a whole.
      await table.locator("tbody tr:first-child td:nth-child(2)").click({ button: "right" });
      await expect(page.getByRole("menu")).toBeVisible();
      const open = await surfaces("tbody tr:first-child");
      expect(open.last).toBe(open.first);
      expect(open.last).not.toBe(rest.last);
    });
  });
}
