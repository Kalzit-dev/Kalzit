import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import type { APIRequestContext } from "@playwright/test";
import { Api, fixturesDir, unique } from "../support/api";
import { createWorld, type World } from "../support/test";
import { type Extras, seedExtras } from "../sweep/pages";

/** An installation as large as a real one: what the measurements open. */
export interface Seed {
  world: World;
  extras: Extras;
  /** Twenty panels of eight kinds. */
  wideId: string;
  wideTitle: string;
  /** One table over 10,000 rows, 1,000 to a page. */
  tableId: string;
  /** Whether AI could be turned on, for the Ask panel. */
  ai: boolean;
}

export const SIZES = {
  dashboards: 300,
  folders: 12,
  members: 200,
  sources: 60,
  analyses: 200,
  rules: 150,
};

const file = () => join(process.env.KALZIT_E2E_RUN ?? "", "snappy-seed.json");
export const stateFile = () => join(process.env.KALZIT_E2E_RUN ?? "", "snappy-owner.json");
export const readSeed = (): Seed => JSON.parse(readFileSync(file(), "utf8")) as Seed;

const REGIONS = ["Nord", "Ost", "Süd", "West"] as const;
const SERIES = (region: string) =>
  `SELECT ts AS time, amount FROM sales WHERE region = '${region}' AND $__timeFilter(ts) ORDER BY ts`;
const SUMS =
  "SELECT region, ROUND(SUM(amount)) AS total FROM sales WHERE $__timeFilter(ts) GROUP BY region ORDER BY region";
export const ROWS = "SELECT ts AS time, a, b FROM dense ORDER BY ts LIMIT 10000";

/** Twenty panels: ten time series, four numbers, two bar charts, a gauge, a bar gauge, a pie, a table. */
export function wideDashboard(title: string, sourceId: string): Record<string, unknown> {
  const kinds: [string, string][] = [
    ...REGIONS.map((region): [string, string] => ["stat", SERIES(region)]),
    ...Array.from({ length: 10 }, (_, i): [string, string] => [
      "timeseries",
      i % 3 === 0
        ? "SELECT ts AS time, a, b FROM dense WHERE $__timeFilter(ts) AND rowid % 10 = 0 ORDER BY ts"
        : SERIES(REGIONS[i % 4] ?? "Nord"),
    ]),
    ["bar", SUMS],
    ["bar", SUMS],
    ["gauge", SERIES("Nord")],
    ["bargauge", SUMS],
    ["piechart", SUMS],
    ["table", ROWS],
  ];
  return {
    schemaVersion: 1,
    title,
    timeRange: { from: "now-6h", to: "now" },
    variables: [],
    panels: kinds.map(([type, sql], i) => ({
      id: `p${i + 1}`,
      type,
      title: `Panel ${i + 1}`,
      grid: { x: (i % 4) * 6, y: Math.floor(i / 4) * 7, w: 6, h: 7 },
      targets: [{ refId: "A", datasourceId: sourceId, query: { sql } }],
    })),
  };
}

async function many(count: number, make: (index: number) => Promise<unknown>): Promise<void> {
  let next = 0;
  const work = async () => {
    while (next < count) {
      const index = next;
      next += 1;
      await make(index);
    }
  };
  await Promise.all(Array.from({ length: 6 }, work));
}

/** Sends `data`, again while the server asks to wait; answers the new record's id. */
async function post(context: APIRequestContext, path: string, data: object): Promise<string> {
  for (let attempt = 0; attempt < 30; attempt++) {
    const answer = await context.post(path, { data });
    if (answer.ok()) return ((await answer.json().catch(() => ({}))) as { id?: string }).id ?? "";
    if (answer.status() !== 429) {
      throw new Error(`${path}: HTTP ${answer.status()} ${await answer.text()}`);
    }
    await new Promise((done) => setTimeout(done, 1_000));
  }
  throw new Error(`${path}: still refused after 30 tries`);
}

const ANSWER = Array.from({ length: 30 }, (_, i) => `Sentence ${i + 1} about the regions. `);

/** An OpenAI-compatible provider beside the run; it ends with the test runner. */
async function provider(): Promise<string> {
  const server = createServer((request, response) => {
    request.resume();
    request.on("end", async () => {
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      for (const content of ANSWER) {
        response.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
        await new Promise((done) => setTimeout(done, 10));
      }
      response.write(
        `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\n`,
      );
      response.write(
        `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 50, completion_tokens: 12 } })}\n\n`,
      );
      response.end("data: [DONE]\n\n");
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  server.unref();
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
}

/** Turns AI on with the provider above; without it the Ask panel is left out and said so. */
async function turnOnAi(owner: Api): Promise<boolean> {
  try {
    const { context, orgId } = owner;
    const providerId = await post(context, "/api/admin/ai/providers", {
      name: "Local gateway",
      kind: "openai",
      baseUrl: await provider(),
      model: "model-1",
      isDefault: true,
    });
    const list = (await (await context.get("/api/admin/settings")).json()) as {
      items: { key: string; version: number }[];
    };
    const version = list.items.find((item) => item.key === "ai.enabled")?.version ?? 0;
    const on = await context.patch("/api/admin/settings/ai.enabled", {
      data: { value: true, version },
    });
    if (!on.ok()) throw new Error(`ai.enabled: HTTP ${on.status()} ${await on.text()}`);
    const seen = await context.post(`/api/orgs/${orgId}/ai/notice`, { data: { providerId } });
    if (!seen.ok()) throw new Error(`notice: HTTP ${seen.status()} ${await seen.text()}`);
    return true;
  } catch (error) {
    process.stdout.write(`snappy: Ask is not measured: ${String(error)}\n`);
    return false;
  }
}

export async function seed(): Promise<Seed> {
  const world = await createWorld();
  const extras = await seedExtras(world);
  const owner = await Api.owner();
  const org = `/api/orgs/${owner.orgId}`;
  try {
    const folders: string[] = [];
    await many(SIZES.folders, async (i) => {
      folders.push(await post(owner.context, `${org}/folders`, { name: `Area ${i + 1}` }));
    });
    await many(SIZES.dashboards, (i) =>
      post(owner.context, `${org}/dashboards`, {
        folderId: folders[i % (folders.length * 2)],
        model: {
          schemaVersion: 1,
          title: `Sales of branch ${String(i + 1).padStart(3, "0")}`,
          tags: [`team-${i % 8}`],
          timeRange: { from: "now-6h", to: "now" },
          variables: [],
          panels: [],
        },
      }),
    );
    await many(SIZES.members, (i) =>
      owner.createMember(`Person ${String(i + 1).padStart(3, "0")}`, "editor"),
    );
    await many(SIZES.sources, (i) =>
      owner.createSqliteSource(
        `Warehouse ${String(i + 1).padStart(2, "0")}`,
        join(fixturesDir(), "sales.db"),
      ),
    );
    await many(SIZES.analyses, (i) =>
      owner.createAnalysis({
        schemaVersion: 1,
        title: `Question ${String(i + 1).padStart(3, "0")}`,
        timeRange: { from: "now-6h", to: "now" },
        targets: [{ refId: "A", datasourceId: world.sourceId, query: { sql: SUMS } }],
        steps: [],
        visualization: { type: "table", options: {} },
      }),
    );
    await many(SIZES.rules, (i) =>
      post(owner.context, `${org}/alerting/rules`, {
        name: `Rule ${String(i + 1).padStart(3, "0")}`,
        datasourceId: world.sourceId,
        query: { query: { sql: SUMS }, steps: [], variables: {} },
        reduce: { shape: "frame", function: "max" },
        condition: { op: "gt", value: 1_000_000_000 },
        intervalSecs: 3600,
        rangeSecs: 3600,
      }),
    );
    const tableId = await owner.createDashboard({
      schemaVersion: 1,
      title: unique("Long table"),
      timeRange: { from: "now-6h", to: "now" },
      variables: [],
      panels: [
        {
          id: "p1",
          type: "table",
          title: "Rows",
          grid: { x: 0, y: 0, w: 24, h: 20 },
          options: { pageSize: 1000 },
          targets: [{ refId: "A", datasourceId: world.sourceId, query: { sql: ROWS } }],
        },
      ],
    });
    // The last one made stands first in the list of dashboards.
    const wideTitle = unique("Twenty panels");
    const wideId = await owner.createDashboard(wideDashboard(wideTitle, world.sourceId));
    const made: Seed = { world, extras, wideId, wideTitle, tableId, ai: await turnOnAi(owner) };
    writeFileSync(file(), JSON.stringify(made));
    return made;
  } finally {
    await owner.dispose();
  }
}
