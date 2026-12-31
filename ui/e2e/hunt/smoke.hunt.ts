import { expect, signInOwner, test } from "../support/test";

test("the hunt's server answers", async ({ page, world }) => {
  await signInOwner(page);
  await page.goto(`/dashboards/${world.dashboardId}`);
  await expect(page.locator("main")).toBeVisible();
});
