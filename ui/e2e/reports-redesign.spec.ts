import { join } from "node:path";
import { Api, fixturesDir, regionDashboard, unique } from "./support/api";
import { t } from "./support/i18n";
import { enableSwitches } from "./support/switches";
import { expect, signInOwner, test } from "./support/test";

/**
 * The rebuilt reports (board Redesign089), behind the reports switch until the area is done:
 * the list with five columns, the state as a word by the name and the problem in the row
 * (frame 3, D1), and its states (frame 8).
 */

let owner: Api;

test.beforeAll(async () => {
  owner = await Api.owner();
});

test.afterAll(async () => {
  await owner.dispose();
});

async function salesDashboard(title: string): Promise<string> {
  const sourceId = await owner.createSqliteSource(
    unique("Berichte Verkauf"),
    join(fixturesDir(), "sales.db"),
  );
  return owner.createDashboard(regionDashboard(title, sourceId));
}

async function createReport(name: string, dashboardId: string, userId: string): Promise<string> {
  const answer = await owner.context.post(`/api/orgs/${owner.orgId}/reports`, {
    data: {
      name,
      dashboardId,
      schedule: { kind: "daily", time: "06:30" },
      timeZone: "Europe/Berlin",
      formats: ["pdf"],
      language: "en",
      recipients: [{ userId }],
    },
  });
  expect(answer.status()).toBe(201);
  return ((await answer.json()) as { id: string }).id;
}

test("the list shows five columns, the content under the name and a pause as a word", async ({
  page,
}) => {
  const title = unique("Lagerbestand");
  const dashboardId = await salesDashboard(title);
  const recipient = await owner.createMember(unique("Rita Liste"), "viewer");
  const name = unique("Lager täglich");
  await createReport(name, dashboardId, recipient.id);
  await enableSwitches(page, "reports");
  await signInOwner(page);
  await page.goto("/reports");

  const table = page.getByRole("table");
  await expect(table.getByRole("columnheader")).toHaveText([
    t("reports.list.col.report"),
    t("reports.col.schedule"),
    t("reports.col.recipients"),
    t("reports.col.next"),
    t("reports.col.last"),
    t("reports.col.actions"),
  ]);
  const row = page.getByRole("row").filter({ has: page.getByRole("link", { name }) });
  await expect(row).toContainText(
    `${title} · ${t("reports.list.whole")} · PDF · ${t("reports.list.byYou")}`,
  );
  await expect(row).toContainText(t("reports.schedule.dailyAt", { time: "06:30" }));

  // Pausing from the row menu: the state is a word next to the name.
  await page.getByRole("button", { name: t("reports.menu.label", { name }) }).click();
  await page.getByRole("menuitem", { name: t("reports.menu.pause") }).click();
  await expect(row.getByText(t("reports.state.paused"))).toBeVisible();

  // The filters are one choice; search narrows the list down to nothing with one line.
  await page.getByRole("radio", { name: new RegExp(t("reports.filter.mine")) }).click();
  await expect(page).toHaveURL(/filter=mine/);
  await expect(row).toBeVisible();
  await page.getByRole("searchbox", { name: t("reports.search") }).fill("zzz-nothing");
  await expect(page.getByText(t("reports.noMatch"))).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
});

test("without the switch the list stays as it was", async ({ page }) => {
  await signInOwner(page);
  await page.goto("/reports");
  await expect(page.getByRole("heading", { level: 1, name: t("reports.title") })).toBeVisible();
  await expect(page.getByRole("radio", { name: new RegExp(t("reports.filter.mine")) })).toHaveCount(
    0,
  );
});
