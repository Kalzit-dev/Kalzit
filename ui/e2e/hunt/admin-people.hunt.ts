import { Api, unique } from "../support/api";
import { t } from "../support/i18n";
import { selectOption } from "../support/select";
import { expect, signInOwner, test } from "../support/test";
import { count, slow, toast } from "./admin-support";

test.beforeEach(({ consoleGuard }) => consoleGuard.allow(/Failed to load resource/));

async function role(api: Api, name: string): Promise<string> {
  const made = await api.context.post(`/api/orgs/${api.orgId}/roles`, {
    data: { name, description: "Old words", permissions: ["dashboards:read"] },
  });
  expect(made.ok(), await made.text()).toBe(true);
  return ((await made.json()) as { id: string }).id;
}

test("ADMIN-11 saving a role's name keeps the description being typed", async ({ page }) => {
  const api = await Api.owner();
  const id = await role(api, unique("Hunt role"));
  await signInOwner(page);
  await page.goto(`/admin/org/roles/${id}`);
  const name = page.getByLabel(t("admin.roles.name"), { exact: true });
  const words = page.getByLabel(t("admin.roles.description"), { exact: true });
  await expect(words).toHaveValue("Old words");
  await slow(page, /\/roles\/[^/]+$/, "PATCH", 800);
  const renamed = unique("Renamed");
  await name.fill(renamed);
  await name.press("Tab");
  await words.fill("A long description typed right after the name");
  await expect(toast(page)).toContainText(t("admin.roles.saved", { name: renamed }));
  await page.waitForTimeout(800);
  await expect(words, "the typed description is still there").toHaveValue(
    "A long description typed right after the name",
    { timeout: 1000 },
  );
  await api.dispose();
});

test("ADMIN-12a two permissions ticked quickly are both saved", async ({ page }) => {
  const api = await Api.owner();
  const id = await role(api, unique("Hunt ticks"));
  await signInOwner(page);
  await page.goto(`/admin/org/roles/${id}`);
  await slow(page, /\/roles\/[^/]+$/, "PATCH", 1000);
  const off = page.getByRole("main").locator('input[type="checkbox"]:not(:checked):enabled');
  await expect(off.first()).toBeVisible();
  const first = await off.nth(0).elementHandle();
  const second = await off.nth(1).elementHandle();
  // By hand: a person's click does not wait until the box takes clicks again.
  await second?.scrollIntoViewIfNeeded();
  const [one, two] = [await first?.boundingBox(), await second?.boundingBox()];
  if (!one || !two) throw new Error("no boxes to tick");
  await page.mouse.click(one.x + one.width / 2, one.y + one.height / 2);
  await page.waitForTimeout(300);
  await page.mouse.click(two.x + two.width / 2, two.y + two.height / 2);
  await page.waitForTimeout(4500);
  const roles = (await (await api.context.get(`/api/orgs/${api.orgId}/roles`)).json()) as {
    items: { id: string; permissions: string[] }[];
  };
  const now = roles.items.find((item) => item.id === id)?.permissions ?? [];
  expect(now.length, "both ticks are stored with the one the role had").toBe(3);
  await api.dispose();
});

test("ADMIN-12b time zone and language chosen right after each other are both kept", async ({
  pageAs,
}) => {
  const api = await Api.owner();
  const member = await api.createMember(unique("Hunt Prefs"), "viewer");
  const page = await pageAs(member.email, member.password);
  await page.goto("/account/profile");
  await slow(page, /\/api\/me\/preferences$/, "PATCH", 1500);
  await selectOption(page.getByLabel(t("shell.preferences.timeZone"), { exact: true }), {
    value: "Europe/Paris",
  });
  // By keyboard, as fast as a person: no waiting until the control takes a choice again.
  const format = page.getByLabel(t("shell.preferences.regionalFormat"), { exact: true });
  await format.focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  const choice = page
    .locator('[role="option"]')
    .filter({ hasText: /German|Deutsch/ })
    .first();
  const offered = await choice.isVisible();
  if (offered) await choice.click({ force: true });
  await page.waitForTimeout(5000);
  const mine = await Api.signIn(member.email, member.password);
  const now = (await (await mine.context.get("/api/me/preferences")).json()) as Record<
    string,
    unknown
  >;
  expect(
    { timeZone: now.timeZone, regionalFormat: now.regionalFormat },
    `both choices are stored (the list opened: ${offered})`,
  ).toEqual({ timeZone: "Europe/Paris", regionalFormat: "de" });
  await mine.dispose();
  await api.dispose();
});

test("ADMIN-13a a name corrected while the first one is being saved is saved too", async ({
  pageAs,
}) => {
  const api = await Api.owner();
  const member = await api.createMember(unique("Hunt Name"), "viewer");
  const page = await pageAs(member.email, member.password);
  await page.goto("/account/profile");
  const name = page.getByLabel(t("admin.account.name"), { exact: true });
  const address = /\/api\/me(\/profile)?$/;
  const seen = count(page, address, "PATCH");
  await slow(page, address, "PATCH", 1500);
  await name.fill("Kim Tippo");
  await name.press("Enter");
  await expect.poll(() => seen.sent.length, "the first save is on its way").toBe(1);
  await name.fill("Kim Typo-Free");
  await name.press("Enter");
  await expect(toast(page)).toContainText(t("admin.account.nameSaved"));
  await page.waitForTimeout(2500);
  expect(await name.inputValue(), "the corrected name stands and is not taken back").toBe(
    "Kim Typo-Free",
  );
  await api.dispose();
});

test("ADMIN-13b name and contact address of a team filled in one after the other", async ({
  page,
}) => {
  const api = await Api.owner();
  const id = await api.createTeam(unique("Hunt team"), []);
  await signInOwner(page);
  await page.goto(`/admin/org/teams/${id}`);
  const address = new RegExp(`/teams/${id}$`);
  const seen = count(page, address, "PATCH");
  await slow(page, address, "PATCH", 2000);
  const name = page.getByRole("textbox", { name: t("admin.teams.name"), exact: true });
  const contact = page.getByRole("textbox", { name: t("admin.teams.settings.contactEmail") });
  await name.fill(unique("Hunt new name"));
  await name.press("Tab");
  await contact.fill("team@example.com");
  await contact.press("Tab");
  await page.waitForTimeout(5500);
  expect(seen.sent.length, "the name was saved").toBeGreaterThan(0);
  const teams = (await (await api.context.get(`/api/orgs/${api.orgId}/teams/${id}`)).json()) as {
    contactEmail?: string | null;
  };
  const said = await page.getByRole("alert").filter({ hasText: /\S/ }).count();
  expect(
    { stored: teams.contactEmail ?? null, shown: await contact.inputValue(), said },
    "the contact address is saved as well",
  ).toEqual({ stored: "team@example.com", shown: "team@example.com", said: 0 });
  await api.dispose();
});

async function newOrg(api: Api): Promise<string> {
  const me = (await (await api.context.get("/api/me")).json()) as {
    id?: string;
    user?: { id: string };
  };
  const made = await api.context.post("/api/admin/orgs", {
    data: { name: unique("Zz hunt org"), ownerUserId: me.id ?? me.user?.id },
  });
  expect(made.ok(), await made.text()).toBe(true);
  return ((await made.json()) as { id: string }).id;
}

test("ADMIN-13c two quotas filled in one after the other are both saved", async ({ page }) => {
  const api = await Api.owner();
  const org = await newOrg(api);
  await signInOwner(page);
  await page.goto(`/admin/server/organizations/${org}?tab=quotas`);
  await slow(page, /\/quotas$/, "PUT", 2000);
  const members = page.getByRole("textbox", { name: t("admin.orgs.quota.kind.members") });
  const boards = page.getByRole("textbox", { name: t("admin.orgs.quota.kind.dashboards") });
  await members.fill("41");
  await members.press("Tab");
  await boards.fill("42");
  await boards.press("Tab");
  await page.waitForTimeout(5500);
  const now = (await (await api.context.get(`/api/admin/orgs/${org}/quotas`)).json()) as {
    quotas: { kind: string; serverMax: number | null }[];
  };
  const of = (kind: string) => now.quotas.find((quota) => quota.kind === kind)?.serverMax;
  expect({ members: of("members"), dashboards: of("dashboards") }, "both are stored").toEqual({
    members: 41,
    dashboards: 42,
  });
  await api.dispose();
});

test("ADMIN-14 a quota whose save failed stays in its field", async ({ page }) => {
  const api = await Api.owner();
  const org = await newOrg(api);
  await signInOwner(page);
  await page.goto(`/admin/server/organizations/${org}?tab=quotas`);
  const seen = count(page, /\/quotas$/, "PUT");
  await page.route(/\/quotas$/, (route) =>
    route.request().method() === "PUT"
      ? route.fulfill({ status: 503, contentType: "application/json", body: "{}" })
      : route.continue(),
  );
  const members = page.getByRole("textbox", { name: t("admin.orgs.quota.kind.members") });
  await members.fill("41");
  await members.press("Enter");
  await expect.poll(() => seen.sent.length).toBe(1);
  await page.waitForTimeout(1500);
  expect(await members.inputValue(), "the typed number is still there").toBe("41");
  await api.dispose();
});

test("ADMIN-16 the own-role question does not open with an older error", async ({ pageAs }) => {
  const api = await Api.owner();
  const other = await api.createMember(unique("Hunt Other"), "viewer");
  const me = await api.createMember(unique("Hunt Self"), "admin");
  const page = await pageAs(me.email, me.password);
  await page.goto("/admin/org/members");
  let refuse = true;
  await page.route(/\/members\/[^/]+$/, (route) =>
    route.request().method() !== "GET" && refuse
      ? route.fulfill({ status: 503, contentType: "application/json", body: "{}" })
      : route.continue(),
  );
  const theirs = page.getByLabel(t("admin.members.roleOf", { name: other.name }));
  await selectOption(theirs, { value: "editor" });
  await expect(page.getByRole("alert").filter({ hasText: /\S/ }).first()).toBeVisible();
  await page.waitForTimeout(1500);
  refuse = false;
  await selectOption(page.getByRole("row").filter({ hasText: me.email }).getByRole("combobox"), {
    value: "editor",
  });
  const dialog = page.getByRole("dialog", { name: t("admin.members.ownRoleTitle") });
  await expect(dialog).toBeVisible();
  const text = await dialog.getByRole("alert").allInnerTexts();
  await dialog.getByRole("button", { name: t("admin.common.cancel") }).click();
  expect(text.join(""), "nothing went wrong with the own role yet").toBe("");
  await api.dispose();
});

test("ADMIN-18 copying a new token says so where a sighted person sees it", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const api = await Api.owner();
  const name = unique("hunt").replaceAll(" ", "-");
  const made = await api.context.post(`/api/orgs/${api.orgId}/service-accounts`, {
    data: { name, role: "viewer" },
  });
  expect(made.ok(), await made.text()).toBe(true);
  await signInOwner(page);
  await page.goto("/admin/org/service-accounts");
  await page.getByRole("main").getByRole("button", { name, exact: true }).click();
  await page
    .getByRole("button", { name: t("admin.serviceAccounts.createToken"), exact: true })
    .or(page.getByRole("button", { name: t("admin.serviceAccounts.createTokenNamed", { name }) }))
    .first()
    .click();
  const form = page.getByRole("dialog", { name: t("admin.serviceAccounts.tokenFor", { name }) });
  await form.getByRole("textbox").first().fill("hunt");
  await form.getByRole("button", { name: t("admin.serviceAccounts.createToken") }).click();
  const shown = page.getByRole("dialog", { name: t("admin.serviceAccounts.shownTitle") });
  const copy = shown.getByRole("button", { name: t("admin.serviceAccounts.copy"), exact: true });
  await expect(copy).toBeVisible();
  const before = await shown.screenshot();
  await copy.click();
  await expect(shown.locator('[role="status"]').first()).toHaveText(
    t("admin.serviceAccounts.copied"),
  );
  const visible = await page.evaluate((word) => {
    return [...document.querySelectorAll("body *")].some((element) => {
      const box = element.getBoundingClientRect();
      return (
        element.childElementCount === 0 &&
        element.textContent?.trim().startsWith(word) === true &&
        box.width > 4 &&
        box.height > 4
      );
    });
  }, t("admin.serviceAccounts.copied"));
  expect(before.length).toBeGreaterThan(0);
  expect(visible, "something visible says that the token was copied").toBe(true);
  await api.dispose();
});

test("ADMIN-19 a failed removal of an expired invitation says so", async ({ page }) => {
  await page.route(/\/api\/orgs\/[^/]+\/invitations(\/[^/]+)?(\?.*)?$/, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({
          json: {
            items: [
              {
                id: "expired-one",
                email: "late@example.com",
                role: "viewer",
                teamId: null,
                teamName: null,
                invitedByName: null,
                createdAt: Date.now() - 9 * 86_400_000,
                expiresAt: Date.now() - 86_400_000,
                state: "expired",
                delivery: "none",
                deliveryDetail: null,
                deliveredAt: null,
              },
            ],
            nextCursor: null,
          },
        })
      : route.fulfill({ status: 503, contentType: "application/json", body: "{}" }),
  );
  await signInOwner(page);
  await page.goto("/admin/org/members");
  const seen = count(page, /\/invitations\/expired-one$/, "DELETE");
  const remove = page.getByRole("button", {
    name: t("admin.invitations.removeNamed", { email: "late@example.com" }),
  });
  if (!(await remove.isVisible().catch(() => false))) {
    await page
      .getByRole("tab", { name: /invit/i })
      .or(page.getByRole("link", { name: /invitations/i }))
      .first()
      .click();
  }
  await remove.click();
  await expect.poll(() => seen.sent.length, "the removal was sent").toBe(1);
  await page.waitForTimeout(1500);
  expect(
    await page.getByRole("alert").filter({ hasText: /\S/ }).count(),
    "a message says that the invitation is still there",
  ).toBeGreaterThan(0);
});

test("ADMIN-20 adding to a big team offers no one who is in it, and the search finds all", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const api = await Api.owner();
  const ids: { id: string; name: string }[] = [];
  const tag = unique("Zbig").replaceAll(" ", "");
  for (let index = 0; index < 56; index++) {
    ids.push(await api.createMember(`${tag} ${String(index).padStart(2, "0")}`, "viewer"));
  }
  const team = await api.createTeam(
    unique("Hunt big team"),
    ids.map((member) => member.id),
  );
  await signInOwner(page);
  await page.goto(`/admin/org/teams/${team}`);
  const list = page.getByRole("main");
  await expect(list.getByText(`${tag} 55`, { exact: true }).first()).toBeVisible();
  const last = `${tag} 00`;
  const loaded = await list.getByText(last, { exact: true }).count();
  expect(loaded, "control: the first member added is on a later page").toBe(0);
  await page.getByRole("button", { name: t("admin.teams.addMember") }).click();
  const dialog = page.getByRole("dialog", { name: t("admin.teams.addMemberTitle") });
  const control = dialog.getByLabel(t("admin.teams.member"), { exact: true });
  await expect(control).toBeVisible();
  await control.click();
  await page.waitForTimeout(800);
  const offered = await page.getByRole("option").filter({ hasText: tag }).allInnerTexts();
  await page.keyboard.press("Escape");
  expect(offered, "no one who is in the team already is offered").toEqual([]);
  await api.dispose();
});

test("ADMIN-20b the search of a big team finds a member of a later page", async ({ page }) => {
  test.setTimeout(300_000);
  const api = await Api.owner();
  const ids: string[] = [];
  const tag = unique("Zfind").replaceAll(" ", "");
  for (let index = 0; index < 53; index++) {
    ids.push((await api.createMember(`${tag} ${String(index).padStart(2, "0")}`, "viewer")).id);
  }
  const team = await api.createTeam(unique("Hunt search team"), ids);
  await signInOwner(page);
  await page.goto(`/admin/org/teams/${team}`);
  const main = page.getByRole("main");
  await expect(main.getByText(`${tag} 52`).first()).toBeVisible();
  const search = page.getByRole("searchbox", { name: t("admin.teams.searchMember") });
  await search.fill(`${tag} 52`);
  await expect(main.getByText(`${tag} 52`).first(), "control: the search works").toBeVisible();
  await search.fill(`${tag} 00`);
  await page.waitForTimeout(2000);
  expect(
    await main
      .getByRole("listitem")
      .filter({ hasText: `${tag} 00` })
      .count(),
    "the member is found",
  ).toBeGreaterThan(0);
  await api.dispose();
});

test("ADMIN-21 a role being created is not lost on Back without a question", async ({ page }) => {
  await signInOwner(page);
  await page.goto("/admin/org/roles");
  await page
    .getByRole("link", { name: t("admin.roles.create") })
    .or(page.getByRole("button", { name: t("admin.roles.create") }))
    .first()
    .click();
  await expect(page).toHaveURL(/roles\/new/);
  const name = page.getByLabel(t("admin.roles.name"), { exact: true });
  await name.fill("A role with many ticks");
  const boxes = page.getByRole("main").locator('input[type="checkbox"]:enabled');
  for (let index = 0; index < 5; index++) await boxes.nth(index).check();
  await page.goBack();
  const question = page.getByRole("dialog").or(page.getByRole("alertdialog"));
  await expect(question, "it asks first").toBeVisible();
  await question.getByRole("button", { name: t("common.dialog.cancel"), exact: true }).click();
  await expect(page).toHaveURL(/roles\/new/);
  await expect(name, "the role is still there").toHaveValue("A role with many ticks");
  for (let index = 0; index < 5; index++) await expect(boxes.nth(index)).toBeChecked();
});

test("ADMIN-22 Newer leads back at once after a double click on Older", async ({ page }) => {
  const api = await Api.owner();
  for (let index = 0; index < 130; index++) {
    const id = await api.createTeam(unique("Hunt audit"), []);
    await api.context.delete(`/api/orgs/${api.orgId}/teams/${id}`);
  }
  await signInOwner(page);
  await page.goto("/admin/org/audit");
  const older = page.getByRole("button", { name: t("admin.audit.older") });
  const newer = page.getByRole("button", { name: t("admin.audit.newer") });
  await expect(older).toBeEnabled();
  await page.route(/\/audit(\?|$)/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    await route.continue();
  });
  await older.dblclick();
  await page.waitForTimeout(3000);
  await newer.click();
  await page.waitForTimeout(2500);
  await expect(newer, "one step back is the first page").toBeDisabled({ timeout: 1000 });
  await api.dispose();
});
