import type { Locator, Page } from "@playwright/test";
import { Api, unique } from "../support/api";
import { t } from "../support/i18n";
import { boltTarget, GRAPH_FIXTURE, MONGO_FIXTURE, serviceAddress } from "../support/services";
import { expect, signInOwner, test, type World } from "../support/test";
import { tempoAnswers, traceDashboard } from "../sweep/server-admin";
import { type Box, measureBoxes } from "./boxes";
import { type Found, shotPath, writeFound } from "./report";

/**
 * Panels that hold a box of their own, in several sizes, with each of their sheets, menus and
 * rows opened: no box may scroll into nothing, no two scroll bars may stand side by side.
 */
const SIZES = [
  { w: 6, h: 5 },
  { w: 6, h: 10 },
  { w: 12, h: 4 },
  { w: 12, h: 8 },
  { w: 24, h: 14 },
] as const;
const KINDS = ["graph", "documents", "table", "map", "trace list", "trace"] as const;
type Kind = (typeof KINDS)[number];

const PLACES = `SELECT region,
  CASE region WHEN 'Nord' THEN 53.55 WHEN 'Ost' THEN 52.52 WHEN 'Süd' THEN 48.14 ELSE NULL END AS lat,
  CASE region WHEN 'Nord' THEN 9.99 WHEN 'Ost' THEN 13.40 WHEN 'Süd' THEN 11.58 ELSE NULL END AS lon,
  ROUND(SUM(amount), 1) AS umsatz FROM sales GROUP BY region ORDER BY region`;

async function make(kind: Kind, world: World, size: { w: number; h: number }): Promise<string> {
  const owner = await Api.owner();
  const panel = (
    type: string,
    datasourceId: string,
    query: Record<string, unknown>,
    options = {},
  ) => ({
    id: "one",
    type,
    title: "Subject",
    grid: { x: 0, y: 0, ...size },
    targets: [{ refId: "A", datasourceId, query }],
    options,
  });
  try {
    let one: Record<string, unknown>;
    if (kind === "graph") {
      const graph = await owner.createSource(
        unique("Shop graph"),
        "neo4j",
        { ...boltTarget(serviceAddress("KALZIT_E2E_NEO4J")), user: GRAPH_FIXTURE.neo4jUser },
        { password: GRAPH_FIXTURE.neo4jPassword },
      );
      one = panel("network", graph, {
        cypher: "MATCH (a:Customer)-[r:PLACED]->(b:Order)-[c:CONTAINS]->(p) RETURN a, r, b, c, p",
      });
    } else if (kind === "documents") {
      const orders = await owner.createSource(
        unique("Bestellungen"),
        "mongodb",
        {
          hosts: serviceAddress("KALZIT_E2E_MONGODB"),
          database: MONGO_FIXTURE.database,
          user: MONGO_FIXTURE.user,
        },
        { password: MONGO_FIXTURE.password },
      );
      one = panel("documents", orders, { collection: MONGO_FIXTURE.collection, filter: "{}" });
    } else if (kind === "table") {
      one = panel("table", world.sourceId, {
        sql: "SELECT ts AS time, region, amount, region || ' lange Beschreibung ' || amount AS text FROM sales LIMIT 200",
      });
    } else if (kind === "map") {
      one = panel(
        "map",
        world.sourceId,
        { sql: PLACES },
        { layers: [{ kind: "points", valueField: "umsatz" }] },
      );
    } else {
      const tempo = await owner.createSource(unique("Tempo"), "tempo", {
        url: "http://127.0.0.1:9",
      });
      const board = traceDashboard("x", tempo) as { panels: Record<string, unknown>[] };
      one = {
        ...board.panels[kind === "trace" ? 1 : 0],
        title: "Subject",
        grid: { x: 0, y: 0, ...size },
      };
    }
    // A second panel below, so the page has more than the subject.
    const below = {
      id: "below",
      type: "table",
      title: "Below",
      grid: { x: 0, y: size.h, w: 12, h: 6 },
      targets: [
        {
          refId: "A",
          datasourceId: world.sourceId,
          query: { sql: "SELECT region, amount FROM sales LIMIT 50" },
        },
      ],
    };
    return await owner.createDashboard({
      schemaVersion: 1,
      title: unique(`Sheets ${kind}`),
      timeRange: { from: "now-6h", to: "now" },
      variables: [],
      panels: [one, below],
    });
  } finally {
    await owner.dispose();
  }
}

test.use({ sentinels: false });

for (const kind of KINDS) {
  for (const size of SIZES) {
    for (const width of [1280, 390]) {
      const name = `${kind} ${size.w}x${size.h} at ${width}`;
      test(`boxes: ${name}`, async ({ page, world, consoleGuard }, testInfo) => {
        test.setTimeout(200_000);
        consoleGuard.allow(/./);
        const id = await make(kind, world, size);
        await page.setViewportSize({ width, height: width < 768 ? 844 : 800 });
        if (kind.startsWith("trace")) await tempoAnswers(page);
        await signInOwner(page);
        const found: Found[] = [];
        const opened: string[] = [];
        const known = new Set<string>();
        const panel = page.getByRole("article", { name: "Subject", exact: true });
        const open = async () => {
          await page.goto(`/dashboards/${id}`);
          await expect(panel).toBeVisible();
          await page.waitForLoadState("networkidle", { timeout: 4_000 }).catch(() => {});
          await page.waitForTimeout(500);
        };
        const look = async (path: string[]) => {
          for (const box of (await page.evaluate(measureBoxes)) as Box[]) {
            const key = `${box.rule} ${box.element}`;
            if (known.has(key)) continue;
            known.add(key);
            found.push({
              rule: box.rule,
              page: name,
              path,
              detail: `${box.element}: ${box.detail}`,
            });
            await page.screenshot({
              path: shotPath(`${box.rule} ${name} ${path.join(" ")} ${found.length}`),
            });
          }
        };
        await open();
        await look([]);
        const controls =
          'button:visible, summary:visible, [role="treeitem"]:visible, [role="row"]:visible, [role="radio"]:visible';
        const use = async (part: Locator, label: string, path: string[]) => {
          await part.click({ timeout: 2_000 }).catch(() => {});
          await page.waitForTimeout(400);
          opened.push([...path, label].join(" > "));
          await look([...path, label]);
        };
        const labelOf = (part: Locator) =>
          part
            .evaluate(
              (e) =>
                (e.getAttribute("aria-label") ?? e.textContent ?? "")
                  .replace(/\s+/g, " ")
                  .trim()
                  .slice(0, 50),
              undefined,
              { timeout: 1_000 },
            )
            .catch(() => "?");
        const until = Date.now() + 120_000;
        const count = Math.min(await panel.locator(controls).count(), 25);
        for (let i = 0; i < count && Date.now() < until; i += 1) {
          const part = panel.locator(controls).nth(i);
          await use(part, await labelOf(part), []);
          await page.keyboard.press("Escape");
          if ((await panel.count()) !== 1 || !page.url().includes(id)) await open();
        }
        if (kind === "graph") await nodeSheets(page, panel, look, open);
        writeFound(`boxes ${name} ${testInfo.repeatEachIndex}`, {
          variant: name,
          page: kind,
          found,
          opened,
        });
        expect(opened.length, "something of the panel was opened").toBeGreaterThan(0);
      });
    }
  }
}

/** A node's sheet and an edge's, in the tables and over the drawing. */
async function nodeSheets(
  page: Page,
  panel: Locator,
  look: (path: string[]) => Promise<void>,
  open: () => Promise<void>,
): Promise<void> {
  await open();
  const view = (key: string) => panel.getByRole("radio", { name: t(key), exact: true });
  if (await view("graph.view.table").isVisible()) await view("graph.view.table").click();
  const node = panel.getByRole("button", { name: "Ana", exact: true }).first();
  await expect(node).toBeVisible();
  await node.click();
  await expect(panel.locator(".graph__details").first()).toBeVisible();
  await look(["tables", "node Ana"]);
  if (await view("graph.view.graph").isVisible()) {
    await view("graph.view.graph").click();
    await page.waitForTimeout(800);
    await look(["tables", "node Ana", "graph"]);
  }
}
