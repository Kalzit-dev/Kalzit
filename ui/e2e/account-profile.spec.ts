import { Api, unique } from "./support/api";
import { t } from "./support/i18n";
import { selectOption } from "./support/select";
import { expect, signIn, test } from "./support/test";

/**
 * Konto > Profil und Sprache (board SettingsRedesign2, frame 12): the cards Profil and Sprache
 * und Region as rows of the settings pages. Changes apply at once and offer to undo them; an own
 * regional format is marked as changed and goes back to the default with Reset. A member of its
 * own, so the owner's settings stay as the other specs expect them.
 */
test("Profil und Sprache: name and regional format as setting rows, with undo and reset", {
  tag: "@smoke",
}, async ({ page }) => {
  const owner = await Api.owner();
  const member = await owner.createMember(unique("Paula Profil"), "viewer");
  await owner.dispose();
  await signIn(page, member.email, member.password);
  await page.goto("/account/profile");

  const profile = page.getByRole("region", { name: t("admin.account.profile"), exact: true });
  const region = page.getByRole("region", {
    name: t("shell.preferences.languageRegion"),
    exact: true,
  });
  await expect(profile).toBeVisible();
  await expect(profile.getByLabel(t("admin.account.email"))).toHaveText(member.email);
  for (const row of [
    "shell.preferences.language",
    "shell.preferences.regionalFormat",
    "shell.preferences.timeZone",
    "shell.preferences.weekStartsOn",
  ]) {
    await expect(region.getByLabel(t(row))).toBeVisible();
  }

  // The name applies on Enter; its toast takes it back.
  const name = profile.getByLabel(t("admin.account.name"));
  await name.fill(`${member.name} B.`);
  await name.press("Enter");
  const toast = page.getByRole("status", { name: t("shell.toast.region") });
  await expect(toast.getByText(t("admin.account.nameSaved"))).toBeVisible();
  await toast.getByRole("button", { name: t("common.undo") }).click();
  await expect(name).toHaveValue(member.name);

  // An own regional format is marked as changed; Reset goes back to the default.
  const reset = region.getByRole("button", { name: t("shell.preferences.reset") });
  await expect(reset).toHaveCount(0);
  await selectOption(region.getByLabel(t("shell.preferences.regionalFormat")), {
    label: t("settings.regionalFormat.iso", { example: "2026-12-05 14:30" }),
  });
  await expect(reset).toBeVisible();
  await reset.click();
  await expect(reset).toHaveCount(0);
  // The select shows the default again ("Default (…)"), whichever the organization's is.
  const defaultPrefix = t("shell.preferences.default", { value: "" }).replace("()", "").trim();
  await expect(region.getByLabel(t("shell.preferences.regionalFormat"))).toContainText(
    defaultPrefix,
  );
});
