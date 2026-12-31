import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { Api, unique } from "../support/api";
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
  saveDialog,
  stored,
  submitOf,
  withOwner,
} from "./dash-kit";

test.use({ viewport: { width: 1600, height: 1000 } });

const settingsButton = (page: Page, key: string) =>
  page.getByRole("button", { name: t(key), exact: true });

test("DASH-6 the folder chosen in the settings is stored after Cancel and Save again", async ({
  page,
}) => {
  const id = await plain("In einen Ordner");
  const name = unique("Zielordner");
  const folder = await withOwner(async (owner) => {
    const answer = await owner.context.post(`/api/orgs/${owner.orgId}/folders`, {
      data: { name, parentId: null },
    });
    expect(answer.ok(), await answer.text()).toBe(true);
    return ((await answer.json()) as { id: string }).id;
  });
  await signInOwner(page);
  await page.goto(`/dashboards/${id}/settings`);
  const field = page.getByRole("combobox", { name: t("dashboards.column.folder") });
  await selectOption(field, name);
  await expect(field).toContainText(name);
  await settingsButton(page, "dashboards.settingsPage.save").click();
  const dialog = saveDialog(page);
  await dialog.getByRole("button", { name: t("dashboards.dialog.cancel"), exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(field, "the chosen folder is still in the form after Cancel").toContainText(name);
  await settingsButton(page, "dashboards.settingsPage.save").click();
  await submitOf(dialog).click();
  await expect(dialog).toHaveCount(0);
  expect((await stored(id)).folderId, "the dashboard moved").toBe(folder);
});

const VARIABLE = {
  name: "stage",
  label: "Stage",
  type: "custom",
  options: ["alpha", "beta"],
  current: "alpha",
};

async function applyValues(page: Page, field: string, text: string) {
  const editor = page.locator("section.variable-editor").first();
  await editor.getByRole("textbox", { name: t(field) }).fill(text);
  await settingsButton(page, "dashboards.editor.apply").click();
  await expect(card(page, "p1")).toBeVisible();
}

test("DASH-7a a variable's new fixed values replace the old value in the bar", async ({ page }) => {
  const id = await plain("Neue feste Werte", { variables: [VARIABLE] });
  await signInOwner(page);
  await openEditing(page, id);
  await page.goto(`/dashboards/${id}`);
  await page.getByRole("button", { name: t("dashboards.edit"), exact: true }).first().click();
  await page.getByRole("button", { name: t("dashboards.settings"), exact: true }).click();
  await page.getByRole("link", { name: t("dashboards.settingsPage.section.variables") }).click();
  const editor = page.locator("section.variable-editor").first();
  await editor.getByRole("textbox", { name: t("dashboards.variables.default") }).fill("gamma");
  await applyValues(page, "dashboards.variables.values", "gamma, delta");
  await save(page);
  await expect.poll(async () => (await stored(id)).version).toBe(2);
  const bar = page.getByRole("region", { name: t("dashboards.variables.label") });
  const box = bar.getByRole("combobox", { name: "Stage" });
  await expect(box).toBeVisible();
  await expect(box, "the bar shows a value the variable has").toContainText("gamma");
});

test("DASH-7b a constant's new value reaches the panels at once", async ({ page, world }) => {
  const id = await create(
    plainModel(unique("Neue Konstante"), {
      variables: [{ name: "place", type: "constant", current: "Nord" }],
      panels: [
        {
          id: "p1",
          type: "table",
          title: "First",
          grid: { x: 0, y: 0, w: 12, h: 8 },
          targets: [
            {
              refId: "A",
              datasourceId: world.sourceId,
              query: { sql: "SELECT DISTINCT region FROM sales WHERE region = $place" },
            },
          ],
        },
      ],
    }),
  );
  await signInOwner(page);
  await page.goto(`/dashboards/${id}`);
  await expect(card(page, "p1").getByRole("cell", { name: "Nord", exact: true })).toBeVisible();
  await page.getByRole("button", { name: t("dashboards.edit"), exact: true }).first().click();
  await page.getByRole("button", { name: t("dashboards.settings"), exact: true }).click();
  await page.getByRole("link", { name: t("dashboards.settingsPage.section.variables") }).click();
  await applyValues(page, "dashboards.variables.constantValue", "West");
  await save(page);
  await expect.poll(async () => (await stored(id)).version).toBe(2);
  await expect(
    card(page, "p1").getByRole("cell", { name: "West", exact: true }),
    "the panel runs with the new constant",
  ).toBeVisible();
});

test("DASH-8 Enter in the tag field adds the tag instead of closing the playlist", async ({
  page,
}) => {
  const name = unique("Liste mit Tag");
  await signInOwner(page);
  await page.goto("/dashboards/playlists");
  await page
    .getByRole("button", { name: t("playlists.new"), exact: true })
    .or(page.getByRole("button", { name: t("playlists.createFirst"), exact: true }))
    .first()
    .click();
  const dialog = page.getByRole("dialog", { name: t("playlists.new") });
  await dialog.getByRole("textbox", { name: t("playlists.name"), exact: true }).fill(name);
  const tag = dialog.getByRole("textbox", { name: t("playlists.addTag"), exact: true });
  await tag.fill("umsatz");
  await tag.press("Enter");
  await later(1_500);
  const lists = await withOwner(async (owner) => {
    const answer = await owner.context.get(`/api/orgs/${owner.orgId}/playlists?limit=200`);
    return ((await answer.json()) as { items: { name: string; items: unknown[] }[] }).items;
  });
  const made = lists.find((list) => list.name === name);
  expect(
    made === undefined || made.items.length > 0,
    "Enter saved and closed the playlist and dropped the typed tag",
  ).toBe(true);
});

test("DASH-9 an older dashboard in a playlist is named, not shown by its id", async ({ page }) => {
  const title = unique("Alter Eintrag");
  const id = await create(plainModel(title));
  const name = unique("Liste mit altem Eintrag");
  await withOwner(async (owner) => {
    const answer = await owner.context.post(`/api/orgs/${owner.orgId}/playlists`, {
      data: { name, intervalSeconds: 60, items: [{ type: "dashboard", dashboardId: id }] },
    });
    expect(answer.ok(), await answer.text()).toBe(true);
    for (let n = 0; n < 60; n += 1) {
      await owner.createDashboard({ ...plainModel(unique("Füller")), panels: [] });
    }
  });
  await signInOwner(page);
  await page.goto("/dashboards/playlists");
  await page.getByRole("button", { name: t("playlists.editNamed", { name }) }).click();
  const dialog = page.getByRole("dialog", { name: t("playlists.editTitle") });
  const entry = dialog.locator("ol.tool-list li").first();
  await expect(entry).toBeVisible();
  await later(1_500);
  await expect(entry, "the entry shows the dashboard's title").toContainText(title);
});

test("DASH-10 an exported dashboard with a data source variable imports with it intact", async ({
  page,
  world,
}) => {
  const title = unique("Mit Quellenvariable");
  const id = await create(
    plainModel(title, {
      variables: [
        { name: "ds", label: "Source", type: "datasource", datasourceKind: "sqlite", current: world.sourceId },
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
  await expect(card(page, "p1").getByRole("cell", { name: "Nord", exact: true })).toBeVisible();
  await page.getByRole("button", { name: t("toolbar.shareOptions"), exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: t("dashboardTools.export") }).click();
  const text = readFileSync(await (await download).path(), "utf8");
  await page.goto("/dashboards?create=import");
  const dialog = page.getByRole("dialog", { name: t("dashboardTools.import.title") });
  await dialog.getByLabel(t("dashboardTools.import.text")).fill(text);
  await dialog.getByRole("button", { name: t("dashboardTools.import.check"), exact: true }).click();
  await expect(
    dialog.getByText(t("dashboardTools.import.checked", { title })),
    "the file is accepted",
  ).toBeVisible();
  await expect(
    dialog.getByText("$ds", { exact: true }),
    "the variable is not asked for as if it were a data source",
  ).toHaveCount(0);
  await dialog
    .getByRole("button", { name: t("dashboardTools.import.confirm"), exact: true })
    .click();
  await expect(page).toHaveURL(/\/dashboards\/[0-9a-f-]{36}/);
  const made = /dashboards\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";
  const target = (await stored(made)).model.panels[0]?.targets as { datasourceId: string }[];
  expect(target[0]?.datasourceId, "the panel still follows the variable").toBe("$ds");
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
  const dialog = page.getByRole("dialog", { name: t("playlists.deleteTitle") });
  const open = (name: string) =>
    page
      .locator("li")
      .filter({ hasText: name })
      .getByRole("button", { name: /delete/i })
      .click();
  await open(names[0]);
  await dialog.getByRole("button", { name: t("playlists.delete"), exact: true }).click();
  await expect(dialog.getByRole("alert").filter({ hasText: /\S/ })).toBeVisible();
  await dialog.getByRole("button", { name: t("dashboards.dialog.cancel"), exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await open(names[1]);
  await expect(dialog).toContainText(names[1]);
  await expect(
    dialog.getByRole("alert").filter({ hasText: /\S/ }),
    "a playlist nobody tried to delete shows no error",
  ).toHaveCount(0);
});

test("DASH-12 a variable added after removing one gets a free name", async ({ page }) => {
  const one = (name: string) => ({ name, type: "custom", options: ["a"], current: "a" });
  const id = await plain("Freier Name", { variables: [one("var1"), one("var2")] });
  await signInOwner(page);
  await page.goto(`/dashboards/${id}/settings?section=variables`);
  const names = page.getByRole("textbox", { name: t("dashboards.variables.name"), exact: true });
  await expect(names).toHaveCount(2);
  await page.getByRole("button", { name: t("dashboards.variables.remove", { name: "var1" }) }).click();
  await expect(names).toHaveCount(1);
  await page.getByRole("button", { name: t("dashboards.variables.add"), exact: true }).click();
  await expect(names).toHaveCount(2);
  expect(await names.nth(1).inputValue(), "the name is not taken already").not.toBe("var2");
});

test("DASH-13 Enter in the copy dialog copies only to a dashboard in sight", async ({ page }) => {
  const source = await plain("Kopierquelle");
  const [first, second] = [unique("Ziel Alpha"), unique("Ziel Beta")];
  const hidden = await create(plainModel(first));
  await create(plainModel(second));
  await signInOwner(page);
  await openEditing(page, source);
  await panelMenu(page, "p2", /^Copy to another dashboard/);
  const dialog = page.getByRole("dialog", { name: t("dashboardTools.copy.title") });
  await dialog.getByRole("searchbox").fill(first);
  await dialog.getByRole("radio", { name: first }).check();
  await dialog.getByRole("searchbox").fill(second);
  await expect(dialog.getByRole("radio", { name: second })).toBeVisible();
  await expect(dialog.getByRole("radio", { name: first })).toHaveCount(0);
  await dialog.getByRole("searchbox").press("Enter");
  await later(2_000);
  expect((await stored(hidden)).version, "a dashboard no longer listed was changed").toBe(1);
});

const grafana = (title: string) =>
  JSON.stringify({
    title,
    schemaVersion: 39,
    panels: [
      {
        id: 1,
        type: "text",
        title: "Note",
        gridPos: { x: 0, y: 0, w: 12, h: 6 },
        options: { mode: "markdown", content: "Hello" },
      },
    ],
  });

test("DASH-15 Grafana import: text changed after reading is not left out silently", async ({
  page,
}) => {
  const [first, second] = [unique("Grafana eins"), unique("Grafana zwei")];
  await signInOwner(page);
  await page.goto("/dashboards/import/grafana");
  await page.getByRole("radio", { name: t("provisioning.import.paste") }).or(
    page.getByRole("button", { name: t("provisioning.import.paste") }),
  ).first().click();
  const text = page.getByRole("textbox", { name: t("provisioning.import.json"), exact: true });
  await text.fill(grafana(first));
  await page.getByRole("button", { name: t("provisioning.import.readJson") }).click();
  await expect(page.getByText(t("provisioning.import.foundTitle", { title: first }))).toBeVisible();
  await text.fill(grafana(second));
  const next = page.getByRole("button", { name: t("provisioning.import.next"), exact: true });
  if (await next.isDisabled()) return;
  await next.click();
  await expect(
    page.getByRole("heading", { name: t("provisioning.import.reportOf", { title: second }) }),
    "the report is about the text in the field",
  ).toBeVisible();
});

test("DASH-16 Grafana import: the report can be asked for again after a failure", async ({
  page,
  consoleGuard,
}) => {
  expectFailures(consoleGuard);
  const title = unique("Grafana Wiederholung");
  await signInOwner(page);
  await page.goto("/dashboards/import/grafana");
  await page.getByRole("radio", { name: t("provisioning.import.paste") }).or(
    page.getByRole("button", { name: t("provisioning.import.paste") }),
  ).first().click();
  await page
    .getByRole("textbox", { name: t("provisioning.import.json"), exact: true })
    .fill(grafana(title));
  await page.getByRole("button", { name: t("provisioning.import.readJson") }).click();
  let broken = true;
  await page.route(/grafana/, (route) =>
    route.request().method() === "POST" && broken
      ? route.fulfill({ status: 500, contentType: "application/json", body: "{}" })
      : route.fallback(),
  );
  await page.getByRole("button", { name: t("provisioning.import.next"), exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: /\S/ }).first()).toBeVisible();
  broken = false;
  await page.getByRole("button", { name: t("provisioning.import.back"), exact: true }).click();
  await page.getByRole("button", { name: t("provisioning.import.next"), exact: true }).click();
  await later(2_000);
  await expect(
    page.getByRole("button", { name: t("provisioning.import.run"), exact: true }),
    "going back and on asks for the report again",
  ).toBeEnabled();
});

test("DASH-17 the expiry field names the same day as the list", async ({ pageAs }) => {
  // The furthest zone whose day differs from the browser's (UTC) at this hour.
  const zone = new Date().getUTCHours() < 10 ? "Pacific/Pago_Pago" : "Pacific/Kiritimati";
  const id = await plain("Ablauf in anderer Zeitzone");
  const admin = await withOwner((owner) => owner.createMember(unique("Zoe Zone"), "admin"));
  const api = await Api.signIn(admin.email, admin.password);
  const set = await api.context.patch("/api/me/preferences", { data: { timeZone: zone } });
  expect(set.ok(), await set.text()).toBe(true);
  const now = Date.now();
  const made = await api.context.post(`/api/orgs/${api.orgId}/dashboards/${id}/snapshots`, {
    data: {
      title: unique("Stand"),
      public: false,
      timeRange: { from: now - 3_600_000, to: now },
      expiresAt: now + 20 * 86_400_000,
    },
  });
  expect(made.status(), await made.text()).toBe(201);
  await api.dispose();
  const page = await pageAs(admin.email, admin.password);
  await page.goto(`/dashboards/${id}`);
  await page.getByRole("button", { name: t("toolbar.shareButton"), exact: true }).click();
  const dialog = page.getByRole("dialog", { name: /^Share/ }).first();
  await dialog.getByRole("tab", { name: new RegExp(`^${t("sharing.tab.snapshot")}`) }).click();
  const entry = dialog.locator(".share-existing__item").first();
  const shown = /Expires on ([A-Z][a-z]+ \d+, \d+)/.exec((await entry.textContent()) ?? "")?.[1];
  expect(shown, "the list names a day").toBeTruthy();
  await entry.getByRole("button", { name: t("sharing.expiry.title") }).click();
  const field = page
    .getByRole("dialog", { name: t("sharing.expiry.title") })
    .getByLabel(t("sharing.expiry.label"));
  const listed = new Date(`${shown} UTC`).toISOString().slice(0, 10);
  await expect(field, "the field holds the day the list shows").toHaveValue(listed);
});

test("DASH-4 a playlist keeps playing when reading its order again fails once", async ({
  page,
  context,
  consoleGuard,
}) => {
  expectFailures(consoleGuard);
  const [a, b] = [await plain("Wand eins"), await plain("Wand zwei")];
  const list = await withOwner(async (owner) => {
    const answer = await owner.context.post(`/api/orgs/${owner.orgId}/playlists`, {
      data: {
        name: unique("Wandbild"),
        intervalSeconds: 60,
        items: [a, b].map((dashboardId) => ({ type: "dashboard", dashboardId })),
      },
    });
    expect(answer.ok(), await answer.text()).toBe(true);
    return ((await answer.json()) as { id: string }).id;
  });
  await signInOwner(page);
  await page.goto(`/dashboards/playlists/${list}/play`);
  await expect(card(page, "p1")).toBeVisible();
  let failed = 0;
  let broken = true;
  await page.route(/\/playlists\/[0-9a-f-]+\/play$/, (route) => {
    if (!broken) return route.fallback();
    failed += 1;
    return route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
  });
  await context.setOffline(true);
  await later(1_000);
  await context.setOffline(false);
  await expect.poll(() => failed, "the order was read again").toBeGreaterThan(2);
  broken = false;
  await later(3_000);
  await expect(card(page, "p1"), "the wall screen still shows a dashboard").toBeVisible();
});
