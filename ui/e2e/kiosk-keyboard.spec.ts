import { expect, signInOwner, test } from "./support/test";

/** Kiosk and TV mode cover the app: Tab stays in the dashboard, never on what lies under it. */
for (const mode of ["kiosk", "tv"] as const) {
  test(`${mode} mode: Tab stays in the dashboard, and the app is back after it`, async ({
    page,
    world,
  }) => {
    await signInOwner(page);
    await page.goto(`/dashboards/${world.dashboardId}?kiosk=${mode}`);
    const dashboard = page.locator(".dashboard--kiosk");
    await expect(dashboard).toBeVisible();
    await expect(page.locator("[data-panel-id]").first()).toBeVisible();
    let reached = 0;
    for (let stop = 0; stop < 30; stop += 1) {
      await page.keyboard.press("Tab");
      const at = await page.evaluate(() => {
        const active = document.activeElement;
        if (active === null || active === document.body) return "page";
        return active.closest(".dashboard--kiosk") === null ? active.outerHTML : "dashboard";
      });
      expect(["page", "dashboard"], at).toContain(at);
      if (at === "dashboard") reached += 1;
    }
    expect(reached).toBeGreaterThan(0);
    await page.keyboard.press("Escape");
    await expect(dashboard).toHaveCount(0);
    await expect(page.getByRole("banner")).toBeVisible();
  });
}
