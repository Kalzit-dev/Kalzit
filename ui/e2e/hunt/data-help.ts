import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { type Api, fixturesDir, unique } from "../support/api";
import { t } from "../support/i18n";
import { expect } from "../support/test";
import { fillQuery } from "../support/ui";

/** What the hunts of the data area share: sources, analyses and Explore's controls. */
export const salesDb = () => join(fixturesDir(), "sales.db");

export const marker = (text: string) => `SELECT '${text}' AS marker`;

export async function twoSources(owner: Api) {
  const a = { name: unique("Hunt Alpha"), id: "" };
  const b = { name: unique("Hunt Beta"), id: "" };
  a.id = await owner.createSqliteSource(a.name, salesDb());
  b.id = await owner.createSqliteSource(b.name, salesDb());
  return { a, b };
}

export function analysisModel(
  title: string,
  datasourceId: string,
  sql: string,
  more: Record<string, unknown> = {},
) {
  return {
    schemaVersion: 1,
    title,
    timeRange: null,
    targets: [{ refId: "A", datasourceId, query: { sql } }],
    steps: [],
    visualization: { type: "table", options: {}, fieldConfig: {} },
    ...more,
  };
}

export const result = (page: Page): Locator =>
  page.getByRole("region", { name: t("explore.result"), exact: true });
export const runButton = (page: Page): Locator =>
  page.getByRole("button", { name: t("explore.run"), exact: true });
export const editor = (page: Page): Locator => page.locator(".cm-content").first();
export const sourceSelect = (page: Page): Locator =>
  page.getByLabel(t("explore.datasource"), { exact: true });

/** Writes a query and closes the completion list, as a person does before going on. */
export async function write(page: Page, sql: string): Promise<void> {
  await fillQuery(page, sql);
  await page.keyboard.press("Escape");
}

export async function writeAndRun(page: Page, text: string): Promise<void> {
  await write(page, marker(text));
  await runButton(page).click();
  await expect(result(page).getByText(text, { exact: true }).first()).toBeVisible();
}

export async function pickRange(page: Page, from: string, to: string): Promise<void> {
  await page
    .getByRole("button", { name: new RegExp(`^${t("dashboards.time.buttonLabel", { range: t(from) })}`) })
    .click();
  await page.getByRole("button", { name: t(to), exact: true }).click();
}

export const heading = (page: Page, title: string): Locator =>
  page.getByRole("heading", { level: 2, name: title, exact: true });

/** Opens another saved analysis through Explore's own Open dialog. */
export async function openSaved(page: Page, title: string): Promise<void> {
  await page.getByRole("button", { name: t("analyses.explore.open"), exact: true }).click();
  const dialog = page.getByRole("dialog", { name: t("analyses.open.title") });
  await dialog.getByRole("combobox", { name: t("analyses.list.search") }).fill(title);
  await dialog.getByRole("option", { name: new RegExp(title) }).click();
  await expect(heading(page, title)).toBeVisible();
}
