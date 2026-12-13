import { Api } from "../support/api";
import { readRouteSeed } from "../support/routeSeed";
import type { CrawlIds } from "./routeList";
import { SWEEP_APP } from "./server-admin";

/**
 * The ids the crawl fills route parameters with: the records the setup project made
 * (support/routeSeed.ts), the owner and their organization, and the app the sweep's route
 * handlers answer for.
 */
export async function crawlIds(): Promise<CrawlIds> {
  const { world, extras } = readRouteSeed();
  const owner = await Api.owner();
  try {
    const me = (await (await owner.context.get("/api/me")).json()) as { id: string };
    return {
      orgId: owner.orgId,
      userId: me.id,
      dashboardId: world.dashboardId,
      panelId: "p1",
      snapshotId: extras.snapshotId,
      analysisId: extras.analysisId,
      playlistId: extras.playlistId,
      reportId: extras.reportId,
      ruleId: extras.ruleId,
      policyId: extras.policyId,
      sourceId: world.sourceId,
      roleId: extras.roleId,
      teamId: extras.teamId,
      publicToken: extras.publicToken,
      snapshotToken: extras.snapshotToken,
      importedDashboardId: extras.importedDashboardId,
      appId: SWEEP_APP.id,
      appPageId: SWEEP_APP.pages[0]?.id ?? "overview",
      pluginId: SWEEP_APP.id,
    };
  } finally {
    await owner.dispose();
  }
}
