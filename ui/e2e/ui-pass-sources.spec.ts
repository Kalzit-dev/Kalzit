import { join } from "node:path";
import { Api, fixturesDir, regionDashboard, unique } from "./support/api";
import { t } from "./support/i18n";
import { expect, signIn, signInOwner, test } from "./support/test";
import { loadSourceRow } from "./support/ui";

/**
 * The data source list of the 0.8.6 UI pass (docs/quality/ui/ui-pass-086.md, batch E): the table
 * fits its card with the full sidebar (UIP-2), and on a phone the toolbar's fields take the whole
 * width while the page's two buttons stay in one row (UIP-18).
 */
for (const width of [1280, 1024]) {
  test.describe(`the data source list at ${width} px`, () => {
    test.use({ viewport: { width, height: 900 }, locale: "de-DE" });

    test("the table fits its card and nothing scrolls sideways", async ({ page, world }) => {
      await signInOwner(page, "de");
      await page.goto("/data-sources");
      const table = page.getByRole("table");
      await loadSourceRow(page, table.getByText(world.sourceName, { exact: true }), "de");
      const sizes = await table.evaluate((element) => {
        const frame = element.parentElement as HTMLElement;
        return {
          frame: [frame.scrollWidth, frame.clientWidth],
          page: [document.documentElement.scrollWidth, document.documentElement.clientWidth],
        };
      });
      expect(sizes.frame[0]).toBeLessThanOrEqual(sizes.frame[1] ?? 0);
      expect(sizes.page[0]).toBeLessThanOrEqual(sizes.page[1] ?? 0);
    });
  });
}

// Final UI run FR-1: pages are capped on a wide screen, but the list with its side panel open
// takes the whole width, so the table beside the panel does not scroll sideways in its frame.
test.describe("the data source list at 2560 px with its side panel open", () => {
  test.use({ viewport: { width: 2560, height: 1440 }, locale: "de-DE" });

  test("takes the whole width, the table does not scroll sideways", async ({ page, world }) => {
    await signInOwner(page, "de");
    await page.goto("/data-sources");
    const table = page.getByRole("table");
    const name = table.getByText(world.sourceName, { exact: true });
    await loadSourceRow(page, name, "de");
    // A click on the row itself, beside its links and buttons, opens the panel.
    const cell = page.getByText(world.sourceName, { exact: true });
    await table.getByRole("row").filter({ has: cell }).dispatchEvent("click");
    await expect(page.locator(".ds-layout--drawer")).toBeVisible();
    // The panel may hold a table of its own: the list's table by its class.
    const sizes = await page.locator(".ds-table").evaluate((element) => {
      const frame = element.parentElement as HTMLElement;
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
      return {
        frame: [frame.scrollWidth, frame.clientWidth],
        page: (element.closest(".page") as HTMLElement).getBoundingClientRect().width,
        cap: 72 * rem,
      };
    });
    expect(sizes.page).toBeGreaterThan(sizes.cap);
    expect(sizes.frame[0]).toBeLessThanOrEqual(sizes.frame[1] ?? 0);
  });
});

test.describe("the data source list on a phone", () => {
  test.use({ viewport: { width: 360, height: 900 }, locale: "de-DE" });

  test("search and filter on one line, and one row of page actions", async ({ page }) => {
    await signInOwner(page, "de");
    await page.goto("/data-sources");
    const toolbar = page.getByRole("group", { name: t("datasources.filter.label", {}, "de") });
    await expect(toolbar.locator(".list-toolbar__end")).toBeVisible();
    const at = await toolbar.evaluate((element) => {
      const box = (selector: string) => {
        const found = (element.querySelector(selector) as HTMLElement).getBoundingClientRect();
        return { left: found.left, right: found.right, top: found.top, width: found.width };
      };
      return {
        row: element.getBoundingClientRect().toJSON() as DOMRect,
        search: box(".list-toolbar__search"),
        filter: box(".filter-sheet-button"),
        end: box(".list-toolbar__end"),
      };
    });
    // The search and the button with the filters share a line that spans the toolbar.
    expect(Math.abs(at.search.top - at.filter.top)).toBeLessThanOrEqual(1);
    expect(Math.abs(at.search.left - at.row.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(at.filter.right - at.row.right)).toBeLessThanOrEqual(1);
    // The test button spans the toolbar.
    expect(Math.abs(at.end.width - at.row.width)).toBeLessThanOrEqual(1);
    // Exact names: other specs make sources named after the trash ("Papierkorb ...").
    const add = page.getByRole("link", { name: t("datasources.add", {}, "de"), exact: true });
    const trash = page.getByRole("link", {
      name: t("datasources.trash.link", {}, "de"),
      exact: true,
    });
    const [a, b] = [await add.boundingBox(), await trash.boundingBox()];
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    if (a !== null && b !== null) {
      // One row, the primary last.
      expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(1);
      expect(a.x).toBeGreaterThan(b.x);
    }
  });
});

// Finding 800-9: the columns a narrow list leaves out are in the side panel's overview. A viewer
// has neither the "Access" nor the "History" tab, so nothing else says them.
for (const language of ["en", "de"] as const) {
  test.describe(`the data source list of a viewer, narrow, in ${language}`, () => {
    test.use({
      viewport: { width: 1920, height: 900 },
      locale: language === "de" ? "de-DE" : "en-GB",
    });

    test("what gives way as a column is in the overview", async ({ page }) => {
      const owner = await Api.owner();
      const name = unique("Lager");
      const team = unique("Vertrieb");
      let viewer: Awaited<ReturnType<Api["createMember"]>>;
      try {
        viewer = await owner.createMember(unique("Vera Quellen"), "viewer");
        const source = await owner.createSqliteSource(name, join(fixturesDir(), "sales.db"));
        const teamId = await owner.createTeam(team, [viewer.id]);
        await owner.grantQuery(teamId, source, "team");
        await owner.createDashboard(regionDashboard(unique("Bestand"), source));
      } finally {
        await owner.dispose();
      }
      // A new account starts in English, whatever the browser says.
      const own = await Api.signIn(viewer.email, viewer.password);
      try {
        const answer = await own.context.patch("/api/me/preferences", { data: { language } });
        expect(answer.status()).toBe(200);
      } finally {
        await own.dispose();
      }
      await signIn(page, viewer.email, viewer.password, language);
      await page.goto("/data-sources");
      const row = page.getByRole("table").getByRole("row").filter({ hasText: name });
      const columns = [
        { cell: row.locator(".ds-table__team"), term: "datasources.column.team" },
        { cell: row.locator(".ds-table__used"), term: "datasources.column.usedIn" },
        { cell: row.locator(".ds-table__date"), term: "datasources.column.changed" },
      ] as const;
      // The wide list says what this person gets.
      const listed: string[] = [];
      for (const { cell } of columns) {
        await expect(cell).toBeVisible();
        listed.push((await cell.textContent()) ?? "");
      }
      expect(listed[0]).toBe(team);
      expect(listed[1]).toBe(t("datasources.usedIn.one", {}, language));
      expect(listed[2]).toMatch(/\d/);

      await page.setViewportSize({ width: 1024, height: 900 });
      await page
        .getByRole("button", { name: t("datasources.detailsNamed", { name }, language) })
        .click();
      const panel = page.getByRole("complementary", { name });
      await expect(panel.getByRole("tab")).toHaveText([
        t("datasources.drawer.tab.overview", {}, language),
        t("datasources.drawer.tab.usage", {}, language),
      ]);
      for (const [index, { cell, term }] of columns.entries()) {
        await expect(cell).toBeHidden();
        const label = page.getByText(t(term, {}, language), { exact: true });
        const fact = panel.locator(".ds-facts > div").filter({ has: label });
        await expect(fact.locator("dd")).toBeVisible();
        await expect(fact.locator("dd")).toHaveText(listed[index] ?? "");
      }
    });
  });
}
