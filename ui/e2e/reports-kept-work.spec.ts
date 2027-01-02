import type { Page } from "@playwright/test";
import {
  changeReport,
  quiet,
  readReport,
  report,
  saveButton,
  source,
  tidy,
} from "./support/alerting";
import { Api, unique } from "./support/api";
import { t } from "./support/i18n";
import { expect, signInOwner, test } from "./support/test";

/**
 * A report's unsaved changes and its stored values, while others save it and its dashboard does
 * not load (bug hunt 0.9.2; the ids are those of its findings).
 */

let owner: Api;
let dashboard: string;
let queried: string;
test.beforeAll(async () => {
  owner = await Api.owner();
  const sourceId = await source(owner);
  dashboard = await owner.createDashboard({
    schemaVersion: 1,
    title: unique("Berichte"),
    timeRange: { from: "now-6h", to: "now" },
    variables: [
      {
        name: "gebiet",
        label: "Gebiet",
        type: "custom",
        multi: true,
        options: ["Nord", "Süd", "Berlin, Mitte"],
        current: ["Nord"],
      },
    ],
    panels: [
      {
        id: "p1",
        type: "table",
        title: "Zahl",
        grid: { x: 0, y: 0, w: 12, h: 8 },
        targets: [{ refId: "A", datasourceId: sourceId, query: { sql: "SELECT 5 AS n" } }],
      },
    ],
  });
});
test.beforeAll(async () => {
  const sourceId = await source(owner);
  queried = await owner.createDashboard({
    schemaVersion: 1,
    title: unique("Abfrage"),
    timeRange: { from: "now-6h", to: "now" },
    variables: [
      {
        name: "gebiet",
        label: "Gebiet",
        type: "query",
        multi: true,
        datasourceId: sourceId,
        query: { sql: "SELECT 'Nord' UNION SELECT 'Ost' UNION SELECT 'West'" },
      },
    ],
    panels: [
      {
        id: "p1",
        type: "table",
        title: "Zahl",
        grid: { x: 0, y: 0, w: 12, h: 8 },
        targets: [{ refId: "A", datasourceId: sourceId, query: { sql: "SELECT 5 AS n" } }],
      },
    ],
  });
});
test.afterAll(async () => {
  await tidy(owner);
  await owner.dispose();
});
test.beforeEach(({ consoleGuard }) => quiet(consoleGuard));

const description = (page: Page) => page.getByLabel(t("reports.description"), { exact: true });
const name = (page: Page) => page.getByLabel(t("reports.name"), { exact: true });
const tab = (page: Page, key: "reports.tab.runs" | "reports.tab.settings" | "reports.preview") =>
  page
    .getByRole("navigation", { name: t("reports.tabs") })
    .getByRole("link", { name: t(key), exact: true });

test("ALERTS-40 changes kept across a report's tabs do not overwrite a colleague's save", async ({
  page,
}) => {
  const made = await report(owner, dashboard);
  const theirs = unique("Kollege");
  await signInOwner(page);
  await page.goto(`/reports/${made.id}`);
  await description(page).fill("mein Text");
  await tab(page, "reports.tab.runs").click();
  await expect(page).toHaveURL(/\/runs$/);
  await changeReport(owner, made.id, { name: theirs });
  await tab(page, "reports.preview").click();
  await expect(page).toHaveURL(/\/preview$/);
  await expect(page.getByRole("heading", { level: 1, name: theirs })).toBeVisible();
  await tab(page, "reports.tab.settings").click();
  await expect(description(page), "control: the change was kept").toHaveValue("mein Text");
  await expect(page.getByText(t("reports.editor.conflict"))).toBeVisible();
  const refused = page.waitForResponse(
    (r) => r.request().method() === "PUT" && r.url().endsWith(made.id),
  );
  await saveButton(page).click();
  expect((await refused).status()).toBe(409);
  expect(
    (await readReport(owner, made.id)).name,
    "the colleague's new name was overwritten without a conflict",
  ).toBe(theirs);
});

test("ALERTS-41 saving a report whose dashboard did not load keeps its variables", async ({
  page,
}) => {
  const made = await report(owner, queried, { variables: { gebiet: ["Nord", "West"] } });
  await signInOwner(page);
  await page.goto(`/reports/${made.id}`);
  await description(page).fill("eins");
  await expect(page.getByLabel("Gebiet", { exact: true })).toHaveValue("Nord, West");
  await saveButton(page).click();
  await expect.poll(async () => (await readReport(owner, made.id)).description).toBe("eins");
  expect(
    (await readReport(owner, made.id)).variables,
    "control: with the dashboard loaded the values stay",
  ).toEqual({ gebiet: ["Nord", "West"] });
  await page.route(new RegExp(`/dashboards/${queried}$`), (route) =>
    route.fulfill({
      status: 500,
      json: { error: { code: "internal", message: "internal error" } },
    }),
  );
  await page.reload();
  await description(page).fill("zwei");
  await saveButton(page).click();
  await expect
    .poll(async () => (await readReport(owner, made.id)).description, {
      message: "control: the save goes through",
    })
    .toBe("zwei");
  expect(
    (await readReport(owner, made.id)).variables,
    "two values became the one text 'Nord, West', which matches nothing",
  ).toEqual({ gebiet: ["Nord", "West"] });
});

test("ALERTS-42 a value with a comma stays one value when a report is saved", async ({ page }) => {
  const made = await report(owner, dashboard, { variables: { gebiet: ["Berlin, Mitte"] } });
  await signInOwner(page);
  await page.goto(`/reports/${made.id}`);
  await expect(page.getByLabel("Gebiet", { exact: true })).toHaveValue("Berlin, Mitte");
  await description(page).fill("eins");
  await saveButton(page).click();
  await expect
    .poll(async () => (await readReport(owner, made.id)).description, {
      message:
        "the report cannot be saved any more: 'Berlin, Mitte' is sent as two values and refused",
    })
    .toBe("eins");
  expect(
    (await readReport(owner, made.id)).variables,
    "changing only the description split 'Berlin, Mitte' into two values",
  ).toEqual({ gebiet: ["Berlin, Mitte"] });
});

test("ALERTS-43 what is typed while a report is being saved stays", async ({ page }) => {
  const made = await report(owner, dashboard);
  const next = unique("Name");
  await signInOwner(page);
  await page.goto(`/reports/${made.id}`);
  await page.route(new RegExp(`/reports/${made.id}$`), async (route) => {
    if (route.request().method() === "PUT") await new Promise((r) => setTimeout(r, 2_500));
    await route.fallback();
  });
  await name(page).fill(next);
  await saveButton(page).click();
  await description(page).fill("getippt beim Speichern");
  await expect(description(page), "control: the field takes the text").toHaveValue(
    "getippt beim Speichern",
  );
  await expect.poll(async () => (await readReport(owner, made.id)).name).toBe(next);
  await expect(saveButton(page), "the save is over").not.toHaveAttribute("aria-busy", "true");
  await expect(description(page), "the text typed during the save is gone").toHaveValue(
    "getippt beim Speichern",
  );
});
