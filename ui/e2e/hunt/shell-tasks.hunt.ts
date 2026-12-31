import type { Locator, Page } from "@playwright/test";
import { Api, OWNER, unique } from "../support/api";
import { t } from "../support/i18n";
import { expect, signInByRequest, test } from "../support/test";
import { selectOption } from "../support/select";
import { emptyDashboard, person, told } from "./shell-kit";

test.use({ sentinels: false });
test.beforeEach(({ consoleGuard }) => consoleGuard.allow(/.*/));

/** Two clicks as a person makes them: 80 ms apart. */
async function twice(button: Locator): Promise<void> {
  const box = await button.boundingBox();
  if (box === null) throw new Error("no button");
  const page = button.page();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(80);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
}

async function posts(page: Page, act: () => Promise<void>): Promise<string[]> {
  const sent: string[] = [];
  const note = (r: import("@playwright/test").Request) => {
    if (r.method() === "POST" && !/preview|search|query|view/.test(r.url())) {
      sent.push(new URL(r.url()).pathname);
    }
  };
  page.on("request", note);
  await act();
  await page.waitForTimeout(2_500);
  page.off("request", note);
  return sent;
}

test("SHELL-32 a double click or Enter twice on a submit makes one thing", async ({ page }) => {
  const me = await person("admin");
  await signInByRequest(page, me.email, me.password);
  await page.route("**/api/**", async (route) => {
    if (route.request().method() === "POST") {
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    return route.fallback();
  });
  const seen: Record<string, string[]> = {};
  await page.goto("/dashboards");
  await page.getByRole("button", { name: t("dashboards.folders.new") }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel(t("dashboards.folders.name"), { exact: true }).fill(unique("Doppelt"));
  seen.folder = await posts(page, () =>
    twice(dialog.getByRole("button", { name: t("dashboards.folders.save"), exact: true })),
  );
  await page.goto("/admin/org/teams");
  await page.getByRole("button", { name: t("admin.teams.create") }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").first().fill(unique("Team"));
  seen.team = await posts(page, async () => {
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
  });
  await page.goto("/dashboards?create=dashboard");
  await page.waitForTimeout(1_500);
  dialog = page.getByRole("dialog");
  if (await dialog.isVisible()) {
    await dialog.getByRole("textbox").first().fill(unique("Neu"));
    seen.dashboard = await posts(page, () =>
      twice(dialog.getByRole("button", { name: t("dashboards.new.create"), exact: true })),
    );
  }
  expect(
    Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, v.length])),
    JSON.stringify(seen),
  ).toEqual(Object.fromEntries(Object.keys(seen).map((k) => [k, 1])));
});


test("SHELL-37 the star shows what the server holds after quick clicks", async ({ page }) => {
  const id = await emptyDashboard(unique("Stern"));
  const me = await person("editor");
  await signInByRequest(page, me.email, me.password);
  await page.goto(`/dashboards/${id}`);
  const star = page.getByRole("button", { name: t("shell.start.starToggle"), exact: true });
  await expect(star).toHaveAttribute("aria-pressed", "false");
  const wrong: string[] = [];
  for (let round = 0; round < 6; round += 1) {
    for (let i = 0; i < 3 + (round % 2); i += 1) {
      await star.click();
      await page.waitForTimeout(60);
    }
    await page.waitForTimeout(1_200);
    const shown = await star.getAttribute("aria-pressed");
    await page.reload();
    await expect(star).toBeVisible();
    await page.waitForTimeout(500);
    const stored = await star.getAttribute("aria-pressed");
    if (shown !== stored) wrong.push(`round ${round}: shown ${shown}, stored ${stored}`);
  }
  expect(wrong).toEqual([]);
});

test("SHELL-23 the calendar of a date field shows the month of the typed day", async ({ page }) => {
  await signInByRequest(page, OWNER.email, OWNER.password);
  await page.goto("/admin/org/audit");
  await page
    .getByRole("button", { name: new RegExp(`^${t("admin.audit.period")}`) })
    .first()
    .click();
  await page.getByRole("radio", { name: t("admin.audit.ownPeriod") }).check();
  const field = page.getByLabel(t("admin.audit.from"), { exact: true });
  await field.fill("2026-05-04");
  const button = page.getByRole("button", { name: t("serverAdmin.audit.pickFrom") });
  await button.click();
  const calendar = page.locator(".admin-date-field__calendar");
  // Control: it opens on the typed day.
  await expect(calendar).toContainText("May 2026");
  await field.fill("2026-03-15");
  await page.waitForTimeout(500);
  await page.screenshot({ path: test.info().outputPath("field.png") });
  const text = (await calendar.count()) > 0 ? await calendar.innerText() : "(closed)";
  expect(text, "typed a day in March with the calendar open").toMatch(/March 2026|closed/);
});

test("SHELL-4b a query typed in Explore survives a short outage of the server", async ({
  page,
  world,
}) => {
  await signInByRequest(page, OWNER.email, OWNER.password);
  await page.goto(`/explore?source=${world.sourceId}`);
  await selectOption(page.getByLabel(t("explore.datasource")), { label: world.sourceName });
  const editor = page.locator(".cm-content").first();
  await editor.click();
  await page.keyboard.insertText("SELECT 4711 AS lange_arbeit");
  await expect(editor).toContainText("lange_arbeit");
  await page.route("**/api/me", (route) =>
    route.fulfill({ status: 503, contentType: "application/json", body: "{}" }),
  );
  await page
    .getByRole("button", { name: /^Time range: / })
    .first()
    .click();
  await page.getByRole("button", { name: t("dashboards.time.last24h"), exact: true }).click();
  await page.waitForTimeout(10_000);
  await page.screenshot({ path: test.info().outputPath("outage.png") });
  const gone = await page.getByText(/could not load$/).isVisible();
  await page.unroute("**/api/me");
  if (gone) {
    await page.getByRole("button", { name: t("common.retry") }).click();
    await page.waitForTimeout(4_000);
  }
  await page.screenshot({ path: test.info().outputPath("after.png") });
  const text = (await editor.count()) > 0 ? await editor.innerText() : "(no editor)";
  expect({ gone, text, told: await told(page) }, "the typed query is still there").toMatchObject({
    text: expect.stringContaining("lange_arbeit") as unknown as string,
  });
});
