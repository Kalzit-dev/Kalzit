import { readFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import { baseUrl, unique } from "../support/api";
import { t } from "../support/i18n";
import { selectOption } from "../support/select";
import { expect, signInOwner, test } from "../support/test";
import {
  card,
  create,
  expectFailures,
  later,
  openEditing,
  panelMenu,
  plain,
  plainModel,
  save,
  saveButton,
  saveDialog,
  shownPanels,
  stored,
  storedPanels,
  submitOf,
  textPanel,
  widen,
  withOwner,
} from "./dash-kit";

test.use({ viewport: { width: 1600, height: 1000 } });

const button = (page: Page, key: string) =>
  page.getByRole("button", { name: t(key), exact: true });

const makeFolder = (name: string) =>
  withOwner(async (owner) => {
    const answer = await owner.context.post(`/api/orgs/${owner.orgId}/folders`, {
      data: { name, parentId: null },
    });
    expect(answer.ok(), await answer.text()).toBe(true);
    return ((await answer.json()) as { id: string }).id;
  });

/** Two clicks as a hand makes them: `gap` ms apart, on the same spot. */
async function twice(page: Page, target: Locator, gap: number) {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (box === null) throw new Error("nothing to click");
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.click(x, y);
  await later(gap);
  await page.mouse.click(x, y);
}

test("DASH-6a a folder chosen in the settings is still chosen after Cancel", async ({ page }) => {
  const id = await plain("Nur der Ordner");
  const name = unique("Ordner");
  await makeFolder(name);
  await signInOwner(page);
  await page.goto(`/dashboards/${id}/settings`);
  const field = page.getByRole("combobox", { name: t("dashboards.column.folder") });
  await selectOption(field, name);
  await button(page, "dashboards.settingsPage.save").click();
  await saveDialog(page)
    .getByRole("button", { name: t("dashboards.dialog.cancel"), exact: true })
    .click();
  await expect(saveDialog(page)).toHaveCount(0);
  await later(1_000);
  await expect(field, "the chosen folder is still in the form").toContainText(name);
});

test("DASH-6b title and folder: Cancel, then Save stores both", async ({ page }) => {
  const id = await plain("Titel und Ordner");
  const name = unique("Ordner");
  const folder = await makeFolder(name);
  const title = unique("Neuer Titel");
  await signInOwner(page);
  await page.goto(`/dashboards/${id}/settings`);
  await selectOption(page.getByRole("combobox", { name: t("dashboards.column.folder") }), name);
  await page.getByLabel(t("dashboards.settings.dashboardTitle"), { exact: true }).fill(title);
  await button(page, "dashboards.settingsPage.save").click();
  await saveDialog(page)
    .getByRole("button", { name: t("dashboards.dialog.cancel"), exact: true })
    .click();
  await expect(saveDialog(page)).toHaveCount(0);
  await later(1_000);
  await button(page, "dashboards.settingsPage.save").click();
  await submitOf(saveDialog(page)).click();
  await expect.poll(async () => (await stored(id)).model.title, "the title is saved").toBe(title);
  expect((await stored(id)).folderId, "the dashboard moved to the chosen folder too").toBe(folder);
});

test("DASH-7 a variable's new fixed values replace the old value in the bar", async ({ page }) => {
  const id = await plain("Neue feste Werte", {
    variables: [
      { name: "stage", label: "Stage", type: "custom", options: ["alpha", "beta"], current: "alpha" },
    ],
    panels: [
      {
        ...textPanel("p1", "First", { x: 0, y: 0, w: 8, h: 6 }),
        options: { mode: "markdown", content: "Stage is $stage" },
      },
    ],
  });
  await signInOwner(page);
  await openEditing(page, id);
  await button(page, "dashboards.settings").click();
  await page.getByRole("link", { name: t("dashboards.settingsPage.section.variables") }).click();
  const editor = page.locator("section.variable-editor").first();
  await editor
    .getByRole("textbox", { name: t("dashboards.variables.values") })
    .fill("gamma, delta");
  await button(page, "dashboards.editor.apply").click();
  await expect(card(page, "p1")).toBeVisible();
  await save(page);
  await expect.poll(async () => (await stored(id)).version).toBe(2);
  test.info().annotations.push({
    type: "stored",
    description: JSON.stringify((await stored(id)).model.variables),
  });
  await later(1_000);
  const box = page
    .getByRole("region", { name: t("dashboards.variables.label") })
    .getByRole("combobox", { name: "Stage" });
  const shown = (await box.textContent()) ?? "";
  expect(shown, "the bar shows a value the variable still has").toMatch(/gamma|delta/);
});

test("DASH-9 a dashboard far down the list is named in its playlist", async ({ page }) => {
  const title = unique("Zzz letzter Eintrag");
  const id = await create(plainModel(title));
  const name = unique("Liste mit spätem Eintrag");
  await withOwner(async (owner) => {
    const answer = await owner.context.post(`/api/orgs/${owner.orgId}/playlists`, {
      data: { name, intervalSeconds: 60, items: [{ type: "dashboard", dashboardId: id }] },
    });
    expect(answer.ok(), await answer.text()).toBe(true);
    for (let n = 0; n < 110; n += 1) {
      await owner.createDashboard({ ...plainModel(unique("Füller")), panels: [] });
    }
  });
  await signInOwner(page);
  await page.goto("/dashboards/playlists");
  await page.getByRole("button", { name: t("playlists.editNamed", { name }) }).click();
  const entry = page
    .getByRole("dialog", { name: t("playlists.editTitle") })
    .locator("ol.tool-list li")
    .first();
  await expect(entry).toBeVisible();
  await later(1_500);
  await expect(entry, "the entry shows the dashboard's title").toContainText(title);
});

test("DASH-10b an imported panel still follows its data source variable", async ({
  page,
  world,
}) => {
  const title = unique("Mit Quellenvariable");
  const id = await create(
    plainModel(title, {
      variables: [
        {
          name: "ds",
          label: "Source",
          type: "datasource",
          datasourceKind: "sqlite",
          current: world.sourceId,
        },
      ],
      panels: [
        {
          id: "p1",
          type: "table",
          title: "First",
          grid: { x: 0, y: 0, w: 12, h: 8 },
          targets: [
            {
              refId: "A",
              datasourceId: "$ds",
              query: { sql: "SELECT DISTINCT region FROM sales ORDER BY region" },
            },
          ],
        },
      ],
    }),
  );
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  await button(page, "toolbar.shareOptions").click();
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: t("dashboardTools.export") }).click();
  const text = readFileSync(await (await download).path(), "utf8");
  await page.goto("/dashboards?create=import");
  const dialog = page.getByRole("dialog", { name: t("dashboardTools.import.title") });
  await dialog.getByLabel(t("dashboardTools.import.text")).fill(text);
  await dialog
    .getByRole("button", { name: t("dashboardTools.import.check"), exact: true })
    .click();
  const confirm = dialog.getByRole("button", {
    name: t("dashboardTools.import.confirm"),
    exact: true,
  });
  await expect(confirm).toBeVisible();
  if (await confirm.isDisabled()) {
    const boxes = dialog.getByRole("combobox");
    for (let n = 0; n < (await boxes.count()); n += 1) {
      const box = boxes.nth(n);
      if ((await box.getAttribute("value")) === "") await selectOption(box, world.sourceId);
    }
  }
  await confirm.click();
  await expect(page).toHaveURL(/\/dashboards\/[0-9a-f-]{36}/);
  const made = /dashboards\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";
  const targets = (await stored(made)).model.panels[0]?.targets as { datasourceId: string }[];
  expect(targets[0]?.datasourceId, "the imported panel still follows the variable").toBe("$ds");
});

test("DASH-11 a failed delete does not show its error on the next playlist", async ({
  page,
  consoleGuard,
}) => {
  expectFailures(consoleGuard);
  const names = [unique("Löschen eins"), unique("Löschen zwei")] as const;
  await withOwner(async (owner) => {
    for (const name of names) {
      const answer = await owner.context.post(`/api/orgs/${owner.orgId}/playlists`, {
        data: { name, intervalSeconds: 60, items: [{ type: "tag", tag: "x" }] },
      });
      expect(answer.ok(), await answer.text()).toBe(true);
    }
  });
  await signInOwner(page);
  await page.route(/\/playlists\/[0-9a-f-]+$/, (route) =>
    route.request().method() === "DELETE"
      ? route.fulfill({ status: 500, contentType: "application/json", body: "{}" })
      : route.fallback(),
  );
  await page.goto("/dashboards/playlists");
  const dialog = page.getByRole("dialog").or(page.getByRole("alertdialog"));
  const failure = dialog.getByText(/went wrong/i);
  const open = async (name: string) => {
    await page.getByRole("button", { name: `Actions for ${name}` }).click();
    await page.getByRole("menuitem", { name: t("playlists.delete") }).click();
    await expect(dialog).toContainText(name);
  };
  await open(names[0]);
  await dialog.getByRole("button", { name: t("playlists.delete"), exact: true }).click();
  await expect(failure.first(), "the failed delete says so").toBeVisible();
  await dialog.getByRole("button", { name: t("dashboards.dialog.cancel"), exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await open(names[1]);
  await later(500);
  await expect(failure, "a playlist nobody tried to delete shows no error").toHaveCount(0);
});

for (const gap of [40, 90]) {
  test(`DASH-21 two clicks ${gap} ms apart on Create make one dashboard`, async ({ page }) => {
    const title = unique("Doppelt angelegt");
    await signInOwner(page);
    await page.goto("/dashboards?create=dashboard");
    const dialog = page.getByRole("dialog", { name: t("dashboards.new.title") });
    await dialog.getByLabel(t("dashboards.new.titleLabel")).fill(title);
    await twice(
      page,
      dialog.getByRole("button", { name: t("dashboards.new.create"), exact: true }),
      gap,
    );
    await expect(page).toHaveURL(/\/dashboards\/[0-9a-f-]{36}/);
    await later(1_000);
    const count = await withOwner(async (owner) => {
      const answer = await owner.context.get(
        `/api/orgs/${owner.orgId}/dashboards?q=${encodeURIComponent(title)}`,
      );
      return ((await answer.json()) as { items: unknown[] }).items.length;
    });
    expect(count, "one dashboard").toBe(1);
  });

  test(`DASH-21 two clicks ${gap} ms apart on Import make one dashboard`, async ({ page }) => {
    const title = unique("Doppelt importiert");
    await signInOwner(page);
    await page.goto("/dashboards?create=import");
    const dialog = page.getByRole("dialog", { name: t("dashboardTools.import.title") });
    await dialog
      .getByLabel(t("dashboardTools.import.text"))
      .fill(
        JSON.stringify({
          kalzit: "dashboard",
          exportVersion: 1,
          model: plainModel(title),
          datasources: [],
        }),
      );
    await dialog
      .getByRole("button", { name: t("dashboardTools.import.check"), exact: true })
      .click();
    const confirm = dialog.getByRole("button", {
      name: t("dashboardTools.import.confirm"),
      exact: true,
    });
    await expect(confirm).toBeEnabled();
    await twice(page, confirm, gap);
    await expect(page).toHaveURL(/\/dashboards\/[0-9a-f-]{36}/);
    const made = /dashboards\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";
    await expect(card(page, "p1")).toBeVisible();
    // The round trip: what was in the file is what is stored and shown.
    expect(await shownPanels(page)).toEqual(storedPanels((await stored(made)).model));
    const count = await withOwner(async (owner) => {
      const answer = await owner.context.get(
        `/api/orgs/${owner.orgId}/dashboards?q=${encodeURIComponent(title)}`,
      );
      return ((await answer.json()) as { items: unknown[] }).items.length;
    });
    expect(count, "one dashboard").toBe(1);
  });
}

test("DASH-19 an import names its data sources although they load slowly", async ({
  page,
  world,
}) => {
  const title = unique("Langsame Quellen");
  await signInOwner(page);
  await page.route(/\/datasources(\?.*)?$/, async (route) => {
    await later(4_000);
    await route.fallback().catch(() => undefined);
  });
  await page.goto("/dashboards?create=import");
  const dialog = page.getByRole("dialog", { name: t("dashboardTools.import.title") });
  const model = plainModel(title, {
    panels: [
      {
        id: "p1",
        type: "table",
        title: "First",
        grid: { x: 0, y: 0, w: 12, h: 8 },
        targets: [
          { refId: "A", datasourceId: world.sourceId, query: { sql: "SELECT 1 AS one" } },
        ],
      },
    ],
  });
  await dialog.getByLabel(t("dashboardTools.import.text")).fill(
    JSON.stringify({
      kalzit: "dashboard",
      exportVersion: 1,
      model,
      datasources: [{ id: world.sourceId, kind: "sqlite", name: "Sales" }],
    }),
  );
  await dialog
    .getByRole("button", { name: t("dashboardTools.import.check"), exact: true })
    .click();
  const confirm = dialog.getByRole("button", {
    name: t("dashboardTools.import.confirm"),
    exact: true,
  });
  await expect(confirm).toBeVisible();
  await later(6_000);
  await expect(
    dialog.getByRole("combobox").first(),
    "the very same data source is chosen once the list is there",
  ).toHaveAttribute("value", world.sourceId);
});

test("DASH-25 Undo of a duplicated panel puts the panels below back", async ({ page }) => {
  const id = await create({
    ...plainModel(unique("Duplikat zurück")),
    panels: [
      textPanel("p1", "One", { x: 0, y: 0, w: 8, h: 6 }),
      textPanel("p2", "Two", { x: 0, y: 6, w: 8, h: 6 }),
    ],
  });
  await signInOwner(page);
  await openEditing(page, id);
  const before = await shownPanels(page);
  await panelMenu(page, "p1", /^Duplicate “/);
  await expect.poll(async () => (await shownPanels(page)).length).toBe(3);
  await page.locator(".toast").getByRole("button", { name: t("common.undo") }).click();
  await expect.poll(async () => (await shownPanels(page)).length).toBe(2);
  await later(1_000);
  expect(await shownPanels(page), "the layout is as before the duplicate").toEqual(before);
});

test("DASH-26 the list of versions stays when reading it again fails", async ({
  page,
  context,
  consoleGuard,
}) => {
  expectFailures(consoleGuard);
  const id = await plain("Verlauf bleibt");
  await signInOwner(page);
  await page.goto(`/dashboards/${id}/versions`);
  const row = page.getByText(/Version 1\b/).first();
  await expect(row).toBeVisible();
  let failed = 0;
  await page.route(/\/versions(\?.*)?$/, (route) => {
    failed += 1;
    return route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
  });
  await context.setOffline(true);
  await later(1_000);
  await context.setOffline(false);
  await expect.poll(() => failed, "the list was read again").toBeGreaterThan(2);
  await later(1_500);
  await expect(row, "the versions read before are still listed").toBeVisible();
});

test("DASH-27 the list of dashboards stays when reading it again fails", async ({
  page,
  context,
  consoleGuard,
}) => {
  expectFailures(consoleGuard);
  const title = unique("Liste bleibt");
  await create(plainModel(title));
  await signInOwner(page);
  await page.goto(`/dashboards?q=${encodeURIComponent(title)}`);
  const row = page.getByRole("link", { name: title }).first();
  await expect(row).toBeVisible();
  let failed = 0;
  await page.route(/\/api\/orgs\/[^/]+\/dashboards\?/, (route) => {
    failed += 1;
    return route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
  });
  await context.setOffline(true);
  await later(1_000);
  await context.setOffline(false);
  await expect.poll(() => failed, "the list was read again").toBeGreaterThan(2);
  await later(1_500);
  await expect(row, "the dashboards read before are still listed").toBeVisible();
});

test("DASH-35 a public link follows the dashboard and a snapshot stays as it was", async ({
  page,
  browser,
}) => {
  const title = unique("Teilen ganz");
  const id = await create(plainModel(title));
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  await button(page, "toolbar.shareButton").click();
  const dialog = page.getByRole("dialog", { name: t("sharing.dialog.title", { name: title }) });
  await dialog.getByRole("tab", { name: t("sharing.tab.public") }).click();
  await dialog.getByRole("button", { name: t("sharing.public.create") }).click();
  const address = dialog.getByRole("textbox", { name: t("sharing.public.address"), exact: true });
  await expect(address).toHaveCount(1);
  const url = await address.inputValue();
  const frozen = await withOwner(async (owner) => {
    const now = Date.now();
    const answer = await owner.context.post(
      `/api/orgs/${owner.orgId}/dashboards/${id}/snapshots`,
      {
        data: {
          title: unique("Stand"),
          public: false,
          timeRange: { from: now - 3_600_000, to: now },
          expiresAt: now + 5 * 86_400_000,
        },
      },
    );
    expect(answer.status(), await answer.text()).toBe(201);
    return ((await answer.json()) as { id: string }).id;
  });
  await openEditing(page, id);
  const width = await widen(page, "p1");
  await panelMenu(page, "p2", /^Delete “/);
  await expect(saveButton(page)).toBeEnabled();
  await save(page);
  await expect.poll(async () => (await stored(id)).version).toBe(2);
  const visitor = await browser.newContext({ baseURL: baseUrl(), locale: "en-US" });
  const outside = await visitor.newPage();
  await outside.setViewportSize({ width: 1600, height: 1000 });
  await outside.goto(url);
  await expect(outside.getByRole("article", { name: "First" })).toBeVisible();
  await expect(outside.getByRole("article", { name: "Second" })).toHaveCount(0);
  await visitor.close();
  expect((await stored(id)).model.panels.find((p) => p.id === "p1")?.grid.w).toBe(width);
  await page.goto(`/dashboards/${id}/snapshots/${frozen}`);
  await expect(page.getByRole("article", { name: "First" })).toBeVisible();
  await expect(page.getByRole("article", { name: "Second" })).toBeVisible();
});

test("DASH-36 a link shared in the organization opens with its variable and range", async ({
  page,
  pageAs,
}) => {
  const title = unique("Intern geteilt");
  const id = await plain(title, {
    title,
    variables: [
      { name: "stage", label: "Stage", type: "custom", options: ["alpha", "beta"], current: "alpha" },
    ],
  });
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  await selectOption(
    page
      .getByRole("region", { name: t("dashboards.variables.label") })
      .getByRole("combobox", { name: "Stage" }),
    "beta",
  );
  await button(page, "toolbar.shareButton").click();
  const link = await page
    .getByRole("textbox", { name: t("sharing.org.link"), exact: true })
    .inputValue();
  const viewer = await withOwner((owner) => owner.createMember(unique("Vera"), "viewer"));
  const other = await pageAs(viewer.email, viewer.password);
  await other.goto(link);
  await expect(card(other, "p1")).toBeVisible();
  await expect(
    other
      .getByRole("region", { name: t("dashboards.variables.label") })
      .getByRole("combobox", { name: "Stage" }),
  ).toContainText("beta");
});
