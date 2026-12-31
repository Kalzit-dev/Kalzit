import { Api } from "../support/api";
import { t } from "../support/i18n";
import { selectList } from "../support/select";
import { expect, signInOwner, test } from "../support/test";
import type { Locator, Page } from "@playwright/test";
import { resetSetting, row, serverSettings, stored, undo } from "./admin-support";


/** Keys that would lock the test out, need another setting first or a restart. */
const SKIP = /^(network|security|signin|paths|backups|log)\.|^registration\.enabled$|public_enabled$|^ai\.enabled$/;

const SECTIONS = [
  "appearance", "general", "cors", "sharing", "registration", "datasources", "graph",
  "ai", "alerting", "reports", "storage", "updates", "email",
];

/** Changes the row's control to another value; false where it has none this sweep can use. */
async function change(page: Page, cell: Locator): Promise<boolean> {
  const toggle = cell.getByRole("switch").first();
  if ((await toggle.count()) > 0) {
    if (!(await toggle.isEnabled())) return false;
    await toggle.click();
    return true;
  }
  const radios = cell.getByRole("radio");
  if ((await radios.count()) > 1) {
    for (let index = 0; index < (await radios.count()); index++) {
      const radio = radios.nth(index);
      if (!(await radio.isChecked()) && (await radio.isEnabled())) {
        await radio.click({ force: true });
        return true;
      }
    }
    return false;
  }
  const box = cell.getByRole("combobox").first();
  if ((await box.count()) > 0) {
    if (!(await box.isEnabled())) return false;
    const list = await selectList(box);
    const other = list.locator('[role="option"][aria-selected="false"]').first();
    if ((await other.count()) === 0) {
      await page.keyboard.press("Escape");
      return false;
    }
    await other.click();
    return true;
  }
  const text = cell.getByRole("textbox").first();
  if ((await text.count()) > 0 && (await text.isEditable())) {
    const now = await text.inputValue();
    const number = Number(now.replaceAll(",", ""));
    if (now.trim() === "" || Number.isNaN(number)) return false;
    await text.fill(String(number > 2 ? number - 1 : number + 1));
    await text.press("Enter");
    return true;
  }
  return false;
}

for (const section of SECTIONS.filter((name) => name === "general")) {
  test(`ADMIN-S every setting of ${section}: change, undo, reload`, async ({
    page,
    consoleGuard,
  }) => {
    test.setTimeout(600_000);
    consoleGuard.allow(/Failed to load resource/);
    const api = await Api.owner();
    await signInOwner(page);
    await page.goto(`/admin/server/${section}`);
    await expect(page.locator("h1").first()).toBeVisible();
    await page.waitForTimeout(1500);
    const keys = (await serverSettings(api)).map((setting) => setting.key);
    const problems: string[] = [];
    const done: string[] = [];
    for (const key of keys) {
      if (SKIP.test(key) || (await row(page, key).count()) === 0) continue;
      const before = await stored(api, key);
      if (before.source === "env" || before.source === "file") continue;
      const cell = row(page, key);
      await cell.scrollIntoViewIfNeeded();
      try {
        if (!(await change(page, cell))) continue;
        let after = before.value;
        for (let round = 0; round < 25 && JSON.stringify(after) === JSON.stringify(before.value); round++) {
          await page.waitForTimeout(200);
          after = (await stored(api, key)).value;
        }
        if (JSON.stringify(after) === JSON.stringify(before.value)) {
          const said = (await cell.innerText()).replaceAll("\n", " | ");
          problems.push(`${key}: the change did not reach the server; the row says: ${said}`);
          await page.reload();
          await page.waitForTimeout(1500);
          continue;
        }
        const button = undo(page).last();
        await button.click({ timeout: 5000 });
        await page.waitForTimeout(1200);
        const undone = await stored(api, key);
        if (JSON.stringify(undone.value) !== JSON.stringify(before.value)) {
          problems.push(`${key}: ${before.value} -> ${after}, undo left ${undone.value}`);
        }
        if (undone.source !== before.source) {
          problems.push(`${key}: source ${before.source} became ${undone.source} after undo`);
        }
        const live = await cell.innerText();
        await page.reload();
        await expect(row(page, key)).toBeVisible();
        await page.waitForTimeout(700);
        const fresh = await row(page, key).innerText();
        if (live.replace(/\s+/g, " ") !== fresh.replace(/\s+/g, " ")) {
          problems.push(`${key}: shows "${live}" and after a reload "${fresh}"`);
        }
        done.push(key);
      } catch (error) {
        problems.push(`${key}: ${String(error).slice(0, 300)}`);
        await page.reload();
        await page.waitForTimeout(1500);
      } finally {
        await resetSetting(api, before);
      }
    }
    console.log(`SWEEP ${section}: checked ${done.length}: ${done.join(" ")}`);
    for (const problem of problems) console.log(`SWEEP-PROBLEM ${section}: ${problem.replaceAll("\n", " | ")}`);
    expect(problems, t("admin.settings.saved", { name: section })).toEqual([]);
    await api.dispose();
  });
}

interface OrgSetting {
  key: string;
  value: unknown;
  version: number;
  source: string;
}

for (const section of ["general", "sharing", "alerting", "reports", "ai", "graph"]) {
  test(`ADMIN-S every setting of the organization's ${section}: change, undo, reload`, async ({
    page,
    consoleGuard,
  }) => {
    test.setTimeout(600_000);
    consoleGuard.allow(/Failed to load resource/);
    const api = await Api.owner();
    const read = async () => {
      const answer = await api.context.get(`/api/orgs/${api.orgId}/settings`);
      expect(answer.status()).toBe(200);
      return ((await answer.json()) as { items: OrgSetting[] }).items;
    };
    await signInOwner(page);
    await page.goto(`/admin/org/${section}`);
    await expect(page.locator("h1").first()).toBeVisible();
    await page.waitForTimeout(1500);
    const problems: string[] = [];
    const done: string[] = [];
    for (const { key } of await read()) {
      if ((await row(page, `org.${key}`).count()) === 0) continue;
      const of = async () => (await read()).find((setting) => setting.key === key) as OrgSetting;
      const before = await of();
      if (before.source === "env" || before.source === "file") continue;
      const cell = row(page, `org.${key}`);
      try {
        if (!(await change(page, cell))) continue;
        let after = before.value;
        for (let round = 0; round < 25 && JSON.stringify(after) === JSON.stringify(before.value); round++) {
          await page.waitForTimeout(200);
          after = (await of()).value;
        }
        if (JSON.stringify(after) === JSON.stringify(before.value)) {
          problems.push(`${key}: not stored; the row says ${(await cell.innerText()).replaceAll("\n", " | ")}`);
          await page.reload();
          await page.waitForTimeout(1500);
          continue;
        }
        await undo(page).last().click({ timeout: 5000 });
        await page.waitForTimeout(1200);
        const undone = await of();
        if (JSON.stringify(undone.value) !== JSON.stringify(before.value) || undone.source !== before.source) {
          problems.push(`${key}: ${before.value} (${before.source}) -> ${after}, undo left ${undone.value} (${undone.source})`);
        }
        const live = (await cell.innerText()).replace(/\s+/g, " ");
        await page.reload();
        await expect(row(page, `org.${key}`)).toBeVisible();
        await page.waitForTimeout(700);
        const fresh = (await row(page, `org.${key}`).innerText()).replace(/\s+/g, " ");
        if (live !== fresh) problems.push(`${key}: shows "${live}" and after a reload "${fresh}"`);
        done.push(key);
      } catch (error) {
        problems.push(`${key}: ${String(error).slice(0, 300)}`);
        await page.reload();
        await page.waitForTimeout(1500);
      }
    }
    console.log(`SWEEP org ${section}: checked ${done.length}: ${done.join(" ")}`);
    for (const problem of problems) console.log(`SWEEP-PROBLEM org ${section}: ${problem.replaceAll("\n", " | ")}`);
    expect(problems, "every change, undo and reload agrees with the server").toEqual([]);
    await api.dispose();
  });
}
