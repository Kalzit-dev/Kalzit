import type { Page } from "@playwright/test";
import { Api, type Member, unique } from "./support/api";
import { t } from "./support/i18n";
import { selectOption } from "./support/select";
import { expect, signInByRequest, test } from "./support/test";

/**
 * A lost connection, a session that ended and a second tab lose nothing and say what happened (bug
 * hunt 0.9.2; the ids are those of its findings). Without sentinels: the error messages these
 * tests bring about are what they look for.
 */

test.use({ sentinels: false });

// The requests that fail here, and the 401 of a session that ended.
test.beforeEach(({ consoleGuard }) =>
  consoleGuard.allow(/Failed to load resource|ERR_INTERNET_DISCONNECTED|preload|dynamically/),
);

/** An account of its own, so its preferences and organization disturb no other test. */
async function person(role: string): Promise<Member> {
  const owner = await Api.owner();
  const member = await owner.createMember(unique("Connection"), role);
  await owner.dispose();
  return member;
}

async function emptyDashboard(): Promise<string> {
  const owner = await Api.owner();
  const id = await owner.createDashboard({
    schemaVersion: 1,
    title: unique("Connection"),
    timeRange: { from: "now-6h", to: "now" },
    variables: [],
    panels: [],
  });
  await owner.dispose();
  return id;
}

const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });

/** Changes the dashboard's title in its settings: an unsaved draft. */
async function retitle(page: Page, title: string): Promise<void> {
  await page
    .getByRole("button", { name: t("dashboards.edit"), exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: t("dashboards.settings"), exact: true }).click();
  await page.getByLabel(t("dashboards.settings.dashboardTitle")).fill(title);
  await page.getByRole("button", { name: t("dashboards.editor.apply") }).click();
  await expect(heading(page, title)).toBeVisible();
}

/** The session ends on the server's side, and Save finds it out. */
async function saveWithoutSession(page: Page): Promise<void> {
  await page.context().clearCookies();
  await page.getByRole("button", { name: t("dashboards.save") }).click();
  const dialog = page.getByRole("dialog", { name: t("dashboards.save.title") });
  await dialog.getByRole("button", { name: t("dashboards.save.submit"), exact: true }).click();
  await expect(page.getByText(t("access.login.expired"))).toBeVisible();
}

async function signInHere(page: Page, who: Member): Promise<void> {
  await page.getByLabel(t("access.login.email")).fill(who.email);
  await page.getByLabel(t("access.login.password"), { exact: true }).fill(who.password);
  await page.getByRole("button", { name: t("access.login.submit") }).click();
}

test("SHELL-1 a change without a connection says so and is not sent later", async ({
  page,
  context,
}) => {
  const me = await person("editor");
  await signInByRequest(page, me.email, me.password);
  await page.goto("/account");
  const week = page.getByLabel(t("shell.preferences.weekStartsOn"));
  await expect(week).toBeVisible();
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "PATCH") sent.push(request.url());
  });
  await context.setOffline(true);
  await selectOption(week, { label: t("shell.preferences.week.saturday") });
  await expect(page.getByText(t("errors.network")).first()).toBeVisible();
  await expect(week).not.toHaveAttribute("aria-disabled", "true");
  const before = sent.length;
  const readAgain = page.waitForResponse(/\/api\//);
  await context.setOffline(false);
  // The reads of the page start again with the connection; a change that waited would go then too.
  await readAgain;
  await page.waitForLoadState("networkidle");
  expect(sent.length).toBe(before);
});

test("SHELL-1 a cancelled dialog makes nothing once the connection is back", async ({
  page,
  context,
}) => {
  const me = await person("admin");
  await signInByRequest(page, me.email, me.password);
  await page.goto("/dashboards");
  await page.getByRole("button", { name: t("dashboards.folders.new") }).click();
  const dialog = page.getByRole("dialog", { name: t("dashboards.folders.newTitle") });
  const name = unique("Never made");
  await dialog.getByLabel(t("dashboards.folders.name"), { exact: true }).fill(name);
  await context.setOffline(true);
  await dialog.getByRole("button", { name: t("dashboards.folders.save"), exact: true }).click();
  await expect(dialog.getByText(t("errors.network"))).toBeVisible();
  await dialog.getByRole("button", { name: t("dashboards.dialog.cancel") }).click();
  await expect(dialog).toHaveCount(0);
  const readAgain = page.waitForResponse(/\/api\//);
  await context.setOffline(false);
  await readAgain;
  await page.reload();
  await expect(heading(page, "Dashboards")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(page.getByText(name)).toHaveCount(0);
});

test("DATA-8 a server that answers is asked although the browser reports no network", async ({
  page,
}) => {
  const me = await person("editor");
  await signInByRequest(page, me.email, me.password);
  await page.goto("/account");
  const week = page.getByLabel(t("shell.preferences.weekStartsOn"));
  await expect(week).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await selectOption(week, { label: t("shell.preferences.week.sunday") });
  await expect(page.getByText(t("shell.preferences.saved.weekStart"))).toBeVisible();
});

test("SHELL-2 a page opened without a connection says so and opens on another try", async ({
  page,
  context,
}) => {
  const me = await person("editor");
  await signInByRequest(page, me.email, me.password);
  await page.goto("/dashboards");
  await expect(heading(page, "Dashboards")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await context.setOffline(true);
  // Never opened in this tab: its code is not here either.
  await page.locator('nav a[href$="/data-sources"]:visible').first().click();
  await expect(page).toHaveURL(/data-sources/);
  const retry = page.getByRole("button", { name: t("common.retry") }).first();
  await expect(retry).toBeVisible();
  await expect(heading(page, "Dashboards")).toHaveCount(0);
  // Still without a connection the app stays where it is.
  await retry.click();
  await expect(retry).toBeVisible();
  await context.setOffline(false);
  // Reading again on its own may have brought the page back before the click.
  await retry.click({ timeout: 2_000 }).catch(() => undefined);
  await expect(heading(page, t("datasources.title"))).toBeVisible();
});

test("SHELL-6 DASH-14 unsaved changes wait for the same person when the session ended", async ({
  page,
}) => {
  const id = await emptyDashboard();
  const me = await person("editor");
  await signInByRequest(page, me.email, me.password);
  await page.goto(`/dashboards/${id}`);
  const title = unique("Long work");
  await retitle(page, title);
  await saveWithoutSession(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await signInHere(page, me);
  await expect(page).toHaveURL(new RegExp(`/dashboards/${id}`));
  await expect(heading(page, title)).toBeVisible();
});

test("SHELL-6 nobody else gets the changes of a session that ended", async ({ page }) => {
  const id = await emptyDashboard();
  const [me, other] = [await person("editor"), await person("editor")];
  await signInByRequest(page, me.email, me.password);
  await page.goto(`/dashboards/${id}`);
  const title = unique("Private work");
  await retitle(page, title);
  await saveWithoutSession(page);
  await signInHere(page, other);
  await expect(page).toHaveURL(new RegExp(`/dashboards/${id}`));
  await expect(page.getByRole("button", { name: t("userMenu.label") })).toBeVisible();
  await expect(page.locator("main h1")).toBeVisible();
  await expect(heading(page, title)).toHaveCount(0);
  const left = await page.evaluate(() =>
    Object.keys(sessionStorage).filter((key) => key.startsWith("kalzit.draft.")),
  );
  expect(left).toEqual([]);
});

const keptKeys = (page: Page) =>
  page.evaluate(() =>
    Object.keys(sessionStorage).filter((key) => key.startsWith("kalzit.draft.")),
  );

/** Two tabs of one browser, signed in as one person; the second has an unsaved change. */
async function editingInSecondTab(page: Page) {
  const id = await emptyDashboard();
  const me = await person("editor");
  await signInByRequest(page, me.email, me.password);
  await page.goto("/dashboards");
  await expect(heading(page, "Dashboards")).toBeVisible();
  const second = await page.context().newPage();
  await second.goto(`/dashboards/${id}`);
  const title = unique("Second tab");
  await retitle(second, title);
  await expect.poll(() => keptKeys(second)).toHaveLength(1);
  return { second, title };
}

async function signOutHere(page: Page): Promise<void> {
  await page.getByRole("button", { name: t("userMenu.label") }).click();
  await page.getByRole("menuitem", { name: t("userMenu.signOut"), exact: true }).click();
  await expect(page.getByText(t("access.login.signedOut"))).toBeVisible();
}

test("signing out in one tab ends the work in the others", async ({ page }) => {
  const { second, title } = await editingInSecondTab(page);
  await signOutHere(page);
  await expect(second.getByText(t("access.login.signedOut"))).toBeVisible();
  await expect(second.getByRole("dialog")).toHaveCount(0);
  await expect(second.getByText(title)).toHaveCount(0);
  expect(await keptKeys(second)).toEqual([]);
});

test("a tab loads anew when another account has signed in", async ({ page }) => {
  const { second, title } = await editingInSecondTab(page);
  const other = await person("editor");
  // The other tab's session is another person's from now on; this tab has not heard of it.
  await signInByRequest(page, other.email, other.password);
  await second.evaluate(() => {
    (window as unknown as { before?: boolean }).before = true;
  });
  await second.locator('nav a[href$="/data-sources"]:visible').first().click();
  const leave = second.getByRole("dialog", { name: t("dashboards.leave.title") });
  await leave.getByRole("button", { name: t("dashboards.leave.confirm"), exact: true }).click();
  await expect(heading(second, t("datasources.title"))).toBeVisible();
  expect(await second.evaluate(() => "before" in window)).toBe(false);
  await expect(second.getByText(title)).toHaveCount(0);
  expect(await keptKeys(second)).toEqual([]);
});

async function twoOrgs(): Promise<{ me: Member; first: string; second: string }> {
  const me = await person("editor");
  const owner = await Api.owner();
  const second = unique("Second");
  const made = await owner.context.post("/api/admin/orgs", {
    data: { name: second, ownerUserId: me.id },
  });
  expect(made.ok(), await made.text()).toBe(true);
  await owner.dispose();
  const own = await Api.signIn(me.email, me.password);
  const orgs = ((await (await own.context.get("/api/me")).json()) as { orgs: { name: string }[] })
    .orgs;
  await own.dispose();
  return { me, first: orgs.find((org) => org.name !== second)?.name ?? "", second };
}

const card = (page: Page) => page.locator("button.org-switcher");

/** Works in `name`, by the organization menu when the tab is in another one. */
async function workIn(page: Page, name: string): Promise<void> {
  await expect(card(page)).toBeVisible();
  if ((await card(page).textContent())?.includes(name)) return;
  await card(page).click();
  await page.getByRole("menuitemradio", { name }).click();
  await expect(card(page)).toContainText(name);
}

test("SHELL-24 another tab that switches the organization leaves this one where it is", async ({
  page,
  context,
}) => {
  const { me, first, second } = await twoOrgs();
  await signInByRequest(page, me.email, me.password);
  await page.goto("/");
  await workIn(page, first);
  await page.goto("/dashboards");
  const other = await context.newPage();
  await other.goto("/");
  await workIn(other, second);
  await page.bringToFront();
  await page.locator('nav a[href$="/data-sources"]:visible').first().click();
  await expect(heading(page, t("datasources.title"))).toBeVisible();
  await expect(card(page)).toContainText(first);
  await page.reload();
  await expect(card(page)).toContainText(first);
  // A tab opened from the one in use starts where that one is.
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const third = await context.newPage();
  await third.goto("/");
  await expect(card(third)).toContainText(first);
});

test("SHELL-10 a browser that stores nothing says why the organization stays", async ({ page }) => {
  const { me, first, second } = await twoOrgs();
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
  });
  await signInByRequest(page, me.email, me.password);
  await page.goto("/");
  await expect(card(page)).toBeVisible();
  const target = (await card(page).textContent())?.includes(first) ? second : first;
  await card(page).click();
  await page.getByRole("menuitemradio", { name: target }).click();
  await expect(page.getByText(t("shell.org.switchNotStored"))).toBeVisible();
});
