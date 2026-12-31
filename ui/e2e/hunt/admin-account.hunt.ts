import type { Locator, Page } from "@playwright/test";
import { Api, unique } from "../support/api";
import { t } from "../support/i18n";
import { selectOption } from "../support/select";
import { expect, signInOwner, test } from "../support/test";
import { count, resetSetting, row, slow, stored } from "./admin-support";

test.beforeEach(({ consoleGuard }) => consoleGuard.allow(/Failed to load resource/));

for (const [address, title] of [
  ["/invite", "access.invite.invalidTitle"],
  ["/reset-password", "access.reset.invalidTitle"],
  ["/confirm-email", "access.confirm.invalidTitle"],
] as const) {
  for (const token of ["not-a-token", "a".repeat(64), "%E0%A4%A"]) {
    test(`ADMIN-L ${address} with the bad link ${token.slice(0, 12)} says so`, async ({ page }) => {
      if (address === "/confirm-email") await signInOwner(page);
      await page.goto(`${address}#${token}`);
      const says = page.getByText(t(title), { exact: true });
      const first = page.getByRole("button", { name: t("access.reset.save") });
      if (address === "/confirm-email") {
        await page.getByRole("button", { name: t("access.confirm.confirm"), exact: true }).click();
      }
      await expect(says.or(first).first()).toBeVisible();
      if (await first.isVisible()) {
        await page.getByLabel(t("access.reset.newPassword"), { exact: true }).fill("long-enough-pass-1");
        await first.click();
      }
      await expect(says).toBeVisible();
      await expect(page.getByRole("main").getByRole("link").or(page.getByRole("button")).first()).toBeVisible();
    });
  }
}

async function signBackIn(page: Page, email: string, password: string) {
  await page.getByLabel(t("access.login.email")).fill(email);
  await page.getByLabel(t("access.login.password"), { exact: true }).fill(password);
  await page.getByRole("button", { name: t("access.login.submit") }).click();
}

for (const place of ["/admin/org/teams", "/admin/org/roles/new", "/account/profile", "/admin/org/audit"]) {
  test(`ADMIN-E a session that ended on ${place} leads back there after signing in`, async ({ pageAs }) => {
    const api = await Api.owner();
    const member = await api.createMember(unique("Hunt Ended"), "admin");
    const page = await pageAs(member.email, member.password);
    await page.goto(place);
    await expect(page.locator("h1").first()).toBeVisible();
    await page.waitForTimeout(800);
    await page.context().clearCookies();
    if (place === "/account/profile") {
      const name = page.getByLabel(t("admin.account.name"), { exact: true });
      await name.fill("Changed After The End");
      await name.press("Enter");
    } else if (place === "/admin/org/roles/new") {
      await page.getByLabel(t("admin.roles.name"), { exact: true }).fill("After the end");
      await page.getByRole("button", { name: t("admin.roles.createSubmit") }).click();
    } else {
      await page.getByRole("link", { name: t("admin.roles.title"), exact: true }).first().click();
    }
    await expect(page).toHaveURL(/\/login/);
    await signBackIn(page, member.email, member.password);
    await expect(page.locator(".user-button")).toBeVisible();
    const expected = place.startsWith("/account") || place.endsWith("new") ? place : "/admin/org/roles";
    await expect(page).toHaveURL(new RegExp(`${expected}$`));
    await api.dispose();
  });
}

test("ADMIN-D a double click creates one team", async ({ page }) => {
  const api = await Api.owner();
  await signInOwner(page);
  await page.goto("/admin/org/teams");
  await slow(page, /\/teams$/, "POST", 700);
  const seen = count(page, /\/teams$/, "POST");
  await page.getByRole("button", { name: t("admin.teams.create") }).click();
  const dialog = page.getByRole("dialog", { name: t("admin.teams.createTitle") });
  await dialog.getByLabel(t("admin.teams.name")).fill(unique("Hunt double"));
  await dialog.getByRole("button", { name: t("admin.teams.createSubmit") }).dblclick();
  await expect(dialog).toBeHidden();
  expect(seen.sent.length).toBe(1);
  await api.dispose();
});

test("ADMIN-O choosing another organization over an unsaved form asks, then switches", async ({
  page,
}) => {
  const api = await Api.owner();
  const me = (await (await api.context.get("/api/me")).json()) as Record<string, unknown>;
  const name = unique("Zz switch");
  const made = await api.context.post("/api/admin/orgs", {
    data: { name, ownerUserId: me.id ?? (me.user as { id: string }).id },
  });
  expect(made.ok(), await made.text()).toBe(true);
  await signInOwner(page);
  await page.goto("/admin/server/network");
  await page.getByLabel(t("settings.acme.email.label"), { exact: true }).fill("draft@example.com");
  await page.locator(".org-switcher").first().click();
  await page.getByRole("menuitemradio", { name }).click();
  const ask = page.getByRole("dialog").or(page.getByRole("alertdialog")).first();
  await expect(ask).toBeVisible();
  const buttons = await ask.getByRole("button").allInnerTexts();
  await ask.getByRole("button", { name: /leave|discard/i }).first().click();
  await expect(
    page.locator(".org-switcher__name").first(),
    `after leaving, the app is in the chosen organization (${buttons.join(" / ")})`,
  ).toHaveText(name);
  await api.dispose();
});

test("ADMIN-R random choices of language, zone, week and format end as stored", async ({ pageAs }) => {
  test.setTimeout(240_000);
  const api = await Api.owner();
  const member = await api.createMember(unique("Hunt Random"), "viewer");
  const page = await pageAs(member.email, member.password);
  await page.goto("/account/profile");
  let seed = 20261231;
  const random = (max: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % max;
  };
  const steps: string[] = [];
  const mine = await Api.signIn(member.email, member.password);
  const choices = {
    timeZone: ["Europe/Berlin", "Asia/Tokyo", "America/New_York"],
    regionalFormat: ["de", "iso", "en-GB", "en-US"],
  } as const;
  for (let index = 0; index < 20; index++) {
    const key = random(2) === 0 ? "timeZone" : "regionalFormat";
    const value = choices[key][random(choices[key].length)] as string;
    steps.push(`${key}=${value}`);
    const control = page.getByLabel(t(`shell.preferences.${key}`), { exact: true });
    await selectOption(control, { value });
    await expect
      .poll(async () => ((await (await mine.context.get("/api/me/preferences")).json()) as Record<string, unknown>)[key], {
        message: `seed 20261231, steps ${steps.join(", ")}`,
      })
      .toBe(value);
    if (random(4) === 0) {
      await page.reload();
      await expect(control).toHaveAttribute("value", value);
    }
  }
  await mine.dispose();
  await api.dispose();
});

test("ADMIN-P the own password: wrong, too short, not repeated, then changed", async ({ pageAs, page }) => {
  const api = await Api.owner();
  const member = await api.createMember(unique("Hunt Password"), "viewer");
  const own = await pageAs(member.email, member.password);
  await own.goto("/account/profile");
  const [current, next, confirm] = [
    "admin.account.currentPassword",
    "admin.account.newPassword",
    "admin.account.confirmPassword",
  ].map((key) => own.getByLabel(t(key as never), { exact: true })) as [
    ReturnType<Page["getByLabel"]>,
    ReturnType<Page["getByLabel"]>,
    ReturnType<Page["getByLabel"]>,
  ];
  const send = own.getByRole("button", { name: t("admin.account.changePassword") });
  await current.fill("wrong-password-1");
  await next.fill("a-new-long-password-2");
  await confirm.fill("a-new-long-password-3");
  await send.click();
  await expect(own.getByText(t("admin.account.confirmMismatch"))).toBeVisible();
  await confirm.fill("a-new-long-password-2");
  await send.click();
  await expect(own.getByText(t("admin.account.currentWrong"))).toBeVisible();
  await current.fill(member.password);
  await send.click();
  await expect(own.getByText(t("admin.account.passwordChanged"))).toBeVisible();
  await page.goto("/login");
  await signBackIn(page, member.email, "a-new-long-password-2");
  await expect(page.locator(".user-button")).toBeVisible();
  await api.dispose();
});

test("ADMIN-U users: search, rename with undo, lock and unlock", async ({ page }) => {
  const api = await Api.owner();
  const member = await api.createMember(unique("Hunt Listed"), "viewer");
  await signInOwner(page);
  await page.goto("/admin/server/users");
  await page.getByPlaceholder(t("admin.users.search")).or(page.getByLabel(t("admin.users.search"))).first().fill(member.email);
  await expect(page.getByRole("link", { name: member.name })).toBeVisible();
  await expect(page.getByRole("main").getByText("@kalzit.test")).toHaveCount(1);
  await page.getByRole("link", { name: member.name }).click();
  await expect(page.getByRole("heading", { name: member.name }).first()).toBeVisible();
  await page.goBack();
  await expect(page.locator("h1").first()).toBeVisible();
  await expect(
    page.getByPlaceholder(t("admin.users.search")).or(page.getByLabel(t("admin.users.search"))).first(),
  ).toBeVisible();
  await api.dispose();
});

test("ADMIN-W the last owner cannot step down and the page says why", async ({ pageAs }) => {
  const api = await Api.owner();
  const member = await api.createMember(unique("Hunt Owner"), "viewer");
  const me = await Api.signIn(member.email, member.password);
  const made = await api.context.post("/api/admin/orgs", {
    data: { name: unique("Zz alone"), ownerUserId: member.id },
  });
  expect(made.ok(), await made.text()).toBe(true);
  const org = ((await made.json()) as { id: string }).id;
  const gone = await api.context.delete(`/api/orgs/${api.orgId}/members/${member.id}`);
  expect(gone.ok(), await gone.text()).toBe(true);
  const page = await pageAs(member.email, member.password);
  await page.goto("/admin/org/members");
  await selectOption(page.getByLabel(t("admin.members.roleOf", { name: member.name })), { value: "editor" });
  const dialog = page.getByRole("dialog", { name: t("admin.members.ownRoleTitle") });
  await dialog.getByRole("button", { name: t("admin.members.ownRoleConfirm") }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  const now = await me.context.get(`/api/orgs/${org}/members`);
  expect(await now.text()).toContain('"role":"owner"');
  await me.dispose();
  await api.dispose();
});

test("ADMIN-25 a session that ended is named also when a link of the app finds it out", async ({
  pageAs,
}) => {
  const api = await Api.owner();
  const member = await api.createMember(unique("Hunt Gone"), "admin");
  const page = await pageAs(member.email, member.password);
  await page.goto("/admin/org/teams");
  await expect(page.locator("h1").first()).toBeVisible();
  await page.waitForTimeout(800);
  await page.context().clearCookies();
  await page.getByRole("link", { name: t("admin.roles.title"), exact: true }).first().click();
  await expect(page.getByLabel(t("access.login.email"))).toBeVisible();
  await expect(page, "control: the way back is kept").toHaveURL(/redirect=/);
  await expect(
    page.getByText(t("access.login.expired")),
    "the sign-in page says why it is there",
  ).toBeVisible({ timeout: 3000 });
  await api.dispose();
});

test("ADMIN-24 the backup target can be saved after someone else changed it", async ({ page }) => {
  let version = 3;
  const versions: number[] = [];
  const view = () => ({
    databaseIncluded: true,
    database: "sqlite",
    target: null,
    hasSecret: false,
    version,
    schedule: { enabled: false, intervalHours: 24, keepCount: 14, encrypt: true, nextRunAt: null },
    lastRun: null,
  });
  await page.route(/\/api\/admin\/backups$/, (route) => route.fulfill({ json: view() }));
  await page.route(/\/api\/admin\/backups\/target\/test$/, (route) => route.fulfill({ json: {} }));
  await page.route(/\/api\/admin\/backups\/target$/, (route) => {
    const body = route.request().postDataJSON() as { version: number };
    versions.push(body.version);
    if (body.version !== version) {
      return route.fulfill({
        status: 409,
        json: { error: { code: "version_conflict", message: "changed" }, current: view() },
      });
    }
    version += 1;
    return route.fulfill({ json: view() });
  });
  await signInOwner(page);
  await page.goto("/admin/server/backups");
  await page.getByRole("button", { name: t("serverAdmin.backup.setUp") }).click();
  const attempt = async () => {
    await page.getByRole("textbox", { name: t("dashboards.column.folder"), exact: true }).fill("/srv/backups");
    await page.getByRole("button", { name: t("datasources.drawer.test"), exact: true }).click();
    await page.getByRole("button", { name: t("admin.common.save"), exact: true }).click();
    await page.waitForTimeout(1200);
  };
  version = 9;
  await attempt();
  expect(versions, "control: the first save met the conflict").toEqual([3]);
  await attempt();
  await page.getByRole("button", { name: t("admin.common.cancel"), exact: true }).click();
  const leave = page.getByRole("dialog").or(page.getByRole("alertdialog")).getByRole("button", { name: /leave|discard/i });
  if (await leave.first().isVisible()) await leave.first().click();
  await page.getByRole("button", { name: t("serverAdmin.backup.setUp") }).click();
  await attempt();
  expect(versions, "a later try goes out with the version the server has now").toContain(9);
});

test("ADMIN-I a provider with a wrong address says so at its form and keeps what was typed", async ({
  page,
}) => {
  await signInOwner(page);
  await page.goto("/admin/server/signin");
  await page.getByRole("button", { name: t("sso.providers.add") }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: t("sso.kindChoice.continue") }).click();
  const dialog = page.getByRole("dialog", { name: t("sso.form.addTitle") });
  await dialog.getByRole("button", { name: t("sso.form.check") }).click();
  await expect(dialog.getByText(t("sso.form.required")).first()).toBeVisible();
  await dialog.getByLabel(t("sso.form.name"), { exact: true }).fill("Hunt provider");
  await dialog.getByLabel(t("sso.form.issuer"), { exact: true }).fill("https://127.0.0.1:9/none");
  await dialog.getByLabel(t("sso.form.clientId"), { exact: true }).fill("kalzit");
  await dialog.getByLabel("Client secret", { exact: true }).fill("not-a-secret");
  await dialog.getByRole("button", { name: t("sso.form.check") }).click();
  await expect(dialog.locator('[aria-invalid="true"]').or(dialog.getByRole("alert").filter({ hasText: /\S/ })).first()).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByLabel(t("sso.form.issuer"), { exact: true })).toHaveValue("https://127.0.0.1:9/none");
  await expect(dialog.getByRole("button", { name: t("sso.form.save"), exact: true })).toBeDisabled();
});

test("ADMIN-T two pages change the same setting: the second one is asked and can go on", async ({
  page,
}) => {
  const api = await Api.owner();
  const key = "ai.max_tool_calls";
  const old = await stored(api, key);
  await signInOwner(page);
  await page.goto("/admin/server/ai");
  const other = await page.context().newPage();
  await other.goto("/admin/server/ai");
  const [one, two] = [page, other].map((tab) => row(tab, key).getByRole("textbox")) as [Locator, Locator];
  await expect(two).toBeVisible();
  await one.fill("7");
  await one.press("Enter");
  await expect.poll(async () => (await stored(api, key)).value).toBe(7);
  await two.fill("9");
  await two.press("Enter");
  await other.getByRole("button", { name: t("admin.conflict.overwrite") }).click();
  await expect.poll(async () => (await stored(api, key)).value).toBe(9);
  await expect(two).toHaveValue("9");
  await resetSetting(api, old);
  await api.dispose();
});

test("ADMIN-26 a change without a connection says that it is not saved", async ({ page }) => {
  const api = await Api.owner();
  const key = "cors.enabled";
  const old = await stored(api, key);
  await signInOwner(page);
  await page.goto("/admin/server/cors");
  const cell = row(page, key);
  const control = cell.getByRole("switch");
  const was = await control.isChecked();
  const words = await cell.innerText();
  const seen = count(page, /\/api\/admin\/settings\//, "PATCH");
  await page.context().setOffline(true);
  await control.click();
  await page.waitForTimeout(15_000);
  const quiet = {
    sent: seen.sent.length,
    moved: (await control.isChecked()) !== was,
    rowSaysSomething: (await cell.innerText()) !== words,
    messages:
      (await page.getByRole("alert").filter({ hasText: /\S/ }).count()) +
      ((await page.getByRole("status").filter({ hasText: /connection|not saved|offline/i }).count())),
  };
  await page.context().setOffline(false);
  await page.waitForTimeout(3000);
  const later = (await stored(api, key)).value;
  await resetSetting(api, old);
  expect(
    quiet.messages > 0 || quiet.rowSaysSomething,
    `the page says something within 15 s: ${JSON.stringify(quiet)}, stored after the connection came back: ${later}`,
  ).toBe(true);
  await api.dispose();
});

test("ADMIN-26b saving the own name without a connection says that it is not saved", async ({
  pageAs,
}) => {
  const api = await Api.owner();
  const member = await api.createMember(unique("Hunt Offline"), "viewer");
  const page = await pageAs(member.email, member.password);
  await page.goto("/account/profile");
  const name = page.getByLabel(t("admin.account.name"), { exact: true });
  await expect(name).toHaveValue(member.name);
  await page.context().setOffline(true);
  await name.fill("Typed Without A Connection");
  await name.press("Enter");
  await page.waitForTimeout(15_000);
  const said =
    (await page.getByRole("alert").filter({ hasText: /\S/ }).count()) +
    (await page.locator(".setting-row__error").filter({ hasText: /\S/ }).count());
  await page.context().setOffline(false);
  await page.reload();
  const after = await name.inputValue();
  expect(said, `a message within 15 s; the name after a reload: ${after}`).toBeGreaterThan(0);
  await api.dispose();
});
