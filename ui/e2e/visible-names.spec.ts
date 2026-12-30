import { seriousViolations } from "./support/axe";
import { t } from "./support/i18n";
import { expect, signInOwner, test } from "./support/test";

/** What a control is called and how a link shows, for people who listen, speak or see no colour. */

test("a hint's link on Start is told apart by its underline, not by its colour alone", async ({
  page,
}) => {
  await page.route(/\/api\/orgs\/[^/]+\/datasources\/status$/, (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: "s1",
            name: "Lager",
            kind: "postgres",
            lastTest: { ok: false, testedAt: Date.now() - 600_000 },
          },
        ],
      },
    }),
  );
  await signInOwner(page);
  await page.goto("/");
  const link = page.getByRole("link", { name: t("shell.start.hints.check"), exact: true });
  await expect(link).toBeVisible();
  await expect(link).toHaveCSS("text-decoration-line", "underline");
  expect(await seriousViolations(page)).toEqual([]);
});

test("the buttons that make a token say for whom", async ({ page }) => {
  await signInOwner(page);
  await page.goto("/admin/org/service-accounts");
  const scim = page.getByRole("region", { name: t("admin.serviceAccounts.scimTitle") });
  await expect(
    scim.getByRole("button", {
      name: t("admin.serviceAccounts.createTokenNamed", {
        name: t("admin.serviceAccounts.scimTitle"),
      }),
      exact: true,
    }),
  ).toBeVisible();
});
