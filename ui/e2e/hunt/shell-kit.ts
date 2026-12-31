import type { Page } from "@playwright/test";
import { Api, type Member, unique } from "../support/api";
import { t } from "../support/i18n";
import { expect } from "../support/test";

/** An account of its own, so its preferences and organization disturb no other test. */
export async function person(role = "admin"): Promise<Member> {
  const owner = await Api.owner();
  const member = await owner.createMember(unique("Hunt"), role);
  await owner.dispose();
  return member;
}

export async function emptyDashboard(title: string): Promise<string> {
  const owner = await Api.owner();
  const id = await owner.createDashboard({
    schemaVersion: 1,
    title,
    timeRange: { from: "now-6h", to: "now" },
    variables: [],
    panels: [],
  });
  await owner.dispose();
  return id;
}

/** Changes the title in the dashboard's settings and applies it: an unsaved draft. */
export async function retitle(page: Page, title: string): Promise<void> {
  await page
    .getByRole("button", { name: t("dashboards.edit"), exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: t("dashboards.settings"), exact: true }).click();
  await page.getByLabel(t("dashboards.settings.dashboardTitle")).fill(title);
  await page.getByRole("button", { name: t("dashboards.editor.apply") }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

/** Every text on the page that tells of a problem: alerts, error toasts, field errors. */
export async function told(page: Page): Promise<string> {
  const texts = await page.locator('[role="alert"]:visible, .toast:visible').allInnerTexts();
  return texts.join(" | ").trim();
}

export const path = (page: Page) => new URL(page.url()).pathname;
