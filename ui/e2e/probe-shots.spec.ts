import { Api, regionDashboard, unique } from "./support/api";
import { t } from "./support/i18n";
import { expect, signInOwner, test } from "./support/test";

for (const scheme of ["light", "dark"] as const) {
  test(`shots ${scheme}`, async ({ browser, world }) => {
    test.setTimeout(240_000);
    const owner = await Api.owner();
    const ids: string[] = [];
    for (const [n, extra] of [
      { variables: Array.from({ length: 12 }, (_, i) => ({ name: `v${i}`, label: `Merkmal ${i}`, type: i === 1 ? "textbox" : "custom", options: ["Ja", "Nein"] })), refreshSeconds: 60 },
      { tags: ["vertrieb", "quartal"], links: [{ type: "url", title: "Betriebshandbuch", url: "/explore" }] },
    ].entries()) {
      const answer = await owner.context.post(`/api/orgs/${owner.orgId}/dashboards`, {
        data: { model: { ...regionDashboard(unique(n === 0 ? "Bestellungen" : "Umsatz und Bestellungen nach Region und Quartal"), world.sourceId), ...extra } },
      });
      ids.push(((await answer.json()) as { id: string }).id);
    }
    await owner.dispose();
    const context = await browser.newContext({ locale: "de-DE", colorScheme: scheme, viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await signInOwner(page, "de");
    const shot = async (name: string) => {
      await page.waitForTimeout(400);
      await page.screenshot({ path: `e2e/.output/shots/${name}--${scheme}.png` });
    };
    const more = page.getByRole("button", { name: t("toolbar.more", {}, "de"), exact: true });
    const row = page.getByRole("group", { name: "Sales" });
    await page.goto("/dashboards");
    await expect(page.locator(".dashboard-row").first()).toBeVisible();
    await shot("list");
    await page.locator(".filter-sheet-button").click();
    await shot("list-filter");
    await page.goto(`/dashboards/${ids[0]}`);
    await expect(row).toBeVisible();
    await shot("row-10");
    await page.locator(".filter-sheet-button").click();
    await shot("variables");
    await page.goto(`/dashboards/${ids[0]}?from=2026-10-20T08:00:00.000Z&to=2026-12-21T22:30:00.000Z`);
    await expect(row).toBeVisible();
    await shot("row-absolute");
    await page.goto(`/dashboards/${ids[1]}`);
    await expect(row).toBeVisible();
    await more.click();
    await shot("more");
    await page.keyboard.press("End");
    await shot("more-end");
    await page.getByRole("menuitem", { name: new RegExp(`^${t("dashboards.refresh.auto", {}, "de")}`) }).click();
    await shot("auto-refresh");
    await page.goto(`/dashboards/${ids[1]}?viewPanel=p1`);
    await expect(page.locator(".dash-toolbar--panel")).toBeVisible();
    await shot("alone");
    await page.goto(`/dashboards/${ids[1]}?kiosk=tv`);
    await expect(row).toBeVisible();
    await shot("tv");
    await page.goto(`/dashboards/${ids[1]}?edit=true`);
    await expect(row).toBeVisible();
    await shot("edit");
    await context.close();
  });
}
