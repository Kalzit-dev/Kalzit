import type { Page } from "@playwright/test";
import { Api, unique } from "./support/api";
import { t } from "./support/i18n";
import { expect, signInOwner, test } from "./support/test";

/** What Tab can reach outside the dashboard: the app's own bars, by their markup. */
function appStops(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(
      document.querySelectorAll<HTMLElement>(
        ".shell a[href], .shell button:not(:disabled), .shell input:not(:disabled), .shell [tabindex='0']",
      ),
    )
      .filter(
        (element) =>
          element.closest(".dashboard, .toolbar-menu__list, [inert]") === null &&
          element.checkVisibility({ visibilityProperty: true }),
      )
      .map((element) => `${element.localName}.${element.className} ${element.textContent}`),
  );
}

/** Where the focus is after one Tab. */
async function tab(page: Page): Promise<"page" | "dashboard" | "app"> {
  await page.keyboard.press("Tab");
  return page.evaluate(() => {
    const active = document.activeElement;
    if (active === null || active === document.body) return "page";
    return active.closest(".dashboard") === null ? "app" : "dashboard";
  });
}

/**
 * Kiosk and TV mode cover the app: Tab stays in the dashboard, never on what lies under it, and
 * everything is back in reach once the mode is left.
 */
for (const mode of ["kiosk", "tv"] as const) {
  test(`${mode} mode: Tab stays in the dashboard, and the whole app is back after it`, async ({
    page,
    world,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInOwner(page);
    await page.goto(`/dashboards/${world.dashboardId}`);
    await expect(page.getByRole("group", { name: "Sales" })).toBeVisible();
    const before = await appStops(page);
    expect(before.length).toBeGreaterThan(5);

    await page.getByRole("button", { name: t("toolbar.view"), exact: true }).click();
    await page
      .getByRole("menu", { name: t("toolbar.view") })
      .getByRole("menuitem", { name: t(`dashboardTools.view.${mode}`), exact: true })
      .click();
    const covering = page.locator(".dashboard--kiosk");
    await expect(covering).toBeVisible();
    await expect(page.locator("[data-panel-id]").first()).toBeVisible();
    expect(await appStops(page)).toEqual([]);
    let reached = 0;
    for (let stop = 0; stop < 30; stop += 1) {
      const at = await tab(page);
      expect(at).not.toBe("app");
      if (at === "dashboard") reached += 1;
    }
    expect(reached).toBeGreaterThan(0);

    if (mode === "tv") {
      // The time picker of the bar TV mode keeps opens over the dashboard, in reach.
      await covering.locator(".time-picker__button").click();
      const picker = page.getByRole("dialog", { name: t("dashboards.time.title") });
      await expect(picker.getByRole("searchbox")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(picker).toHaveCount(0);
    } else {
      // Its way out has the focus when it goes.
      await covering.getByRole("button", { name: t("dashboardTools.view.exit") }).focus();
    }
    await page.keyboard.press("Escape");
    await expect(covering).toHaveCount(0);
    if (mode === "kiosk") {
      await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    }
    await expect.poll(() => appStops(page)).toEqual(before);
    let app = 0;
    for (let stop = 0; stop < 80 && app === 0; stop += 1) {
      if ((await tab(page)) === "app") app += 1;
    }
    expect(app, "Tab reaches the app's bars again").toBe(1);
  });
}

test("kiosk mode in a narrow window: F6 and Ctrl+B leave the hidden navigation shut", async ({
  page,
  world,
}) => {
  await page.setViewportSize({ width: 700, height: 900 });
  await signInOwner(page);
  await page.goto(`/dashboards/${world.dashboardId}?kiosk=kiosk`);
  await expect(page.locator(".dashboard--kiosk")).toBeVisible();
  await expect(page.locator("[data-panel-id]").first()).toBeVisible();
  const main = page.getByRole("main");
  for (const key of ["F6", "Control+b"]) {
    await page.keyboard.press(key);
    await expect(main, key).not.toHaveAttribute("inert");
    await expect(page.locator(".shell__sidebar"), key).toHaveAttribute("inert");
    await expect(page.locator(".shell__scrim"), key).toBeHidden();
    expect(await tab(page), key).not.toBe("app");
  }
});

test("kiosk mode in a narrow window: F6 reaches the Undo of a notification", async ({
  pageAs,
  world,
}) => {
  const owner = await Api.owner();
  const member = await owner.createMember(unique("Kira Kiosk"), "viewer");
  await owner.dispose();
  const page = await pageAs(member.email, member.password);
  await page.setViewportSize({ width: 700, height: 900 });
  await page.goto("/account/profile");
  const name = page.getByRole("textbox", { name: t("admin.account.name"), exact: true });
  await name.fill(`${member.name} B.`);
  await name.press("Enter");
  const undo = page
    .getByRole("status", { name: t("shell.toast.region") })
    .getByRole("button", { name: t("common.undo") });
  await expect(undo).toBeVisible();
  // Into the mode inside the app, so the notification stays.
  await page.evaluate(
    (path) => history.pushState({}, "", path),
    `/dashboards/${world.dashboardId}?kiosk=kiosk`,
  );
  await expect(page.locator(".dashboard--kiosk")).toBeVisible();
  const main = page.getByRole("main");
  await main.focus();
  await page.keyboard.press("F6");
  await expect(undo).toBeFocused();
  await expect(main).not.toHaveAttribute("inert");
  await page.keyboard.press("F6");
  await expect(main).toBeFocused();
  await expect(main).not.toHaveAttribute("inert");
  await expect(page.locator(".shell__sidebar")).toHaveAttribute("inert");
});
