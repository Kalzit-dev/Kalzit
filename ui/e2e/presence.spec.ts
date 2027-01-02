import { Api, type Member, unique } from "./support/api";
import { t } from "./support/i18n";
import { onOwnServer } from "./support/ownServer";
import { expect, signIn, test } from "./support/test";

/**
 * Presence (board Together092, frames 1 and 5 to 7): two people on one dashboard see each other in
 * its head, with what each does; who does not want to be shown is not.
 */

const PRESENCE = "collaboration.presence_enabled";

// The switch is the whole server's: these run on one of their own, one after the other.
onOwnServer("presence");
test.describe.configure({ mode: "default" });

let anna: Member;
let ben: Member;
let dashboardId = "";
let title = "";

test.beforeEach(async () => {
  const owner = await Api.owner();
  await owner.setServerSetting(PRESENCE, true);
  anna = await owner.createMember(unique("Anna Anders"), "editor");
  ben = await owner.createMember(unique("Ben Berger"), "editor");
  title = unique("Presence");
  dashboardId = await owner.createDashboard({
    schemaVersion: 1,
    title,
    panels: [
      {
        id: "p1",
        type: "text",
        title: "Output",
        grid: { x: 0, y: 0, w: 12, h: 6 },
        targets: [],
        options: { content: "Hello" },
      },
    ],
  });
  await owner.dispose();
});

test.afterEach(async () => {
  const owner = await Api.owner();
  await owner.setServerSetting(PRESENCE, false);
  await owner.dispose();
});

test("two people on a dashboard see each other and who edits", async ({ page, pageAs }) => {
  await signIn(page, anna.email, anna.password);
  await page.goto(`/dashboards/${dashboardId}`);
  const row = page.getByRole("group", { name: t("presence.oneHere") });
  await expect(page.getByRole("button", { name: t("dashboards.edit"), exact: true })).toBeVisible();
  await expect(row).toHaveCount(0);

  const other = await pageAs(ben.email, ben.password);
  await other.goto(`/dashboards/${dashboardId}`);
  const bubble = row.getByRole("button", { name: ben.name });
  await expect(bubble).toBeVisible();
  const annas = other.getByRole("group", { name: t("presence.oneHere") });
  await expect(annas.getByRole("button", { name: anna.name })).toBeVisible();

  // Ben edits: Anna sees the pen, and is told once she edits too.
  await other.getByRole("button", { name: t("dashboards.edit"), exact: true }).click();
  await expect(bubble.locator(".avatar__pen")).toBeVisible();
  await page.getByRole("button", { name: t("dashboards.edit"), exact: true }).click();
  await expect(page.getByText(t("presence.alsoEdits", { name: ben.name }))).toBeVisible();

  // The list, by keyboard, and back to the button it was opened from.
  await bubble.focus();
  await page.keyboard.press("Enter");
  const list = page.getByRole("dialog", { name: t("presence.oneHere") });
  await expect(list.getByText(ben.name)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(bubble).toBeFocused();

  // A wall display is no person: Ben is gone in kiosk mode, and back after it.
  await other.goto(`/dashboards/${dashboardId}?kiosk=kiosk`);
  await expect(other.getByText("Hello")).toBeVisible();
  await expect(row).toHaveCount(0);
  await other.goto(`/dashboards/${dashboardId}`);
  await expect(bubble).toBeVisible();

  // Ben leaves, and the row goes with him.
  await other.goto("/dashboards");
  await expect(row).toHaveCount(0);
});

test("who does not want to be shown is not, and presence goes when it is switched off", async ({
  page,
  pageAs,
}) => {
  await signIn(page, anna.email, anna.password);
  await page.goto(`/dashboards/${dashboardId}`);
  const other = await pageAs(ben.email, ben.password);
  await other.goto(`/dashboards/${dashboardId}`);
  const row = page.getByRole("group", { name: t("presence.oneHere") });
  await expect(row).toBeVisible();

  await other.getByRole("button", { name: anna.name }).click();
  const show = other.getByRole("switch", { name: t("presence.showMe") });
  await expect(show).toBeChecked();
  await show.click();
  await expect(row).toHaveCount(0);
  // The account holds the same choice.
  await other.goto("/account/profile");
  const own = other.getByRole("switch", { name: t("presence.account.show") });
  await expect(own).not.toBeChecked();
  await own.click();
  await expect(own).toBeChecked();
  await other.goto(`/dashboards/${dashboardId}`);
  await expect(row).toBeVisible();

  const owner = await Api.owner();
  await owner.setServerSetting(PRESENCE, false);
  await owner.dispose();
  await expect(row).toHaveCount(0);
  await expect(page.getByText("Hello")).toBeVisible();
});

test("a phone shows them beside the title and the list as a sheet", async ({ page, pageAs }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await signIn(page, anna.email, anna.password);
  await page.goto(`/dashboards/${dashboardId}`);
  const other = await pageAs(ben.email, ben.password);
  await other.goto(`/dashboards/${dashboardId}`);
  const row = page.getByRole("group", { name: t("presence.oneHere") });
  await row.getByRole("button", { name: ben.name }).click();
  const sheet = page.getByRole("dialog", { name: t("presence.oneHere") });
  await expect(sheet.getByText(ben.name)).toBeVisible();
  const box = await sheet.boundingBox();
  expect(box?.x).toBe(0);
  expect(box?.width).toBe(390);
  expect(Math.round((box?.y ?? 0) + (box?.height ?? 0))).toBe(800);
});
