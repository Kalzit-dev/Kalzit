import type { Page } from "@playwright/test";
import { Api, regionDashboard, unique } from "./support/api";
import { type Language, t } from "./support/i18n";
import { expectPhoneClean } from "./support/phoneClean";
import { selectOption } from "./support/select";
import { expect, signInOwner, test } from "./support/test";
import { startEditing } from "./support/ui";

/**
 * A dashboard on a phone (docs/quality/ui/mobile-2026-12, M-12 and D7; board MobileNav, frame 4):
 * one row with the time range, "Filter" with the count of the variables, refresh and "…"; the
 * variables open as a sheet from below, everything else is in the menu.
 */

const PHONES = [
  { width: 360, height: 780 },
  { width: 390, height: 844 },
] as const;

/** Variables of every kind, with long names, more than a phone shows at once. */
function manyVariables(datasourceId: string): Record<string, unknown>[] {
  const region = regionDashboard("", datasourceId).variables as Record<string, unknown>[];
  return [
    ...region,
    {
      name: "channel",
      label: "Vertriebskanal einschließlich Rücksendungen und Umtausch",
      type: "custom",
      multi: true,
      options: ["Onlineshop Deutschland, Österreich und Schweiz", "Filiale", "Telefon"],
      current: ["Filiale"],
    },
    { name: "search", label: "Suchbegriff", type: "textbox" },
    { name: "live", label: "Nur aktive Kunden", type: "switch", onValue: "1", offValue: "0" },
    // Counts once a filter is set.
    { name: "free", label: "Freie Filter", type: "adhoc", datasourceId },
    ...["a", "b", "c", "d", "e", "f"].map((name) => ({
      name: `extra_${name}`,
      label: `Merkmal ${name}`,
      type: "custom",
      options: ["Ja", "Nein"],
    })),
  ];
}

async function dashboard(model: Record<string, unknown>): Promise<string> {
  const owner = await Api.owner();
  const answer = await owner.context.post(`/api/orgs/${owner.orgId}/dashboards`, {
    data: { model },
  });
  expect(answer.ok(), await answer.text()).toBe(true);
  const { id } = (await answer.json()) as { id: string };
  await owner.dispose();
  return id;
}

const filterName = (count: number, language: Language) =>
  t("common.filter.count", { count }, language);

/** Everything in the toolbar stands on one line, inside the window. */
async function expectOneRow(page: Page): Promise<void> {
  const boxes = await page
    .locator(".dash-toolbar button")
    .evaluateAll((buttons) =>
      buttons
        .map((button) => button.getBoundingClientRect())
        .map((box) => ({ middle: box.top + box.height / 2, left: box.left, right: box.right })),
    );
  expect(boxes.length).toBeGreaterThanOrEqual(3);
  const middles = boxes.map((box) => box.middle);
  expect(Math.max(...middles) - Math.min(...middles)).toBeLessThanOrEqual(1);
  expect(Math.min(...boxes.map((box) => box.left))).toBeGreaterThanOrEqual(0);
  expect(Math.max(...boxes.map((box) => box.right))).toBeLessThanOrEqual(
    page.viewportSize()?.width ?? 0,
  );
}

for (const viewport of PHONES) {
  for (const language of ["en", "de"] as const) {
    test.describe(language, () => {
      // The sign-in page follows the browser's language.
      test.use({ locale: language === "de" ? "de-DE" : "en-US" });

      test(`one row and the variables as a sheet at ${viewport.width} px in ${language}`, {
        tag: viewport.width === 360 && language === "de" ? "@smoke" : [],
      }, async ({ page, world }) => {
        const id = await dashboard({
          ...regionDashboard(unique("Bestellungen"), world.sourceId),
          variables: manyVariables(world.sourceId),
        });
        await page.setViewportSize(viewport);
        await signInOwner(page, language);
        await page.goto(`/dashboards/${id}`);
        await expect(page.getByRole("group", { name: "Sales" })).toBeVisible();
        await expectOneRow(page);
        await expectPhoneClean(page, viewport.width);

        const filter = page.getByRole("button", { name: filterName(10, language), exact: true });
        await filter.click();
        const sheet = page.getByRole("dialog", { name: t("common.filter.title", {}, language) });
        await expect(sheet).toBeVisible();
        await expectPhoneClean(page, viewport.width);

        // A choice applies at once, behind the sheet.
        const ran = page.waitForRequest(
          (request) =>
            request.url().includes("/panels/") &&
            (request.postData() ?? "").includes('"region":"West"'),
        );
        await selectOption(sheet.getByRole("combobox", { name: "Region", exact: true }), "West");
        await ran;

        // The values of a multi-value variable open above the sheet and can be reached.
        const picker = sheet.getByRole("button", { name: /Vertriebskanal/ });
        await picker.click();
        await page.getByRole("menuitemcheckbox", { name: "Telefon" }).click();
        await page.keyboard.press("Escape");
        await expect(picker).toContainText("Filiale, Telefon");

        // The editor of a free filter shows whole: nothing in it runs past its edge.
        await sheet
          .getByRole("button", { name: t("dashboards.filters.add", {}, language) })
          .click();
        const editor = page.locator(".filter-editor");
        await expect(editor).toBeVisible();
        expect(await editor.evaluate((box) => box.scrollWidth - box.clientWidth)).toBe(0);
        await page.keyboard.press("Escape");
        await expect(editor).toHaveCount(0);
        await page.keyboard.press("Escape");
        await expect(sheet).toHaveCount(0);
        await expect(filter).toBeFocused();
      });
    });
  }
}

for (const viewport of PHONES) {
  for (const language of ["en", "de"] as const) {
    test.describe(language, () => {
      test.use({ locale: language === "de" ? "de-DE" : "en-US" });

      test(`a tag's dashboards beside a variable stay inside the window, failed or not, at ${viewport.width} px in ${language}`, async ({
        page,
        world,
        consoleGuard,
      }) => {
        // The tag's list fails on purpose.
        consoleGuard.allow(/status of 500 .*\/dashboards\?tag=/);
        const tag = unique("team");
        const other = `${unique("Auftragseingang")} nach Vertriebsregion, Kundengruppe und Kalenderwoche`;
        const linkTitle = "Weitere Dashboards aus dem Bereich Vertrieb und Kundendienst";
        await dashboard({ ...regionDashboard(other, world.sourceId), tags: [tag] });
        const id = await dashboard({
          ...regionDashboard(unique("Bestellungen"), world.sourceId),
          links: [{ type: "dashboards", title: linkTitle, tag }],
        });
        await page.setViewportSize(viewport);
        await signInOwner(page, language);
        const list = (url: URL) =>
          url.pathname.endsWith("/dashboards") && url.searchParams.get("tag") === tag;
        await page.route(list, (route) =>
          route.fulfill({ status: 500, json: { error: { code: "internal", message: "down" } } }),
        );
        await page.goto(`/dashboards/${id}`);
        await expect(page.getByRole("group", { name: "Sales" })).toBeVisible();
        await expectOneRow(page);

        const more = page.getByRole("button", {
          name: t("toolbar.more", {}, language),
          exact: true,
        });
        const group = page.getByRole("group", { name: linkTitle, exact: true });
        const inside = async () => {
          const boxes = await group
            .locator("*")
            .evaluateAll((all) =>
              all.map((one) => one.getBoundingClientRect().toJSON() as DOMRect),
            );
          expect(Math.min(...boxes.map((box) => box.left))).toBeGreaterThanOrEqual(0);
          expect(Math.max(...boxes.map((box) => box.right))).toBeLessThanOrEqual(viewport.width);
          await expectPhoneClean(page, viewport.width);
        };
        await more.click();
        await group.scrollIntoViewIfNeeded();
        // The page asks again by itself a few times before it gives up.
        await expect(
          group.getByText(t("dashboardTools.links.loadFailed", {}, language)),
        ).toBeVisible({ timeout: 20_000 });
        await inside();

        await page.unroute(list);
        await group
          .getByRole("menuitem", { name: t("common.retry", {}, language), exact: true })
          .click();
        await more.click();
        await expect(group.getByRole("menuitem", { name: other })).toBeVisible();
        await inside();
      });
    });
  }
}

test("everything in the row, the sheets and the menu works from the keyboard", async ({
  page,
  world,
}) => {
  await page.setViewportSize(PHONES[0]);
  await signInOwner(page);
  await page.goto(`/dashboards/${world.dashboardId}`);
  await expect(page.getByRole("group", { name: "Sales" })).toBeVisible();

  const filter = page.getByRole("button", { name: filterName(1, "en"), exact: true });
  await filter.focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog", { name: t("common.filter.title") });
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(sheet.getByRole("combobox", { name: "Region" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(filter).toBeFocused();

  // The automatic refresh: from "…" to its sheet and back to "…".
  const more = page.getByRole("button", { name: t("toolbar.more"), exact: true });
  await more.focus();
  await page.keyboard.press("Enter");
  const auto = page.getByRole("menuitem", { name: new RegExp(`^${t("dashboards.refresh.auto")}`) });
  await auto.focus();
  await page.keyboard.press("Enter");
  const refresh = page.getByRole("dialog", { name: t("dashboards.refresh.auto") });
  await selectOption(refresh.getByRole("combobox"), t("toolbar.refresh.everyMinute"));
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await expect(
    page.getByRole("button", { name: new RegExp(t("toolbar.refresh.everyMinute")) }),
  ).toBeVisible();
  await expectOneRow(page);
});

test("a viewer without variables, TV mode and a panel alone keep their ways", async ({
  world,
  pageAs,
}) => {
  const id = await dashboard({
    ...regionDashboard(unique("Ohne Variablen"), world.sourceId),
    variables: [],
    panels: [{ id: "t", type: "text", title: "Note", grid: { x: 0, y: 0, w: 12, h: 6 } }],
  });
  const owner = await Api.owner();
  const member = await owner.createMember(unique("Vera"), "viewer");
  await owner.dispose();
  const page = await pageAs(member.email, member.password, { viewport: PHONES[0] });
  await page.goto(`/dashboards/${id}`);
  await expect(page.getByRole("article", { name: "Note" })).toBeVisible();
  await expect(page.locator(".filter-sheet-button")).toHaveCount(0);
  await expectOneRow(page);

  const more = page.getByRole("button", { name: t("toolbar.more"), exact: true });
  await more.click();
  const menu = page.getByRole("menu", { name: t("toolbar.more") });
  await expect(menu.getByRole("menuitem", { name: t("dashboards.edit"), exact: true })).toHaveCount(
    0,
  );
  await menu.getByRole("menuitem", { name: t("dashboardTools.view.tv"), exact: true }).click();
  await expectOneRow(page);
  await page.getByRole("button", { name: t("dashboardTools.view.exit"), exact: true }).click();

  // With variables too the time range in TV mode is whole; refresh is in the menu.
  await page.goto(`/dashboards/${world.dashboardId}?kiosk=tv`);
  await expect(page.getByRole("button", { name: filterName(1, "en"), exact: true })).toBeVisible();
  await expectOneRow(page);
  const range = page.locator(".time-picker__label");
  expect(await range.evaluate((text) => text.scrollWidth - text.clientWidth)).toBe(0);
  await more.click();
  const again = page.waitForRequest((request) => request.url().includes("/panels/"));
  await menu.getByRole("menuitem", { name: t("dashboards.refresh"), exact: true }).click();
  await again;

  // A panel shown alone keeps the dashboard's variables, behind the same button.
  await page.goto(`/dashboards/${world.dashboardId}?viewPanel=p1`);
  await page.getByRole("button", { name: filterName(1, "en"), exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: t("common.filter.title") }).getByRole("combobox", {
      name: "Region",
    }),
  ).toBeVisible();
});

test("at 768 px the toolbar keeps its bar, its split buttons and Edit", async ({ page, world }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await signInOwner(page);
  await page.goto(`/dashboards/${world.dashboardId}`);
  await expect(page.getByRole("region", { name: t("dashboards.variables.label") })).toBeVisible();
  await expect(page.locator(".filter-sheet-button")).toHaveCount(0);
  await expect(page.getByRole("button", { name: t("dashboards.edit"), exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: t("toolbar.time.back") }).first()).toBeVisible();
});

for (const viewport of PHONES) {
  for (const language of ["en", "de"] as const) {
    test.describe(language, () => {
      // The sign-in page follows the browser's language.
      test.use({ locale: language === "de" ? "de-DE" : "en-US" });

      test(`editing keeps the row, with Save at the lower edge, at ${viewport.width} px in ${language}`, async ({
        page,
        world,
      }) => {
        const title = unique("Umsatz und Bestellungen nach Region");
        const id = await dashboard(regionDashboard(title, world.sourceId));
        await page.setViewportSize(viewport);
        await signInOwner(page, language);
        await page.goto(`/dashboards/${id}`);
        await expect(page.getByRole("group", { name: "Sales" })).toBeVisible();
        const heading = page.locator(".breadcrumbs [aria-current='page']").first();
        const before = await heading.boundingBox();

        await startEditing(page, language);
        await expectOneRow(page);
        // The title has as much room as before: no badge beside it.
        expect((await heading.boundingBox())?.width).toBe(before?.width);

        const bar = page.getByRole("region", { name: t("common.saveBar.label", {}, language) });
        const save = bar.getByRole("button", { name: t("common.saveBar.save", {}, language) });
        await expect(save).toBeDisabled();
        await page
          .getByRole("button", { name: t("toolbar.more", {}, language), exact: true })
          .click();
        await page
          .getByRole("menuitem", { name: t("dashboardTools.rows.add", {}, language), exact: true })
          .click();
        await expect(save).toBeEnabled();
        const box = await bar.boundingBox();
        expect(Math.round((box?.y ?? 0) + (box?.height ?? 0))).toBe(viewport.height);
        await expectPhoneClean(page, viewport.width);

        await save.click();
        await page
          .getByRole("dialog")
          .getByRole("button", { name: t("dashboards.save.submit", {}, language), exact: true })
          .click();
        // Saved; editing goes on until it is finished from the menu, and the bar goes with it.
        await expect(save).toBeDisabled();
        await page
          .getByRole("button", { name: t("toolbar.more", {}, language), exact: true })
          .click();
        await page
          .getByRole("menuitem", { name: t("dashboards.doneEditing", {}, language), exact: true })
          .click();
        await expect(bar).toHaveCount(0);
        await expectOneRow(page);
      });
    });
  }
}
