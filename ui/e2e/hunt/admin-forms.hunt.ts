import type { Page } from "@playwright/test";
import { Api } from "../support/api";
import { t } from "../support/i18n";
import { expect, signInOwner, test } from "../support/test";

test.beforeEach(({ consoleGuard }) => consoleGuard.allow(/Failed to load resource/));

const MAIL = {
  host: "smtp.example.com",
  port: 587,
  security: "starttls",
  username: "",
  fromName: "Kalzit",
  fromAddress: "kalzit@example.com",
  replyTo: "",
};

interface State {
  settings: Record<string, unknown>;
  version: number;
  tested: Record<string, unknown>[];
  saved: Record<string, unknown>[];
  testDelay: number;
}

/** The mail server's addresses, answered as the server does: the run has no mail server. */
async function mail(page: Page): Promise<State> {
  const state: State = { settings: { ...MAIL }, version: 1, tested: [], saved: [], testDelay: 0 };
  const view = () => ({
    settings: state.settings,
    hasPassword: false,
    source: "database",
    editable: true,
    version: state.version,
    publicUrl: "https://kalzit.example.com",
  });
  await page.route(/\/api\/admin\/mail$/, async (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({ json: view() });
    }
    const body = route.request().postDataJSON() as {
      settings: Record<string, unknown>;
      version: number;
    };
    if (body.version !== state.version) {
      return route.fulfill({
        status: 409,
        json: { error: { code: "version_conflict", message: "changed" }, current: view() },
      });
    }
    state.saved.push(body.settings);
    state.settings = body.settings;
    state.version += 1;
    return route.fulfill({ json: view() });
  });
  await page.route(/\/api\/admin\/mail\/test$/, async (route) => {
    const body = route.request().postDataJSON() as { settings: Record<string, unknown> };
    state.tested.push(body.settings);
    await new Promise((resolve) => setTimeout(resolve, state.testDelay));
    return route.fulfill({
      json: { reply: "250 OK", elapsedMs: 12, tls: "TLS 1.3", certificateNotAfter: null },
    });
  });
  return state;
}

const button = (page: Page, key: string) =>
  page.getByRole("main").getByRole("button", { name: t(key as never), exact: true });

test("ADMIN-8 the mail form says why it shows other values after a conflict", async ({ page }) => {
  const state = await mail(page);
  await signInOwner(page);
  await page.goto("/admin/server/email");
  const host = page.getByLabel(t("settings.mail.host"), { exact: true });
  await expect(host).toHaveValue("smtp.example.com");
  await host.fill("mine.example.com");
  await button(page, "settings.mail.test").click();
  await expect(page.getByText(t("settings.mail.testPassed"))).toBeVisible();
  state.settings = { ...MAIL, host: "theirs.example.com" };
  state.version = 7;
  await button(page, "settings.mail.save").click();
  await expect(host, "the form shows the other person's version").toHaveValue("theirs.example.com");
  await page.waitForTimeout(1000);
  await expect(
    page.getByText(t("settings.mail.conflict")),
    "the message about the replaced form stays",
  ).toBeVisible({ timeout: 2000 });
});

test("ADMIN-8b the certificate form says why it shows other values after a conflict", async ({
  page,
}) => {
  const api = await Api.owner();
  const read = async () =>
    (await (await api.context.get("/api/admin/acme")).json()) as {
      settings: Record<string, unknown>;
      version: number;
    };
  await signInOwner(page);
  await page.goto("/admin/server/network");
  const email = page.getByLabel(t("settings.acme.email.label"), { exact: true });
  await expect(email).toBeVisible();
  await email.fill("mine@example.com");
  const theirs = `theirs${Date.now()}@example.com`;
  const now = await read();
  const put = await api.context.put("/api/admin/acme", {
    data: { settings: { ...now.settings, email: theirs }, version: now.version },
  });
  expect(put.status(), await put.text()).toBe(200);
  await button(page, "settings.acme.save").last().click();
  await expect(email, "the form shows the other person's version").toHaveValue(/theirs/);
  await page.waitForTimeout(1000);
  await expect(
    page.getByText(t("settings.acme.conflict")),
    "the message about the replaced form stays",
  ).toBeVisible({ timeout: 2000 });
  await api.dispose();
});

for (const typed of ["99999", "smtp"]) {
  test(`ADMIN-9 the mail port "${typed}" is refused, not replaced`, async ({ page }) => {
    const state = await mail(page);
    await signInOwner(page);
    await page.goto("/admin/server/email");
    const port = page.getByLabel(t("settings.mail.port"), { exact: true });
    await expect(port).toHaveValue("587");
    await port.fill(typed);
    await button(page, "settings.mail.test").click();
    await page.waitForTimeout(1500);
    const refused = (await port.getAttribute("aria-invalid")) === "true";
    expect(
      { refused, sent: state.tested.map((values) => values.port) },
      "the form says the port is wrong instead of testing another one",
    ).toEqual({ refused: true, sent: [] });
  });
}

test("ADMIN-10 values typed while the test mail runs are not taken as tested", async ({ page }) => {
  const state = await mail(page);
  state.testDelay = 1500;
  await signInOwner(page);
  await page.goto("/admin/server/email");
  const host = page.getByLabel(t("settings.mail.host"), { exact: true });
  await host.fill("tested.example.com");
  await button(page, "settings.mail.test").click();
  await expect.poll(() => state.tested.length).toBe(1);
  await host.fill("never-tested.example.com");
  await expect(page.getByText(t("settings.mail.testPassed"))).toBeVisible();
  await button(page, "settings.mail.save").click({ force: true });
  await page.waitForTimeout(1500);
  expect(state.tested.map((values) => values.host)).toEqual(["tested.example.com"]);
  expect(
    state.saved.map((values) => values.host),
    "a host no test went to is not saved as tested",
  ).toEqual([]);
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
    await page
      .getByRole("textbox", { name: t("dashboards.column.folder"), exact: true })
      .fill("/srv/backups");
    await page.getByRole("button", { name: t("datasources.drawer.test"), exact: true }).click();
    await page.getByRole("button", { name: t("admin.common.save"), exact: true }).click();
    await page.waitForTimeout(1200);
  };
  version = 9;
  await attempt();
  expect(versions, "control: the first save met the conflict").toEqual([3]);
  await attempt();
  await page.getByRole("button", { name: t("admin.common.cancel"), exact: true }).click();
  const leave = page
    .getByRole("dialog")
    .or(page.getByRole("alertdialog"))
    .getByRole("button", { name: /leave|discard/i });
  if (await leave.first().isVisible()) await leave.first().click();
  await page.getByRole("button", { name: t("serverAdmin.backup.setUp") }).click();
  await attempt();
  expect(versions, "a later try goes out with the version the server has now").toContain(9);
});
