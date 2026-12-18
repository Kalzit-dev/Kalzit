import { join } from "node:path";
import { Api, fixturesDir, regionDashboard, unique } from "./support/api";
import { t } from "./support/i18n";
import { enableSwitches } from "./support/switches";
import { expect, signInOwner, test } from "./support/test";

/**
 * "Übernehmen" on a suspended report (board Redesign089, frame 8): an editor's report suspends
 * at its run once the editor lost the right to write reports; the owner takes it over, and it
 * runs with the owner's rights again.
 */

let owner: Api;

test.beforeAll(async () => {
  owner = await Api.owner();
});

test.afterAll(async () => {
  await owner.dispose();
});

/** The next whole minute at least `ahead` ms from now, as `HH:MM` in UTC. */
function minuteAhead(ahead: number): string {
  const at = new Date(Math.ceil((Date.now() + ahead) / 60_000) * 60_000);
  return at.toISOString().slice(11, 16);
}

test("a suspended report is taken over, with a confirmation that names what changes", async ({
  page,
}) => {
  // The run that suspends the report is a scheduled one: up to two minutes away.
  test.setTimeout(240_000);
  const sourceId = await owner.createSqliteSource(
    unique("Berichte Übernahme"),
    join(fixturesDir(), "sales.db"),
  );
  const dashboardId = await owner.createDashboard(regionDashboard(unique("Übernahme"), sourceId));
  const nora = await owner.createMember(unique("Nora Takeover"), "editor");
  const asNora = await Api.signIn(nora.email, nora.password);
  const name = unique("Lager übernommen");
  const created = await asNora.context.post(`/api/orgs/${asNora.orgId}/reports`, {
    data: {
      name,
      dashboardId,
      schedule: { kind: "daily", time: minuteAhead(70_000) },
      timeZone: "UTC",
      formats: ["pdf"],
      language: "en",
      recipients: [{ userId: nora.id }],
    },
  });
  expect(created.status()).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  await asNora.dispose();
  const demoted = await owner.context.patch(`/api/orgs/${owner.orgId}/members/${nora.id}`, {
    data: { role: "viewer" },
  });
  expect(demoted.ok()).toBe(true);
  await expect
    .poll(
      async () => {
        const answer = await owner.context.get(`/api/orgs/${owner.orgId}/reports/${id}`);
        return ((await answer.json()) as { suspended: { code: string } | null }).suspended?.code;
      },
      { timeout: 200_000, intervals: [5_000] },
    )
    .toBe("reports.creator_no_permission");

  await enableSwitches(page, "reports");
  await signInOwner(page);
  await page.goto(`/reports/${id}`);
  // The copy stays as the second way.
  await expect(page.getByRole("link", { name: t("reports.list.copy") })).toBeVisible();
  await page.getByRole("button", { name: t("reports.takeover.action") }).click();
  const dialog = page.getByRole("dialog", { name: t("reports.takeover.title", { name }) });
  await expect(dialog).toContainText(t("reports.takeover.intro", { owner: nora.name }));
  await expect(dialog).toContainText(t("reports.takeover.rights"));
  await expect(dialog).toContainText(t("reports.takeover.recipients"));
  await dialog.getByRole("button", { name: t("reports.takeover.confirm") }).click();
  await expect(page.getByText(t("reports.takeover.done", { name }))).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: t("reports.takeover.action") })).toHaveCount(0);

  const answer = await owner.context.get(`/api/orgs/${owner.orgId}/reports/${id}`);
  const report = (await answer.json()) as { suspended: unknown; nextRunAt: number | null };
  expect(report.suspended).toBeNull();
  expect(report.nextRunAt).not.toBeNull();
});
