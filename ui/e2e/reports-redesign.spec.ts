import { join } from "node:path";
import { Api, fixturesDir, regionDashboard, unique } from "./support/api";
import { quietNetwork } from "./support/guard-pages";
import { t } from "./support/i18n";
import { PHONE_CONTEXT } from "./support/layout-rules";
import { expectPhoneClean } from "./support/phoneClean";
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

test("the editor: one form, the report as a sentence, the save bar and the question on leaving", async ({
  page,
}) => {
  const title = unique("Umsatz nach Region");
  const dashboardId = await salesDashboard(title);
  const recipient = await owner.createMember(unique("Rita Editor"), "viewer");
  await signInOwner(page);
  await page.goto(`/reports/new?dashboard=${dashboardId}`);

  const bar = page.getByRole("region", { name: t("common.saveBar.label"), exact: true });
  const create = bar.getByRole("button", { name: t("reports.editor.create") });
  await expect(create).toBeVisible();
  const name = unique("Wochenumsatz");
  await page.getByLabel(t("reports.name"), { exact: true }).fill(name);
  const add = page.getByLabel(t("reports.recipients.add"), { exact: true });
  await add.fill(recipient.name);
  await add.press("Enter");
  const side = page.getByRole("complementary", { name: t("reports.editor.arrives") });
  await expect(side).toContainText(title);
  await expect(side).toContainText("1 recipient");
  await create.click();
  await expect(page).toHaveURL(/\/reports\/[^/?]+$/);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(bar).toHaveCount(0);

  // A change brings the bar back with what is changed; leaving the report asks first (the
  // report's own tabs keep the change, see the preview test below).
  await page.getByLabel(t("reports.description"), { exact: true }).fill("Für die Runde am Montag");
  await expect(bar).toContainText("1 unsaved change: Description.");
  await page
    .getByRole("link", { name: t("reports.title"), exact: true })
    .first()
    .click();
  const question = page.getByRole("dialog", { name: t("dashboards.leave.title") });
  await expect(question).toBeVisible();
  await question.getByRole("button", { name: t("common.dialog.cancel") }).click();
  await expect(page).toHaveURL(/\/reports\/[^/?]+$/);
  await bar.getByRole("button", { name: t("common.saveBar.save") }).click();
  await expect(bar).toHaveCount(0);
  await page.getByRole("link", { name: t("reports.tab.runs"), exact: true }).click();
  await expect(page).toHaveURL(/\/runs$/);
});

test("all queries in one CSV file: chosen in the form, kept with the report and named by its preview", async ({
  page,
}) => {
  const dashboardId = await salesDashboard(unique("Umsatz eine Datei"));
  const recipient = await owner.createMember(unique("Rita Datei"), "viewer");
  const reportId = await createReport(unique("Eine Datei"), dashboardId, recipient.id);
  await signInOwner(page);
  await page.goto(`/reports/${reportId}`);

  const oneFile = page.getByRole("checkbox", { name: t("reports.format.csvOneFile") });
  await expect(page.getByRole("radio", { name: "PDF", exact: true })).toBeVisible();
  await expect(oneFile).toHaveCount(0);
  await page.getByRole("radio", { name: t("reports.format.both") }).click();
  await expect(oneFile).not.toBeChecked();
  await oneFile.check();
  const bar = page.getByRole("region", { name: t("common.saveBar.label"), exact: true });
  await bar.getByRole("button", { name: t("common.saveBar.save") }).click();
  await expect(bar).toHaveCount(0);
  await page.reload();
  await expect(oneFile).toBeChecked();

  // The preview plans the file a run would make: one, not a zip of several.
  const drawn = page.waitForResponse(
    (answer) => answer.url().includes("/reports/preview?") && answer.request().method() === "POST",
  );
  await page.getByRole("link", { name: t("reports.preview"), exact: true }).click();
  const { outcome } = (await (await drawn).json()) as {
    outcome: { csvFile: string; panels: { csv: string[] }[] };
  };
  expect(outcome.csvFile).toMatch(/^Eine-Datei.*\.csv$/);
  expect(new Set(outcome.panels.flatMap((panel) => panel.csv))).toEqual(new Set([outcome.csvFile]));
  await expect(page.getByText(t("reports.previewPage.csvOneAtRun"))).toBeVisible();
});

test("the preview is a tab with the PDF on the page, and the runs keep the form's changes", async ({
  page,
}) => {
  const title = unique("Umsatz Vorschau");
  const dashboardId = await salesDashboard(title);
  const recipient = await owner.createMember(unique("Rita Vorschau"), "viewer");
  const name = unique("Wochenumsatz Vorschau");
  const reportId = await createReport(name, dashboardId, recipient.id);
  await signInOwner(page);
  await page.goto(`/reports/${reportId}`);

  // A change in the form, then the preview: it draws the change and says so.
  await page.getByLabel(t("reports.description"), { exact: true }).fill("Mit Vorschau");
  await page.getByRole("link", { name: t("reports.preview"), exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/reports/${reportId}/preview$`));
  await expect(page.getByText(t("reports.previewPage.changed"))).toBeVisible();
  const frame = page.locator("iframe.report-preview-page__frame");
  // The file comes from an address of its own that Kalzit's pages may frame (FR-44); every other
  // answer still refuses a frame.
  await expect(frame).toHaveAttribute("src", /^\/api\/orgs\/[^/]+\/reports\/preview\/[\w-]+$/);
  const file = await page.request.get((await frame.getAttribute("src")) ?? "");
  expect(file.headers()).toMatchObject({
    "content-type": "application/pdf",
    "cache-control": "private, no-store",
    "content-security-policy": "default-src 'none'; frame-ancestors 'self'",
  });
  expect((await file.body()).subarray(0, 5).toString()).toBe("%PDF-");
  const other = await page.request.get(`/api/orgs/${owner.orgId}/reports/${reportId}`);
  expect(other.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  await expect(page.getByText(/Nothing was sent\./)).toBeVisible();
  await expect(page.getByRole("link", { name: t("reports.preview.open") })).toBeVisible();

  // The runs: none yet; the change is still in the form when coming back.
  await page.getByRole("link", { name: t("reports.tab.runs"), exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/reports/${reportId}/runs$`));
  await expect(page.getByText(t("reports.runs.none"), { exact: true })).toBeVisible();
  await page.getByRole("link", { name: t("reports.tab.settings"), exact: true }).click();
  await expect(page.getByLabel(t("reports.description"), { exact: true })).toHaveValue(
    "Mit Vorschau",
  );

  // Leaving the report asks first.
  await page
    .getByRole("link", { name: t("reports.title"), exact: true })
    .first()
    .click();
  await expect(page.getByRole("dialog", { name: t("dashboards.leave.title") })).toBeVisible();
});

for (const width of [360, 390]) {
  test.describe(`the reports at ${width} px`, () => {
    test.use({ viewport: { width, height: 800 }, reducedMotion: "reduce", ...PHONE_CONTEXT });

    test("two lines a report, the runs as lines, the preview without an embedded PDF", async ({
      page,
    }) => {
      const title = unique("Umsatz Telefon");
      const dashboardId = await salesDashboard(title);
      const recipient = await owner.createMember(unique("Rita Telefon"), "viewer");
      const name = unique("Wochenumsatz Telefon");
      const reportId = await createReport(name, dashboardId, recipient.id);
      await signInOwner(page);

      // Frame 9: one column of reports, no table.
      await page.goto("/reports");
      const list = page.getByRole("list", { name: t("reports.title"), exact: true });
      await expect(list.getByRole("link", { name })).toBeVisible();
      await expect(page.getByRole("table")).toHaveCount(0);
      await quietNetwork(page);
      await expectPhoneClean(page, width);

      // The editor: the sentence above the first section, the bar at the lower edge.
      await list.getByRole("link", { name }).click();
      await expect(page).toHaveURL(new RegExp(`/reports/${reportId}$`));
      await page.getByLabel(t("reports.description"), { exact: true }).fill("Telefon");
      await expect(page.getByRole("region", { name: t("common.saveBar.label") })).toBeVisible();
      await quietNetwork(page);
      await expectPhoneClean(page, width);
      await page.getByRole("button", { name: t("common.saveBar.discard") }).click();

      // The preview: the file with "Öffnen", no embedded PDF (D4).
      await page.goto(`/reports/${reportId}/preview`);
      await expect(page.getByRole("link", { name: t("reports.preview.open") })).toBeVisible();
      await expect(page.locator("iframe")).toHaveCount(0);
      await quietNetwork(page);
      await expectPhoneClean(page, width);

      await page.goto(`/reports/${reportId}/runs`);
      await expect(page.getByText(t("reports.runs.none"), { exact: true })).toBeVisible();
      await expectPhoneClean(page, width);
    });
  });
}
