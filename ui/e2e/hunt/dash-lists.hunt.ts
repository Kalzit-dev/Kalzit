import { readFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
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
  shownPanels,
  stored,
  storedPanels,
  withOwner,
} from "./dash-kit";

test.use({ viewport: { width: 1600, height: 1000 } });

const button = (page: Page, key: string) => page.getByRole("button", { name: t(key), exact: true });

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
  await page
    .getByRole("radio", { name: t("provisioning.import.paste") })
    .or(page.getByRole("button", { name: t("provisioning.import.paste") }))
    .first()
    .click();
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
  await page
    .getByRole("radio", { name: t("provisioning.import.paste") })
    .or(page.getByRole("button", { name: t("provisioning.import.paste") }))
    .first()
    .click();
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
  await dialog.getByRole("button", { name: t("dashboardTools.import.check"), exact: true }).click();
  const confirm = dialog.getByRole("button", {
    name: t("dashboardTools.import.confirm"),
    exact: true,
  });
  await expect(confirm).toBeVisible();
  if (await confirm.isDisabled()) {
    await selectOption(dialog.getByRole("combobox").last(), world.sourceId);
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
    await dialog.getByLabel(t("dashboardTools.import.text")).fill(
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
        targets: [{ refId: "A", datasourceId: world.sourceId, query: { sql: "SELECT 1 AS one" } }],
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
  await dialog.getByRole("button", { name: t("dashboardTools.import.check"), exact: true }).click();
  const confirm = dialog.getByRole("button", {
    name: t("dashboardTools.import.confirm"),
    exact: true,
  });
  await expect(confirm).toBeVisible();
  await later(6_000);
  await expect(
    dialog.getByRole("combobox", { name: /Sales/ }),
    "the very same data source is chosen once the list is there",
  ).toHaveAttribute("value", world.sourceId);
});

test("DASH-10 an exported dashboard with a data source variable imports with it intact", async ({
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

/** A playlist of one dashboard, opened in the player; answers the button of its time range. */
async function playing(page: Page, dashboardId: string) {
  const id = await withOwner(async (owner) => {
    const answer = await owner.context.post(`/api/orgs/${owner.orgId}/playlists`, {
      data: {
        name: unique("Zeit"),
        intervalSeconds: 600,
        items: [{ type: "dashboard", dashboardId }],
      },
    });
    expect(answer.ok(), await answer.text()).toBe(true);
    return ((await answer.json()) as { id: string }).id;
  });
  await signInOwner(page);
  await page.goto(`/dashboards/playlists/${id}/play`);
  return page.getByRole("button", { name: /^Time range/ });
}

test("CRAWL-1 the time controls work while a playlist plays", async ({ page, world }) => {
  const range = await playing(page, world.dashboardId);
  const before = await range.textContent();
  await page.getByRole("button", { name: /^Zoom out/ }).click();
  await expect(range).not.toHaveText(before ?? "", { timeout: 5_000 });
});

test("CRAWL-1b the time range chosen while a playlist plays is used", async ({ page, world }) => {
  const range = await playing(page, world.dashboardId);
  await range.click();
  await page
    .getByRole("button", { name: "Last hour" })
    .or(page.getByRole("option", { name: "Last hour" }))
    .or(page.getByRole("radio", { name: "Last hour" }))
    .first()
    .click();
  await expect(range).toContainText("Last hour", { timeout: 5_000 });
});

test("CRAWL-2 a playlist of one dashboard offers no steps", async ({ page, world }) => {
  await expect(await playing(page, world.dashboardId)).toBeVisible();
  await expect(page.getByRole("button", { name: t("playlists.next"), exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: t("playlists.stop"), exact: true })).toBeVisible();
});
