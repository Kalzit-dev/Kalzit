import type { Page } from "@playwright/test";
import { Api, regionDashboard, unique } from "./support/api";
import { type Language, t } from "./support/i18n";
import { expectPhoneClean } from "./support/phoneClean";
import { selectOption } from "./support/select";
import { expect, signInOwner, test } from "./support/test";
import { dashboardSave, startEditing } from "./support/ui";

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

/** The time range's text has its room: no word cut, no line below the button's edge. */
async function expectRangeWhole(page: Page): Promise<void> {
  const cut = () =>
    page.locator(".time-picker__label").evaluate((label) => {
      const room = label.getBoundingClientRect();
      const button = label.closest("button")?.getBoundingClientRect() ?? room;
      const text = document.createRange();
      const shown = [label, ...label.children].filter(
        (one) => one.children.length === 0 && one.getClientRects().length > 0,
      );
      return shown
        .map((one) => {
          text.selectNodeContents(one);
          return text.getBoundingClientRect();
        })
        .filter(
          (box) =>
            box.width === 0 ||
            box.width > room.width + 0.5 ||
            box.top < button.top ||
            box.bottom > button.bottom,
        ).length;
    });
  await expect.poll(cut, { message: "the time range is cut" }).toBe(0);
}

const filterName = (count: number, language: Language) =>
  t("common.filter.count", { count }, language);

/**
 * Everything in the toolbar stands on one line, inside the window, and looks like one kind of
 * control: the same frame, corners and height, no corner cut; and the time range is whole.
 */
async function expectOneRow(page: Page): Promise<void> {
  await expect(page.locator(".dash-toolbar__tools button").first()).toBeVisible();
  // What is on screen: a panel shown alone keeps its Edit in the menu here, the button hidden.
  const looks = await page.locator(".dash-toolbar__tools button:visible").evaluateAll((buttons) =>
    buttons.map((button) => {
      const style = getComputedStyle(button);
      return [
        style.borderRadius,
        style.borderWidth,
        style.borderColor,
        Math.round(button.getBoundingClientRect().height),
      ].join(" / ");
    }),
  );
  expect(new Set(looks).size, looks.join("; ")).toBe(1);
  await expectRangeWhole(page);
  const boxes = await page
    .locator(".dash-toolbar button:visible")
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
        const editor = page.getByRole("dialog", {
          name: t("dashboards.filters.addTitle", { label: "Freie Filter" }, language),
        });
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

for (const language of ["en", "de"] as const) {
  test.describe(language, () => {
    test.use({ locale: language === "de" ? "de-DE" : "en-US" });

    test(`every time range stands whole at 360 px beside a two-digit count in ${language}`, async ({
      page,
      world,
    }) => {
      const id = await dashboard({
        ...regionDashboard(unique("Bestellungen"), world.sourceId),
        variables: manyVariables(world.sourceId),
        refreshSeconds: 1800,
        refreshIntervals: [1800],
      });
      await page.setViewportSize(PHONES[0]);
      await signInOwner(page, language);
      const ranges = [
        ["now-6h", "now"],
        ["now-15m", "now"],
        ["now-90d", "now"],
        ["now/fQ", "now"],
        ["now-1fQ/fQ", "now-1fQ/fQ"],
        ["now-2d/d", "now-2d/d"],
        ["now-36h", "now-12h"],
        ["2026-10-20T08:00:00.000Z", "2026-12-21T22:30:00.000Z"],
      ] as const;
      for (const [from, to] of ranges) {
        const range = new URLSearchParams({ from, to });
        await page.goto(`/dashboards/${id}?${range.toString()}`);
        // The panel's heading: a range may have no data to draw.
        await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
        await expect(
          page.getByRole("button", { name: filterName(10, language), exact: true }),
        ).toBeVisible();
        await test.step(`${from} to ${to}`, () => expectOneRow(page));
      }
    });

    test(`"…" is a sheet that stands whole at 360 x 640 in ${language}`, async ({
      page,
      world,
    }) => {
      await page.setViewportSize({ width: 360, height: 640 });
      await signInOwner(page, language);
      // Through the list, as Back is the app's own only within the app.
      await page.goto(`/dashboards?q=${encodeURIComponent(world.dashboardTitle)}`);
      await page.locator(`a.dashboard-row__link[href$="${world.dashboardId}"]`).click();
      await expect(page.getByRole("group", { name: "Sales" })).toBeVisible();
      const more = page.getByRole("button", { name: t("toolbar.more", {}, language), exact: true });
      await more.click();
      const sheet = page.getByRole("dialog", { name: t("toolbar.more", {}, language) });
      await expect(sheet).toBeVisible();
      const box = await sheet.boundingBox();
      expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
      expect(Math.round((box?.y ?? 0) + (box?.height ?? 0))).toBe(640);
      expect(box?.width).toBe(360);
      for (const key of ["toolbar.time.controls", "toolbar.view", "toolbar.share"] as const) {
        await expect(sheet.getByRole("group", { name: t(key, {}, language) })).toHaveCount(1);
      }
      // A step leaves the sheet open for the next one; its heading names the new range.
      const back = sheet.getByRole("menuitem", { name: t("toolbar.time.back", {}, language) });
      await back.click();
      await back.click();
      await expect(sheet.getByText("now-18h – now-12h")).toBeVisible();
      await expectPhoneClean(page, 360);

      // The first entry is there at once, the last one a key away.
      const items = sheet.locator('[role^="menuitem"]');
      await expect(items.first()).toBeInViewport({ ratio: 1 });
      await page.keyboard.press("End");
      await expect(items.last()).toBeFocused();
      await expect(items.last()).toBeInViewport({ ratio: 1 });
      await page.keyboard.press("Tab");
      await expect(
        sheet.getByRole("button", { name: t("common.dialog.close", {}, language), exact: true }),
      ).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(items.first()).toBeFocused();
      await page.goBack();
      await expect(sheet).toHaveCount(0);
      await expect(more).toBeFocused();
      await expect(page).toHaveURL(new RegExp(`/dashboards/${world.dashboardId}`));
    });
  });
}

/** Save stands whole in the window, and nothing lies over it. */
async function expectSaveReachable(page: Page, language: Language): Promise<void> {
  const save = dashboardSave(page, language);
  await expect(save).toBeEnabled();
  await expect(save).toBeInViewport({ ratio: 1 });
  await save.click({ trial: true });
}

/** Two dates with their times: the longest name a range has. */
const LONG_RANGE = "from=2026-10-20T08:00:00.000Z&to=2026-12-21T22:30:00.000Z";

const SMALL_WINDOWS = [
  { name: "320 px wide", width: 320, height: 568 },
  { name: "a phone held sideways", width: 667, height: 375 },
  { name: "a window shortened by the on-screen keyboard", width: 360, height: 380 },
] as const;

for (const { name, ...size } of SMALL_WINDOWS) {
  for (const language of ["en", "de"] as const) {
    test.describe(language, () => {
      test.use({ locale: language === "de" ? "de-DE" : "en-US" });

      test(`nothing is cut and Save is in reach: ${name}, in ${language}`, async ({
        page,
        world,
      }) => {
        const id = await dashboard({
          ...regionDashboard(unique("Bestellungen"), world.sourceId),
          variables: manyVariables(world.sourceId),
        });
        await page.setViewportSize(size);
        await signInOwner(page, language);
        await page.goto(`/dashboards/${id}?${LONG_RANGE}`);
        await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
        await expect(
          page.getByRole("button", { name: filterName(10, language), exact: true }),
        ).toBeVisible();
        await expectOneRow(page);
        await expectPhoneClean(page, size.width);

        // The range alone is something to save, so the bar has all its buttons.
        await startEditing(page, language);
        await expectOneRow(page);
        await expectSaveReachable(page, language);
        await expectPhoneClean(page, size.width);

        const more = page.getByRole("button", {
          name: t("toolbar.more", {}, language),
          exact: true,
        });
        await more.click();
        const menu = page.getByRole("dialog", { name: t("toolbar.more", {}, language) });
        const items = menu.locator('[role^="menuitem"]');
        await expect(items.first()).toBeInViewport({ ratio: 1 });
        // Refresh has no button in the narrowest row; it is always in the sheet.
        await expect(
          menu.getByRole("menuitem", { name: t("dashboards.refresh", {}, language), exact: true }),
        ).toHaveCount(1);
        await expectPhoneClean(page, size.width);
        await page.keyboard.press("End");
        await expect(items.last()).toBeInViewport({ ratio: 1 });
        await page.keyboard.press("Escape");

        // The field someone types into stays in sight, and what was typed counts.
        await page.getByRole("button", { name: filterName(10, language), exact: true }).click();
        const sheet = page.getByRole("dialog", { name: t("common.filter.title", {}, language) });
        const field = sheet.getByRole("textbox", { name: "Suchbegriff" });
        await field.click();
        await field.fill("Nord");
        await expect(field).toBeInViewport({ ratio: 1 });
        await expectPhoneClean(page, size.width);
        await page.keyboard.press("Escape");
        await expect(sheet).toHaveCount(0);
        // Two changes make the bar's text longer than the window: it shortens, the buttons stay.
        await expectSaveReachable(page, language);
        await expectPhoneClean(page, size.width);

        // Discard puts the range and the value back and leaves nothing to save.
        await page
          .getByRole("button", { name: t("common.saveBar.discard", {}, language), exact: true })
          .click();
        await expect(page.getByText(t("common.saveBar.none", {}, language))).toBeVisible();
        await expect(page).not.toHaveURL(/from=/);
        await expectOneRow(page);
      });
    });
  }
}

test("the dashboard's links are reachable in TV mode and for a panel shown alone", async ({
  page,
  world,
}) => {
  const id = await dashboard({
    ...regionDashboard(unique("Bestellungen"), world.sourceId),
    links: [{ type: "url", title: "Betriebshandbuch der Bestellannahme", url: "/explore" }],
  });
  await page.setViewportSize(PHONES[0]);
  await signInOwner(page);
  const link = page.getByRole("menuitem", { name: "Betriebshandbuch der Bestellannahme" });

  await page.goto(`/dashboards/${id}?kiosk=tv`);
  await expect(page.getByRole("group", { name: "Sales" })).toBeVisible();
  await page.getByRole("button", { name: t("toolbar.more"), exact: true }).click();
  await expect(link).toHaveAttribute("href", /\/explore$/);

  await page.goto(`/dashboards/${id}?viewPanel=p1`);
  await expectOneRow(page);
  await page.getByRole("button", { name: t("dashboardTools.links.menu"), exact: true }).click();
  await expect(link).toHaveAttribute("href", /\/explore$/);
  await expectPhoneClean(page, PHONES[0].width);
});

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
  // TV mode's own row, not the one that is just going.
  const exit = page.getByRole("button", { name: t("dashboardTools.view.exit"), exact: true });
  await expect(exit).toBeVisible();
  await expectOneRow(page);
  await exit.click();

  // With variables too the time range in TV mode is whole; refresh is in the menu.
  await page.goto(`/dashboards/${world.dashboardId}?kiosk=tv`);
  await expect(page.getByRole("button", { name: filterName(1, "en"), exact: true })).toBeVisible();
  await expectOneRow(page);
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
  await expect(
    page.getByRole("button", { name: t("dashboards.refresh.auto"), exact: true }),
  ).toBeVisible();
  // One row: the steps of the time range are in "More", where the row has no room for them.
  await expect(page.getByRole("button", { name: t("toolbar.time.back") })).toHaveCount(0);
  await page.getByRole("button", { name: t("toolbar.more"), exact: true }).click();
  await expect(page.getByRole("menuitem", { name: t("toolbar.time.back") })).toBeVisible();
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
