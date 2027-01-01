import { Api, unique } from "./support/api";
import { t } from "./support/i18n";
import { onOwnServer } from "./support/ownServer";
import { expect, signIn, test } from "./support/test";

/**
 * Profile pictures (board Together092, frames 1 to 4): a person uploads one and chooses its part,
 * another one sees it in the list of members, and an administrator takes it away again.
 */
// They switch pictures on for the whole server: they run on one of their own.
onOwnServer("pictures");
test.describe.configure({ mode: "default" });

test("a picture is uploaded, seen by someone else and removed by an administrator", async ({
  page,
  pageAs,
}) => {
  const owner = await Api.owner();
  await owner.setServerSetting("collaboration.pictures_enabled", true);
  const member = await owner.createMember(unique("Paula Picture"), "viewer");
  const admin = await owner.createMember(unique("Anton Admin"), "admin");
  await owner.dispose();

  await signIn(page, member.email, member.password);
  await page.goto("/account/profile");
  const card = page.getByRole("region", { name: t("people.picture.title"), exact: true });
  const upload = card.getByRole("button", { name: t("people.picture.upload") });
  await expect(upload).toBeVisible();
  // A picture wider than high, drawn by the browser itself.
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 200;
    const context = canvas.getContext("2d");
    if (context !== null) {
      context.fillStyle = "#4c5f70";
      context.fillRect(0, 0, 320, 200);
      context.fillStyle = "#f0e4d6";
      context.fillRect(200, 40, 80, 80);
    }
    return canvas.toDataURL("image/png").split(",")[1] ?? "";
  });
  const chosen = page.waitForEvent("filechooser");
  await upload.click();
  await (await chosen).setFiles({
    name: "paula.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });

  const dialog = page.getByRole("dialog", { name: t("people.picture.cropTitle") });
  const part = dialog.getByRole("application", { name: t("people.picture.part") });
  await part.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("PageUp");
  await dialog.getByRole("button", { name: t("people.picture.save") }).click();
  await expect(dialog).toBeHidden();
  const shown = card.locator(".own-picture .avatar img");
  await expect(shown).toHaveJSProperty("complete", true);
  await expect(shown).toHaveJSProperty("naturalWidth", 256);
  // The account button of the same page shows it at once.
  await expect(page.locator(".user-button .avatar img")).toHaveCount(1);

  // Someone else sees it in the list of members, and may take it away.
  const other = await pageAs(admin.email, admin.password);
  await other.goto("/admin/org/members");
  const row = other.getByRole("row", { name: member.name });
  await expect(row.locator(".avatar img")).toHaveJSProperty("naturalWidth", 64);
  await row
    .getByRole("button", { name: t("admin.members.moreFor", { name: member.name }) })
    .click();
  await other.getByRole("menuitem", { name: t("people.picture.removeOfAsk") }).click();
  const ask = other.getByRole("dialog", { name: t("people.picture.removeOf") });
  await ask.getByRole("button", { name: t("admin.common.remove") }).click();
  await expect(ask).toBeHidden();
  await expect(row.locator(".avatar img")).toHaveCount(0);

  await page.reload();
  const removed = t("people.picture.removedByAdmin", { date: "|" }).split("|")[0] ?? "";
  await expect(card.getByText(removed)).toBeVisible();
  await expect(card.locator(".own-picture .avatar img")).toHaveCount(0);
});

test("one of Kalzit's own pictures is picked and shows in the sidebar", async ({ page }) => {
  const owner = await Api.owner();
  await owner.setServerSetting("collaboration.pictures_enabled", true);
  const member = await owner.createMember(unique("Fiona Fox"), "viewer");
  await owner.dispose();

  await signIn(page, member.email, member.password);
  await page.goto("/account/profile");
  const card = page.getByRole("region", { name: t("people.picture.title"), exact: true });
  const fox = card.getByRole("radio", { name: t("people.picture.builtIn.fox") });
  await expect(fox).toBeVisible();
  await fox.click();
  await expect(fox).toBeChecked();
  const shown = page.locator(".user-button .avatar img");
  await expect(shown).toHaveJSProperty("complete", true);
  await expect(shown).toHaveJSProperty("naturalWidth", 64);
});
