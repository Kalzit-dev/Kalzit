import type { Locator, Page } from "@playwright/test";
import type { Api } from "../support/api";
import { t } from "../support/i18n";
import { expect } from "../support/test";

export interface Stored {
  key: string;
  value: unknown;
  version: number;
  source: string;
}

/** What the server has stored, not what a page shows. */
export async function serverSettings(api: Api): Promise<Stored[]> {
  const answer = await api.context.get("/api/admin/settings");
  expect(answer.status(), "read the settings").toBe(200);
  return ((await answer.json()) as { items: Stored[] }).items;
}

export async function stored(api: Api, key: string): Promise<Stored> {
  const found = (await serverSettings(api)).find((setting) => setting.key === key);
  if (found === undefined) {
    throw new Error(`no setting ${key}`);
  }
  return found;
}

/** Puts a setting back, whatever version it has by now. */
export async function resetSetting(api: Api, before: Stored): Promise<void> {
  const now = await stored(api, before.key);
  const change =
    before.source === "default"
      ? { key: before.key, reset: true, version: now.version }
      : { key: before.key, value: before.value, version: now.version };
  const answer = await api.context.post("/api/admin/settings/batch", {
    data: { changes: [change] },
  });
  expect(answer.status(), `put ${before.key} back: ${await answer.text()}`).toBe(200);
}

export function row(page: Page, key: string): Locator {
  return page.locator(`[id="${key}"]`);
}

/** Holds the requests of one method at an address back for a moment, as a slow network does. */
export async function slow(page: Page, address: RegExp, method: string, ms = 1200): Promise<void> {
  await page.route(address, async (route) => {
    if (route.request().method() === method) {
      await new Promise((resolve) => setTimeout(resolve, ms));
    }
    await route.continue();
  });
}

/** Counts the requests of one method the page sends to an address. */
export function count(page: Page, address: RegExp, method: string): { sent: string[] } {
  const seen = { sent: [] as string[] };
  page.on("request", (request) => {
    if (request.method() === method && address.test(request.url())) {
      seen.sent.push(request.postData() ?? "");
    }
  });
  return seen;
}

export const toast = (page: Page) => page.getByRole("status", { name: t("shell.toast.region") });
export const undo = (page: Page) => page.getByRole("button", { name: t("common.undo") });
