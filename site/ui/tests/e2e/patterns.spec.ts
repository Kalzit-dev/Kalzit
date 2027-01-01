import { expect, test } from "@playwright/test";
import {
  chooseTheme,
  expectAxeClean,
  expectNoSidewaysScroll,
  layOutOnly,
  type RowRange,
  waitForExamples,
  watch,
} from "./support";

/**
 * The patterns and the page Accessibility (board UiSite, frames 8 and 10): every page clean once
 * wide and light in English and once narrow and dark in German, then what the examples do.
 */
const PAGES = [
  { en: "/patterns/", de: "/de/muster/", heading: ["Patterns", "Muster"] },
  { en: "/patterns/forms/", de: "/de/muster/formulare/", heading: ["Forms", "Formulare"] },
  { en: "/patterns/dialogs/", de: "/de/muster/dialoge/", heading: ["Dialogs", "Dialoge"] },
  {
    en: "/patterns/page-actions/",
    de: "/de/muster/aktionen-im-seitenkopf/",
    heading: ["Page header actions", "Aktionen im Seitenkopf"],
  },
  {
    en: "/patterns/empty-states/",
    de: "/de/muster/leere-zustaende/",
    heading: ["Empty states", "Leere Zustände"],
  },
  { en: "/patterns/errors/", de: "/de/muster/fehler/", heading: ["Errors", "Fehler"] },
  {
    en: "/accessibility/",
    de: "/de/barrierefreiheit/",
    heading: ["Accessibility", "Barrierefreiheit"],
  },
] as const;

const RUNS = [
  { locale: "en", width: 1280, theme: "light" },
  { locale: "de", width: 360, theme: "dark" },
] as const;

/**
 * The page Accessibility holds a live example, a document of its own, for each keyboard row (about
 * forty), too many for one test. Each part starts where the one before ends and the last has no
 * end, so a new row is always in one of them.
 */
const PARTS: RowRange[] = [{ from: 1, to: 14 }, { from: 15, to: 28 }, { from: 29 }];

for (const entry of PAGES) {
  for (const run of RUNS) {
    const path = entry[run.locale];
    for (const rows of entry.en === "/accessibility/" ? PARTS : [undefined]) {
      const part = rows === undefined ? "" : `, rows ${rows.from} to ${rows.to ?? "the last"}`;
      test(`${path} at ${run.width}, ${run.theme}${part}: clean`, async ({ page }) => {
        const seen = watch(page);
        await page.setViewportSize({ width: run.width, height: 900 });
        await chooseTheme(page, run.theme);
        if (rows !== undefined) await layOutOnly(page, rows);
        await page.goto(path);
        const name = entry.heading[run.locale === "en" ? 0 : 1];
        await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
        if (rows !== undefined) {
          // Exactly the rows of this part show; the others belong to the other parts.
          const all = await page.locator(".s-keyrow").count();
          expect(all).toBeGreaterThanOrEqual(rows.from);
          await expect(page.locator(".s-keyrow:visible")).toHaveCount(
            (rows.to ?? all) - rows.from + 1,
          );
        }
        await waitForExamples(page, rows);
        await expectNoSidewaysScroll(page);
        await expectAxeClean(page, rows);
        expect(seen.external).toEqual([]);
        expect(seen.errors).toEqual([]);
      });
    }
  }
}

test("Forms: a setting applies at once and its toast offers Undo, inside the example", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/patterns/forms/");
  const frame = page.frameLocator('iframe[data-example="pattern-instant"]');
  const toggle = frame.getByRole("switch", { name: "Show tips" });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(frame.getByText("Tips are on.")).toBeVisible();
  // The toast stays in the example's frame; the page itself shows none.
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
  await frame.getByRole("button", { name: "Undo" }).click();
  await expect(toggle).not.toBeChecked();
});

test("Dialogs: before something final the focus starts on Cancel", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/de/muster/dialoge/");
  const frame = page.frameLocator('iframe[data-example="pattern-confirm"]');
  await frame.getByRole("button", { name: "Dashboard löschen" }).click();
  const dialog = frame.getByRole("dialog", { name: "Dashboard löschen?" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Abbrechen" })).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("a pattern links each of its components to its page, shared files to their anchor", async ({
  page,
}) => {
  await page.goto("/patterns/dialogs/");
  const parts = page.locator("#components ~ ul a");
  await expect(parts.filter({ hasText: /^Dialog$/ })).toHaveAttribute(
    "href",
    "/components/dialog/",
  );
  await expect(parts.filter({ hasText: "ConfirmDialog" })).toHaveAttribute(
    "href",
    "/components/dialog/#confirm-dialog",
  );
  await page.getByRole("link", { name: /Next\s+Page header actions/ }).click();
  await expect(page).toHaveURL(/\/patterns\/page-actions\/$/);
});

test("Accessibility: every keyboard row has its example, and no gaps are listed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/accessibility/");
  const keyboard = page.locator(".s-keyrow");
  expect(await keyboard.count()).toBeGreaterThan(0);
  for (const row of await keyboard.all()) {
    await expect(row.locator("iframe[data-example]")).toHaveCount(1);
  }
  await expect(page.locator("#gaps ~ p").first()).toHaveText(
    "No open gap is listed at the moment.",
  );
  // A tab of the Tabs example moves with the arrow keys inside its frame. The frame is far down
  // the page and loads only when it is scrolled to.
  await page.locator('iframe[data-example="tabs"]').scrollIntoViewIfNeeded();
  const tabs = page.frameLocator('iframe[data-example="tabs"]');
  await tabs.getByRole("tab").first().click();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.getByRole("tab").nth(1)).toBeFocused();
});
