import { Api } from "../support/api";
import { t } from "../support/i18n";
import { expect, signInOwner, test } from "../support/test";
import { count, resetSetting, row, slow, stored } from "./admin-support";

const SETTING = /\/api\/admin\/settings\/[a-z_.]+$/;

test.beforeEach(({ consoleGuard }) => consoleGuard.allow(/Failed to load resource/));

test("ADMIN-1 a settings field saves again after a save that failed", async ({ page }) => {
  const api = await Api.owner();
  const key = "sharing.max_expiry_days";
  const old = await stored(api, key);
  await signInOwner(page);
  await page.goto("/admin/server/sharing");
  const field = row(page, key).getByRole("textbox");
  const wanted = Number(old.value) - 11;
  let refuse = true;
  await page.route(SETTING, (route) =>
    route.request().method() === "PATCH" && refuse
      ? route.fulfill({ status: 503, contentType: "application/json", body: "{}" })
      : route.continue(),
  );
  const seen = count(page, SETTING, "PATCH");
  await field.fill(String(wanted));
  await field.press("Enter");
  await expect.poll(() => seen.sent.length, "the first save was sent").toBe(1);
  await expect(field, "the typed value stays for another try").toHaveValue(String(wanted));
  await expect(field).toBeEditable();
  refuse = false;
  await field.press("Enter");
  await field.blur();
  await page.waitForTimeout(2000);
  const now = await stored(api, key);
  await resetSetting(api, old);
  expect(now.value, "Enter after the failed save stores the value the field shows").toBe(wanted);
  await api.dispose();
});

test("ADMIN-2 keeping the saved value after a conflict shows the saved value", async ({ page }) => {
  const api = await Api.owner();
  const key = "sharing.snapshots_per_org";
  const old = await stored(api, key);
  await signInOwner(page);
  await page.goto("/admin/server/sharing");
  const field = row(page, key).getByRole("textbox");
  const shown = await field.inputValue();
  // Someone else changes it and changes it back: the version moved, the value did not.
  for (const value of [Number(old.value) + 1, Number(old.value)]) {
    const now = await stored(api, key);
    const done = await api.context.patch(`/api/admin/settings/${key}`, {
      data: { value, version: now.version },
    });
    expect(done.status()).toBe(200);
  }
  await field.fill("77");
  await field.press("Enter");
  await page.getByRole("button", { name: t("admin.conflict.keepStored") }).click();
  await expect(page.getByRole("button", { name: t("admin.conflict.keepStored") })).toBeHidden();
  await page.waitForTimeout(1000);
  const value = await field.inputValue();
  expect((await stored(api, key)).value, "the server kept its value").toBe(old.value);
  await resetSetting(api, old);
  expect(value, "the field shows the saved value the person chose to keep").toBe(shown);
  await api.dispose();
});

test("ADMIN-3 typing in the next settings field while a save runs loses nothing", async ({
  page,
}) => {
  const api = await Api.owner();
  const old = await stored(api, "sharing.max_expiry_days");
  await signInOwner(page);
  await page.goto("/admin/server/sharing");
  await slow(page, SETTING, "PATCH");
  const first = row(page, "sharing.max_expiry_days").getByRole("textbox");
  const second = row(page, "sharing.snapshots_per_org").getByRole("textbox");
  await first.fill(String(Number(old.value) - 3));
  await first.press("Tab");
  await second.click();
  await second.press("ControlOrMeta+a");
  await second.pressSequentially("123456", { delay: 150 });
  const typed = await second.inputValue();
  await second.press("Escape");
  await page.waitForTimeout(2500);
  await resetSetting(api, old);
  expect(typed.replace(/\D/g, ""), "every key typed arrives in the field").toBe("123456");
  await api.dispose();
});

test("ADMIN-4 undo after a double click on a switch brings the first state back", async ({
  page,
}) => {
  const api = await Api.owner();
  const key = "cors.allow_credentials";
  const old = await stored(api, key);
  await signInOwner(page);
  await page.goto("/admin/server/cors");
  await slow(page, SETTING, "PATCH", 500);
  const seen = count(page, SETTING, "PATCH");
  const control = row(page, key).getByRole("switch");
  const was = await control.isChecked();
  await control.dblclick();
  await expect.poll(() => seen.sent.length).toBeGreaterThan(0);
  await page.waitForTimeout(3000);
  const after = (await stored(api, key)).value;
  await page.getByRole("button", { name: t("common.undo") }).last().click();
  await page.waitForTimeout(2500);
  const undone = (await stored(api, key)).value;
  await resetSetting(api, old);
  expect(
    { sent: seen.sent.length, after, undone },
    "two clicks end where they began, or one change whose undo brings the first state back",
  ).toEqual(after === was ? { sent: 2, after: was, undone: !was } : { sent: seen.sent.length, after: !was, undone: was });
  await api.dispose();
});

test("ADMIN-5 a refused settings value is not lost silently when the page is left", async ({
  page,
}) => {
  const api = await Api.owner();
  const key = "sharing.max_expiry_days";
  const old = await stored(api, key);
  await signInOwner(page);
  await page.goto("/admin/server/sharing");
  await slow(page, SETTING, "PATCH", 1000);
  const answers: number[] = [];
  page.on("response", (response) => {
    if (response.request().method() === "PATCH" && SETTING.test(response.url())) {
      answers.push(response.status());
    }
  });
  await row(page, key).getByRole("textbox").fill("999999999");
  // A click on the next section leaves the field, which saves, and the page.
  await page.getByRole("link", { name: t("settings.section.cors.label"), exact: true }).click();
  await expect(page.locator("#settings-section-title")).toHaveText(t("settings.section.cors.label"));
  await expect.poll(() => answers.length, "the save was answered").toBe(1);
  expect(answers[0], "the server refused the value").toBeGreaterThanOrEqual(400);
  const said = page
    .getByRole("alert")
    .or(page.getByRole("dialog"))
    .filter({ hasText: /\S/ });
  await page.waitForTimeout(1500);
  const told = await said.count();
  await resetSetting(api, old);
  expect(told, "a message says that the change was not saved").toBeGreaterThan(0);
  await api.dispose();
});

test("ADMIN-6 two allowed origins added quickly are both stored", async ({ page }) => {
  const api = await Api.owner();
  const key = "cors.allowed_origins";
  const old = await stored(api, key);
  await signInOwner(page);
  await page.goto("/admin/server/cors");
  await slow(page, SETTING, "PATCH");
  const field = row(page, key).getByRole("textbox");
  await field.fill("https://one.example");
  await field.press("Enter");
  await expect(field).toHaveValue("");
  await field.fill("https://two.example");
  await field.press("Enter");
  await page.waitForTimeout(5000);
  const now = (await stored(api, key)).value;
  await resetSetting(api, old);
  expect(now, "both origins are stored").toEqual(["https://one.example", "https://two.example"]);
  await api.dispose();
});

test("ADMIN-6b two CORS methods ticked off quickly both stay off", async ({ page }) => {
  const api = await Api.owner();
  const key = "cors.allowed_methods";
  const old = await stored(api, key);
  await signInOwner(page);
  await page.goto("/admin/server/cors");
  await slow(page, SETTING, "PATCH");
  const boxes = row(page, key).getByRole("checkbox");
  const first = boxes.nth(0);
  const second = boxes.nth(1);
  const was = [await first.isChecked(), await second.isChecked()];
  await first.click();
  await page.waitForTimeout(250);
  await second.click();
  await page.waitForTimeout(5000);
  const now = [await first.isChecked(), await second.isChecked()];
  await resetSetting(api, old);
  expect(now, "both boxes changed").toEqual(was.map((on) => !on));
  await api.dispose();
});

test("ADMIN-7 an origin whose save failed stays in the field", async ({ page }) => {
  const api = await Api.owner();
  await signInOwner(page);
  await page.goto("/admin/server/cors");
  const seen = count(page, SETTING, "PATCH");
  await page.route(SETTING, (route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({ status: 503, contentType: "application/json", body: "{}" })
      : route.continue(),
  );
  const field = row(page, "cors.allowed_origins").getByRole("textbox");
  await field.fill("https://a-long-name-to-type-again.example");
  await field.press("Enter");
  await expect.poll(() => seen.sent.length).toBe(1);
  await page.waitForTimeout(1500);
  expect(await field.inputValue(), "the typed origin is still there").toBe(
    "https://a-long-name-to-type-again.example",
  );
  await api.dispose();
});

test("ADMIN-23 the sign-in page dialog can save after someone else saved", async ({ page }) => {
  const api = await Api.owner();
  await signInOwner(page);
  await page.goto("/admin/server/appearance");
  await page.getByRole("button", { name: t("settings.signInPage.edit"), exact: true }).last().click();
  const dialog = page.getByRole("dialog", { name: t("settings.signInPage.title") });
  const key = (await (await api.context.get("/api/admin/settings")).json()).items
    .map((item: { key: string }) => item.key)
    .find((name: string) => /signin.*welcome|welcome/.test(name)) as string;
  const old = await stored(api, key);
  const other = await api.context.patch(`/api/admin/settings/${key}`, {
    data: { value: "Theirs", version: old.version },
  });
  expect(other.status()).toBe(200);
  await dialog.getByLabel(t("settings.signInPage.welcome")).fill("Mine");
  const save = dialog.getByRole("button", { name: t("settings.signInPage.save"), exact: true });
  await save.click();
  await expect(dialog.getByRole("alert").or(dialog.locator(".field-error")).first()).toBeVisible();
  await page.waitForTimeout(1500);
  await save.click();
  await page.waitForTimeout(2500);
  const now = (await stored(api, key)).value;
  await resetSetting(api, old);
  expect(now, "the second Save, after the conflict was shown, stores the text").toBe("Mine");
  await api.dispose();
});

test("ADMIN-24b a choice taken back while it is being saved ends as it was", async ({ page }) => {
  const api = await Api.owner();
  const key = "appearance.default_theme_light";
  const old = await stored(api, key);
  await signInOwner(page);
  await page.goto("/admin/server/appearance");
  await slow(page, SETTING, "PATCH", 1500);
  const seen = count(page, SETTING, "PATCH");
  const radios = row(page, key).getByRole("radio");
  await expect(radios.first()).toBeVisible();
  const states = await radios.evaluateAll((all) =>
    all.map((one) => (one as HTMLInputElement).checked || one.getAttribute("aria-checked") === "true"),
  );
  const current = states.indexOf(true);
  const other = current === 0 ? 1 : 0;
  await radios.nth(other).click({ force: true });
  await expect.poll(() => seen.sent.length, "control: the first choice was sent").toBe(1);
  await page.waitForTimeout(300);
  await radios.nth(current).click({ force: true });
  await page.waitForTimeout(5000);
  const now = (await stored(api, key)).value;
  await resetSetting(api, old);
  expect(now, "the last choice is the one that is stored").toBe(old.value);
  await api.dispose();
});
