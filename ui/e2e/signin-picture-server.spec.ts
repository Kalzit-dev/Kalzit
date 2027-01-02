import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createWriteStream, mkdirSync } from "node:fs";
import { join } from "node:path";
import { type APIRequestContext, type Page, request, type TestInfo } from "@playwright/test";
import { OUTPUT_DIR, serverEnv, stop, waitForAddress } from "./global-setup";
import { t } from "./support/i18n";
import { png } from "./support/png";
import { expect, test } from "./support/test";

/**
 * What an admin does to the sign-in page, seen by a visitor: an own picture with an own text page
 * (docs/api/sign-in-page.md) and the switch of the crystal's picture (`signin.backdrop`). Every
 * sign-in page reads these settings, and a picture that is taken away answers 404 at once, also to
 * a page opened a moment before (which then shows its plain surface). So these run on a server of
 * their own: on the run's server every other spec signs in meanwhile.
 */

const OWNER = { email: "signin@example.com", password: "signin-page-owner-password-e2e" };

let child: ChildProcess | undefined;
let origin = "";
let api: APIRequestContext;

// Both change the one server's settings: one after the other.
test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1440, height: 900 } });

test.beforeAll(async () => {
  const exe = process.env.KALZIT_E2E_EXE;
  const run = process.env.KALZIT_E2E_RUN;
  if (exe === undefined || run === undefined) {
    throw new Error("global setup did not name the binary and run folder");
  }
  // A folder per start: after a failed test the next one runs in a new worker, which starts anew.
  const name = `signin-picture-${randomBytes(4).toString("hex")}`;
  const dir = join(run, name);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const token = randomBytes(12).toString("hex");
  const log = createWriteStream(join(OUTPUT_DIR, `server-${name}.log`));
  child = spawn(exe, ["serve"], {
    cwd: dir,
    env: serverEnv({
      KALZIT_SERVER_HTTP_ADDR: "127.0.0.1:0",
      KALZIT_PATHS_DATA_DIR: join(dir, "data"),
      KALZIT_SETUP_TOKEN: token,
      KALZIT_SECRETS_KEY: randomBytes(32).toString("base64"),
      KALZIT_SETTING_APPEARANCE_DEFAULT_LANGUAGE: "en",
      KALZIT_LOG_LEVEL: "info",
    }),
    stdio: ["ignore", "pipe", "pipe"],
  });
  origin = await waitForAddress(child, (text) => log.write(text));
  api = await request.newContext({ baseURL: origin });
  const setup = await api.post("/api/setup", {
    data: { token, orgName: "Basalt Works", name: "Owner", ...OWNER },
  });
  expect(setup.ok(), await setup.text()).toBe(true);
  const signedIn = await api.post("/api/auth/login", { data: OWNER });
  expect(signedIn.ok(), await signedIn.text()).toBe(true);
});

test.afterAll(async () => {
  await api?.dispose();
  if (child !== undefined) await stop(child);
});

async function attach(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await testInfo.attach(name, {
    body: await page.screenshot({ caret: "hide" }),
    contentType: "image/png",
  });
}

async function openSignIn(page: Page): Promise<void> {
  await page.goto(`${origin}/login`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // The server's answer about the picture is in.
  await page.waitForLoadState("networkidle");
}

async function set(changes: Record<string, unknown>): Promise<void> {
  const list = (await (await api.get("/api/admin/settings")).json()) as {
    items: { key: string; version: number }[];
  };
  const answer = await api.post("/api/admin/settings/batch", {
    data: {
      changes: Object.entries(changes).map(([key, value]) => ({
        key,
        value,
        version: list.items.find((item) => item.key === key)?.version ?? 0,
      })),
    },
  });
  expect(answer.ok(), await answer.text()).toBe(true);
}

test("an own picture, footer and text page reach visitors, and going back leaves none", async ({
  page,
  consoleGuard,
}, testInfo) => {
  // The page asks who is signed in, and at the end the text page and the picture are gone.
  consoleGuard.allow(/status of 40[14]/);
  const slug = "imprint";
  try {
    const uploaded = await api.put("/api/admin/branding/sign-in-picture", {
      data: {
        data: png(640, 360, (x) => [x % 256, 90, 140, 255]).toString("base64"),
        fileName: "harbor.png",
      },
    });
    expect(uploaded.ok(), await uploaded.text()).toBe(true);
    const drawing = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString("base64");
    const refused = await api.put("/api/admin/branding/sign-in-picture", {
      data: { data: drawing, fileName: "harbor.png" },
    });
    expect(refused.status()).toBe(422);
    const written = await api.put(`/api/admin/pages/${slug}`, {
      data: {
        title: { de: "Impressum", en: "Imprint" },
        text: { de: "Basalt GmbH", en: "Basalt Works\n\n<b>as typed</b>" },
        version: 0,
      },
    });
    expect(written.ok(), await written.text()).toBe(true);
    await set({
      "signin.layout": "full",
      "signin.form_side": "center",
      "signin.links": { imprint: { target: `/seite/${slug}`, shown: true } },
    });

    await openSignIn(page);
    await expect(page.locator(".access--full .access-photo__img")).toBeVisible();
    expect(
      await page
        .locator(".access-photo__img")
        .evaluate((img) => (img as HTMLImageElement).naturalWidth),
    ).toBe(640);
    await attach(page, testInfo, "sign-in with an own picture from the server");
    await page.getByRole("link", { name: t("access.legal.imprint") }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Imprint" })).toBeVisible();
    // Never HTML: what looks like a tag is text.
    await expect(page.getByText("<b>as typed</b>")).toBeVisible();
    await attach(page, testInfo, "own text page");
  } finally {
    await set({ "signin.layout": "split", "signin.form_side": "left", "signin.links": {} });
    await api.delete(`/api/admin/pages/${slug}`);
    await api.delete("/api/admin/branding/sign-in-picture");
  }
  await openSignIn(page);
  await expect(page.locator(".access-photo")).toHaveCount(0);
  await expect(page.locator(".access-art")).toBeVisible();
});

test("Settings > Sign-in page turns it off at once, and Undo brings it back", async ({
  page,
  browser,
  consoleGuard,
}, testInfo) => {
  consoleGuard.allow(/status of 401/);
  const label = t("admin.settings.signin.backdrop.label");
  const context = await browser.newContext({
    locale: "en-US",
    viewport: { width: 1440, height: 900 },
  });
  await consoleGuard.watch(context);
  try {
    const admin = await context.newPage();
    await openSignIn(admin);
    await admin.getByLabel(t("access.login.email")).fill(OWNER.email);
    await admin.getByLabel(t("access.login.password"), { exact: true }).fill(OWNER.password);
    await admin.getByRole("button", { name: t("access.login.submit"), exact: true }).click();
    await expect(admin.getByRole("navigation", { name: t("nav.label") })).toBeVisible();

    await admin.goto(`${origin}/admin/server/signin-page`);
    const picture = admin.getByRole("switch", { name: label });
    await expect(picture).toBeChecked();
    await picture.click();
    await expect(admin.getByText(t("admin.settings.saved", { name: label }))).toBeVisible();

    // A visitor sees the plain panel on the next page load, with the line on the product.
    await openSignIn(page);
    await expect(page.locator(".access__panel")).toBeVisible();
    await expect(page.locator(".access-bd")).toHaveCount(0);
    await expect(page.locator(".access__say")).toBeVisible();
    await attach(page, testInfo, "sign-in without the picture");

    await admin.getByRole("button", { name: t("common.undo") }).click();
    await expect(picture).toBeChecked();
    await page.reload();
    await expect(page.locator(".access-art")).toBeVisible();
  } finally {
    await context.close();
  }
});
