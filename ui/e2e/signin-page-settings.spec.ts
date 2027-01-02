import type { Page } from "@playwright/test";
import { OWNER } from "./support/api";
import { seriousViolations } from "./support/axe";
import { t } from "./support/i18n";
import { findOverflow } from "./support/overflow";
import { expect, test } from "./support/test";

/**
 * Administration > Sign-in page (board SignIn09.dc.html, frames 2 to 9): the four groups with the
 * preview beside them, below them on a narrow page and in a sheet on a phone. It only looks and
 * changes the preview; what a change does to the public page is in
 * `signin-picture-server.spec.ts`.
 */

const GROUPS = ["picture", "layout", "content", "methods"] as const;
const FIRST_ROW = {
  picture: "signin.picture",
  layout: "signin.form_side",
  content: "signin.links",
  methods: "signin.methods",
};
const REGION = "signInPage.preview.region";

async function fits(page: Page): Promise<void> {
  const overflow = await findOverflow(page);
  expect(overflow.offenders).toEqual([]);
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.width);
}

for (const [width, height] of [
  [360, 740],
  [1024, 768],
  [1440, 900],
  [2560, 1200],
] as const) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`the groups at ${width}, ${colorScheme}`, async ({ pageAs }, testInfo) => {
      const page = await pageAs(OWNER.email, OWNER.password, {
        viewport: { width, height },
        colorScheme,
      });
      for (const group of GROUPS) {
        await page.goto(`/admin/server/signin-page#${group}`);
        // On a phone the row of tabs is one select, so what the group shows says that it is open.
        await expect(page.locator(`[id="${FIRST_ROW[group]}"]`)).toBeVisible();
        if (width >= 768) {
          await expect(page.locator(".signin-preview__stage form").first()).toBeAttached();
        }
        await page.waitForLoadState("networkidle");
        await fits(page);
        expect(await seriousViolations(page)).toEqual([]);
        await testInfo.attach(`${group} ${width} ${colorScheme}`, {
          body: await page.screenshot({ caret: "hide", fullPage: true }),
          contentType: "image/png",
        });
      }
    });
  }
}

test("the preview draws the page small, without focus or requests", async ({
  pageAs,
}, testInfo) => {
  const page = await pageAs(OWNER.email, OWNER.password, {
    viewport: { width: 1440, height: 900 },
  });
  await page.goto("/admin/server/signin-page");
  const region = page.getByRole("region", { name: t(REGION) });
  const stage = region.locator(".signin-preview__stage");
  await expect(stage.locator("form").first()).toBeVisible();
  const box = await stage.boundingBox();
  // A page 1280 pixels wide, in its shape, in the width there is.
  expect((box?.width ?? 0) / (box?.height ?? 1)).toBeCloseTo(1280 / 720, 1);

  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") {
      sent.push(request.url());
    }
  });
  const states = region.getByRole("combobox");
  await expect(states).toBeVisible();
  for (const [device, language] of [
    ["phone", "de"],
    ["desktop", "en"],
  ] as const) {
    await region
      .getByRole("radio", { name: t(`signInPage.preview.${device}`), exact: true })
      .click();
    await region.getByRole("radio", { name: t(`language.${language}`) }).click();
    await expect(
      stage.getByText(t("access.login.title", {}, language), { exact: true }).first(),
    ).toBeVisible();
    await testInfo.attach(`preview ${device} ${language}`, {
      body: await page.screenshot({ caret: "hide" }),
      contentType: "image/png",
    });
  }
  // Nothing in it takes the focus.
  expect(await stage.evaluate((element) => element.closest("[inert]") !== null)).toBe(true);
  expect(sent).toEqual([]);
});

test("a phone opens the preview as a sheet", async ({ pageAs }, testInfo) => {
  const page = await pageAs(OWNER.email, OWNER.password, { viewport: { width: 360, height: 740 } });
  await page.goto("/admin/server/signin-page");
  await page.getByRole("button", { name: t("signInPage.preview.show") }).click();
  const sheet = page.getByRole("dialog", { name: t(REGION) });
  await expect(sheet.locator(".signin-preview__stage form").first()).toBeVisible();
  await fits(page);
  await testInfo.attach("preview on a phone", {
    body: await page.screenshot({ caret: "hide" }),
    contentType: "image/png",
  });
});
