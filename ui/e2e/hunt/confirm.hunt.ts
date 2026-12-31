import { expect, signInOwner, test } from "../support/test";
import { Api, unique } from "../support/api";
import { shotPath } from "./report";

/** Findings of the crawler that need more than a click: each expects what should happen. */
test.describe("confirm", () => {
  test("the time controls work while a playlist plays", async ({ page, world }) => {
    await signInOwner(page);
    const api = await Api.owner();
    const made = await api.context.post(`/api/orgs/${api.orgId}/playlists`, {
      data: { name: unique("Time"), intervalSeconds: 600, items: [{ type: "dashboard", dashboardId: world.dashboardId }] },
    });
    const { id } = (await made.json()) as { id: string };
    await page.goto(`/dashboards/playlists/${id}/play`);
    const range = page.getByRole("button", { name: /^Time range/ });
    const before = await range.textContent();
    await page.getByRole("button", { name: /^Zoom out/ }).click();
    await expect(range).not.toHaveText(before ?? "", { timeout: 5_000 });
  });

  test("the time range chosen while a playlist plays is used", async ({ page, world }) => {
    await signInOwner(page);
    const api = await Api.owner();
    const made = await api.context.post(`/api/orgs/${api.orgId}/playlists`, {
      data: { name: unique("Range"), intervalSeconds: 600, items: [{ type: "dashboard", dashboardId: world.dashboardId }] },
    });
    const { id } = (await made.json()) as { id: string };
    await page.goto(`/dashboards/playlists/${id}/play`);
    const range = page.getByRole("button", { name: /^Time range/ });
    await range.click();
    await page.getByRole("button", { name: "Last hour" }).or(page.getByRole("option", { name: "Last hour" })).or(page.getByRole("radio", { name: "Last hour" })).first().click();
    await expect(range).toContainText("Last hour", { timeout: 5_000 });
  });

  test("checking a policy's way keeps a phone's page as wide as the window", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signInOwner(page);
    const api = await Api.owner();
    const got = await api.context.get(`/api/orgs/${api.orgId}/alert-rules`);
    console.log("rules", got.status(), (await got.text()).slice(0, 200));
    await page.goto("/alerting/policies");
    await page.getByRole("textbox", { name: "Labels" }).fill("team=lager, severity=critical-and-a-rather-long-value-here");
    await page.waitForTimeout(2_500);
    await page.screenshot({ path: shotPath(`policy way ${Date.now()}`), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
