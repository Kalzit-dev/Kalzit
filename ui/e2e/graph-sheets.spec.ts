import type { Locator, Page } from "@playwright/test";
import { Api, unique } from "./support/api";
import { t } from "./support/i18n";
import { boltTarget, GRAPH_FIXTURE, serviceAddress } from "./support/services";
import { expect, signInOwner, test } from "./support/test";
import { openTopNodes } from "./support/ui";

/**
 * The sheets beside a graph in a dashboard panel (node, edge, quick action, style): each scrolls
 * inside itself. Nothing around it may scroll, also not for its hidden texts, against the shop
 * graph of e2e/fixtures/graph-shop.cypher in Neo4j.
 */

const STEP_MS = 20_000;
const TITLE = "Shop with sheets";

const SIGMA_WEBGL_NOTICES = [
  /^warning: \[\.WebGL-0x[0-9a-f]+\]GL Driver Message \(OpenGL, Performance, GL_CLOSE_PATH_NV, High\): GPU stall due to ReadPixels/,
];

test.beforeEach(({ consoleGuard }) => {
  for (const notice of SIGMA_WEBGL_NOTICES) consoleGuard.allow(notice);
});

/** Enough rules that the style sheet is far taller than the panel. */
const RULES = Array.from({ length: 12 }, (_, n) => ({
  id: `r${n + 1}`,
  on: true,
  scope: "Customer",
  when: { kind: "always" },
  set: { color: "good", badge: `B${n + 1}` },
}));

function dashboard(title: string, datasourceId: string) {
  return {
    schemaVersion: 2,
    title,
    timeRange: { from: "now-6h", to: "now" },
    panels: [
      {
        id: "shop",
        type: "network",
        title: TITLE,
        grid: { x: 0, y: 0, w: 24, h: 12 },
        targets: [
          {
            refId: "A",
            datasourceId,
            query: { cypher: "MATCH (c:Customer)-[p:PLACED]->(o:Order) RETURN c, p, o" },
          },
        ],
        options: { style: { version: 1, nodes: RULES, edges: [] } },
      },
    ],
  };
}

/** What scrolls, or overflows, between the sheet and the panel's card. */
function outside(sheet: Locator): Promise<string[]> {
  return sheet.evaluate((element) => {
    const found: string[] = [];
    let box = element.parentElement;
    while (box !== null) {
      const by = box.scrollHeight - box.clientHeight;
      if (box.clientHeight > 0 && by > 1) found.push(`${box.className || box.tagName} +${by}`);
      if (box.tagName === "ARTICLE") break;
      box = box.parentElement;
    }
    return found;
  });
}

const view = (panel: Locator, name: "table" | "graph") =>
  panel
    .getByRole("radiogroup", { name: t("graph.view.label"), exact: true })
    .getByRole("radio", { name: t(`graph.view.${name}`), exact: true })
    .click();

async function open(page: Page): Promise<Locator> {
  const panel = page.getByRole("article", { name: TITLE, exact: true });
  const drawing = panel.getByRole("application", { name: TITLE, exact: true });
  const noWebgl = panel.getByText(t("graph.notice.noWebgl"), { exact: true });
  await expect(drawing.or(noWebgl)).toBeVisible({ timeout: STEP_MS });
  test.skip(await noWebgl.isVisible(), "this browser cannot draw graphs");
  return panel;
}

test.describe("graph sheets in a panel", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("node, edge, quick action and style sheet scroll only themselves", async ({ page }) => {
    const address = serviceAddress("KALZIT_E2E_NEO4J");
    const owner = await Api.owner();
    let dashboardId = "";
    try {
      const sourceId = await owner.createSource(
        unique("Shop graph for sheets"),
        "neo4j",
        { ...boltTarget(address), user: GRAPH_FIXTURE.neo4jUser },
        { password: GRAPH_FIXTURE.neo4jPassword },
      );
      dashboardId = await owner.createDashboard(dashboard(unique("Sheets"), sourceId));
    } finally {
      await owner.dispose();
    }
    await signInOwner(page);
    await page.goto(`/dashboards/${dashboardId}`, { timeout: STEP_MS });
    const panel = await open(page);

    await test.step("a node", async () => {
      await view(panel, "table");
      await panel
        .getByRole("button", { name: /^Clara\b/ })
        .first()
        .click();
      await view(panel, "graph");
      const sheet = panel.getByRole("region", {
        name: t("graph.details", { name: "Clara" }),
        exact: true,
      });
      await expect(sheet).toBeVisible({ timeout: STEP_MS });
      await expect.poll(() => outside(sheet)).toEqual([]);
    });

    await test.step("an edge", async () => {
      await view(panel, "table");
      const edges = panel.getByRole("table", {
        name: new RegExp(`^${t("graph.table.edges", { title: TITLE, count: "\\d+" })}$`),
      });
      await edges.getByRole("button", { name: "PLACED", exact: true }).first().click();
      await view(panel, "graph");
      const sheet = panel.getByRole("region", {
        name: new RegExp(`^${t("graphCanvas.edge.details", { type: "PLACED", ends: "" })}`),
      });
      await expect(sheet).toBeVisible({ timeout: STEP_MS });
      await expect.poll(() => outside(sheet)).toEqual([]);
    });

    await test.step("the most important nodes", async () => {
      await openTopNodes(panel);
      const sheet = panel.getByRole("region", { name: t("graphCanvas.quick.top"), exact: true });
      await expect(sheet.getByRole("listitem").first()).toBeVisible({ timeout: STEP_MS });
      await expect.poll(() => outside(sheet)).toEqual([]);
      await sheet.getByRole("button", { name: t("graphCanvas.quick.close") }).click();
    });

    await test.step("the style, taller than the panel", async () => {
      await panel.getByRole("button", { name: /^Style/ }).click();
      const sheet = panel.getByRole("region", { name: t("graphStyle.sheet.label"), exact: true });
      await expect(sheet).toBeVisible({ timeout: STEP_MS });
      expect(await sheet.evaluate((box) => box.scrollHeight > box.clientHeight)).toBe(true);
      await expect.poll(() => outside(sheet)).toEqual([]);
    });
  });
});
