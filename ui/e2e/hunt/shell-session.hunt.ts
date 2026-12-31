import { Api, unique } from "../support/api";
import { t } from "../support/i18n";
import { expect, signInByRequest, test } from "../support/test";
import { emptyDashboard, path, person, retitle, told } from "./shell-kit";

test.use({ sentinels: false });
test.beforeEach(({ consoleGuard }) => consoleGuard.allow(/.*/));

test("SHELL-6 unsaved dashboard work survives an expired session of the same person", async ({
  page,
  context,
}) => {
  const id = await emptyDashboard(unique("Sitzung"));
  const me = await person("editor");
  await signInByRequest(page, me.email, me.password);
  await page.goto(`/dashboards/${id}`);
  const title = unique("Lange Arbeit");
  await retitle(page, title);
  // Control: the draft comes back after a reload.
  page.on("dialog", (dialog) => void dialog.accept());
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();

  await context.clearCookies();
  await page.getByRole("button", { name: t("dashboards.save") }).click();
  const dialog = page.getByRole("dialog", { name: t("dashboards.save.title") });
  await dialog.getByRole("button", { name: t("dashboards.save.submit"), exact: true }).click();
  await page.waitForTimeout(3_000);
  await page.screenshot({ path: test.info().outputPath("expired.png") });
  const ask = page.getByRole("dialog", { name: t("dashboards.leave.title") });
  if (await ask.isVisible()) {
    await ask.getByRole("button", { name: t("dashboards.leave.confirm") }).click();
  }
  await expect(page.getByRole("heading", { name: t("access.login.title") })).toBeVisible();
  await page.getByLabel(t("access.login.email")).fill(me.email);
  await page.getByLabel(t("access.login.password"), { exact: true }).fill(me.password);
  await page.getByRole("button", { name: t("access.login.submit") }).click();
  await expect(page).toHaveURL(new RegExp(`/dashboards/${id}`));
  await page.waitForTimeout(3_000);
  await page.screenshot({ path: test.info().outputPath("back.png") });
  await expect(
    page.getByRole("heading", { level: 1, name: title }),
    "the change made before the session ended is still there after signing in again",
  ).toBeVisible();
});

test("SHELL-7 staying on an edited page after the session ended leaves a usable page", async ({
  page,
  context,
}) => {
  const id = await emptyDashboard(unique("Bleiben"));
  const me = await person("editor");
  await signInByRequest(page, me.email, me.password);
  await page.goto(`/dashboards/${id}`);
  const title = unique("Bleibt");
  await retitle(page, title);
  await context.clearCookies();
  await page.getByRole("button", { name: t("dashboards.save") }).click();
  const dialog = page.getByRole("dialog", { name: t("dashboards.save.title") });
  await dialog.getByRole("button", { name: t("dashboards.save.submit"), exact: true }).click();
  const ask = page.getByRole("dialog", { name: t("dashboards.leave.title") });
  await page.waitForTimeout(3_000);
  const asked = await ask.isVisible();
  if (asked) {
    await ask.getByRole("button", { name: t("dashboards.dialog.cancel") }).click();
    await page.waitForTimeout(3_000);
  }
  await page.screenshot({ path: test.info().outputPath("stayed.png") });
  const text = (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 900);
  expect(
    {
      asked,
      path: path(page),
      heading: await page.getByRole("heading", { level: 1, name: title }).isVisible(),
      says: /session|sign in/i.test(`${text} ${await told(page)}`),
      text,
    },
    "the page keeps the change and says that the session ended",
  ).toMatchObject({ heading: true, says: true });
});

async function twoOrgs() {
  const me = await person("editor");
  const owner = await Api.owner();
  const name = unique("Zweitwerk");
  const made = await owner.context.post("/api/admin/orgs", { data: { name, ownerUserId: me.id } });
  expect(made.ok(), await made.text()).toBe(true);
  const second = ((await made.json()) as { id: string }).id;
  const first = owner.orgId;
  await owner.dispose();
  return { me, first, second, name };
}

async function switchIn(page: import("@playwright/test").Page, name: string) {
  await page.locator("button.org-switcher").click();
  await page.getByRole("menuitemradio", { name }).click();
  await expect(page.locator("button.org-switcher")).toContainText(name, { timeout: 15_000 });
}

test("SHELL-8 a switch of the organization in another tab leaves this tab's work savable", async ({
  page,
  context,
}) => {
  const { me, first, second, name } = await twoOrgs();
  const id = await emptyDashboard(unique("Erster Tab"));
  await signInByRequest(page, me.email, me.password);
  await page.goto("/");
  if (!(await page.locator("button.org-switcher").innerText()).includes("Sunstone")) {
    await switchIn(page, "Sunstone Analytics");
  }
  await page.goto(`/dashboards/${id}`);
  const title = unique("Geaendert");
  await retitle(page, title);

  const other = await context.newPage();
  await other.goto("/");
  await switchIn(other, name);

  const puts: string[] = [];
  page.on("response", (r) => {
    if (r.request().method() !== "GET" && r.url().includes("/dashboards")) {
      puts.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`);
    }
  });
  await page.bringToFront();
  await page.getByRole("button", { name: t("dashboards.save") }).click();
  const dialog = page.getByRole("dialog", { name: t("dashboards.save.title") });
  await dialog.getByRole("button", { name: t("dashboards.save.submit"), exact: true }).click();
  await page.waitForTimeout(4_000);
  await page.screenshot({ path: test.info().outputPath("tab-one.png") });
  const where = puts.map((p) => p.replace(first, "FIRST").replace(second, "SECOND"));
  expect(
    where.join(", "),
    `the save goes to the organization the dashboard belongs to (alerts: ${await told(page)})`,
  ).toMatch(/orgs\/FIRST\/dashboards\/\S+ 200/);
});

test("SHELL-9 what is made in a tab lands in the organization that tab shows", async ({
  page,
  context,
}) => {
  const { me, first, second, name } = await twoOrgs();
  await signInByRequest(page, me.email, me.password);
  await page.goto("/");
  if (!(await page.locator("button.org-switcher").innerText()).includes("Sunstone")) {
    await switchIn(page, "Sunstone Analytics");
  }
  await page.goto("/dashboards");
  await expect(page.getByRole("heading", { level: 1, name: "Dashboards" })).toBeVisible();
  const other = await context.newPage();
  await other.goto("/");
  await switchIn(other, name);
  await page.bringToFront();
  const shown = (await page.locator("button.org-switcher").innerText()).replace(/\s+/g, " ");
  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/api/orgs/")) posts.push(r.url());
  });
  await page
    .getByRole("button", { name: t("dashboards.new"), exact: true })
    .or(page.getByRole("link", { name: t("dashboards.new"), exact: true }))
    .first()
    .click();
  await page.waitForTimeout(1_000);
  const field = page.getByLabel(t("dashboards.new.titleLabel"));
  if (await field.isVisible()) {
    await field.fill(unique("Wohin"));
    await page.getByRole("button", { name: t("dashboards.new.create"), exact: true }).click();
  }
  await page.waitForTimeout(3_000);
  await page.screenshot({ path: test.info().outputPath("made.png") });
  const where = posts.map((u) => u.replace(first, "FIRST").replace(second, "SECOND"));
  expect(
    `shown before: ${shown}; sent: ${where.join(", ")}`,
    "the tab showed the first organization, so the dashboard is made there",
  ).toMatch(/sent: .*orgs\/FIRST\/dashboards/);
});

test("SHELL-10 switching the organization works, or says why not, when storage is refused", async ({
  page,
}) => {
  const { me, name } = await twoOrgs();
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
  });
  await signInByRequest(page, me.email, me.password);
  await page.goto("/");
  const card = page.locator("button.org-switcher");
  const start = await card.innerText();
  const target = start.includes(name) ? "Sunstone Analytics" : name;
  await card.click();
  await page.getByRole("menuitemradio", { name: target }).click();
  await page.waitForTimeout(6_000);
  await page.screenshot({ path: test.info().outputPath("switched.png") });
  const now = (await page.locator("button.org-switcher").innerText()).replace(/\s+/g, " ");
  expect(
    `${now} | ${await told(page)}`,
    "the chosen organization is open, or a message says why it is not",
  ).toMatch(new RegExp(`${target}|storage|browser`, "i"));
});
