import { Api } from "../support/api";
import { t } from "../support/i18n";
import { selectList } from "../support/select";
import { expect, signInOwner, test } from "../support/test";
import type { Locator, Page } from "@playwright/test";
import { resetSetting, row, serverSettings, stored, undo } from "./admin-support";


/** Keys that would lock the test out, need another setting first or a restart. */
const SKIP = /^(network|security|signin|paths|backups|log|metrics|server|tls)\.|^registration\.enabled$|public_enabled$|^ai\.enabled$/;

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

test("ADMIN-R2 random quick changes of settings end as the server stored them", async ({ page }) => {
  test.setTimeout(300_000);
  const api = await Api.owner();
  const keys = [
    "alerting.min_interval_secs",
    "alerting.max_concurrent",
    "alerting.max_rules_per_org",
    "alerting.history_retention_days",
    "alerting.max_policies_per_org",
  ];
  const before = await Promise.all(keys.map((key) => stored(api, key)));
  await signInOwner(page);
  await page.goto("/admin/server/alerting");
  await expect(row(page, keys[0] as string)).toBeVisible();
  let seed = 92026;
  const random = (max: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % max;
  };
  const expected = new Map(before.map((setting) => [setting.key, Number(setting.value)]));
  const steps: string[] = [];
  for (let index = 0; index < 30; index++) {
    const key = keys[random(keys.length)] as string;
    const base = Number(before.find((setting) => setting.key === key)?.value);
    const value = base + 1 + random(3);
    const field = row(page, key).getByRole("textbox");
    // As a person who waits until the field takes text again, but not for the toast.
    await expect(field).toBeEditable();
    await field.fill(String(value));
    await field.press("Enter");
    expected.set(key, value);
    steps.push(`${key}=${value}`);
  }
  await page.waitForTimeout(3000);
  const now = await Promise.all(keys.map((key) => stored(api, key)));
  const shown = await Promise.all(keys.map((key) => row(page, key).getByRole("textbox").inputValue()));
  for (const setting of before) await resetSetting(api, setting);
  const want = keys.map((key) => expected.get(key));
  expect(now.map((setting) => setting.value), `seed 92026: ${steps.join(", ")}`).toEqual(want);
  expect(shown.map((text) => Number(text.replaceAll(",", "")))).toEqual(want);
  await api.dispose();
});
