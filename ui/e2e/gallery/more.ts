import { expect } from "@playwright/test";
import type { Api } from "../support/api";
import { GALLERY_MONGO, GALLERY_NOW, HALLS } from "./datacenter";
import { RACK_TRACE_ID } from "./traces";

/**
 * The example data of the gallery scenes added for the website (board redesign-2026-12, D14):
 * graph algorithms, the pattern builder, the time bar, paths, traces, documents and their
 * projection, the Explore table, alerting, reports and the edit mode. Seeded by the first scene
 * of gallery.shots.ts after the data of the older scenes, on the same sources.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const ANALYSIS = "Topology analysis";
export const ANALYSIS_PANEL = "Switches, servers and power, ranked and grouped";
export const GROWTH = "Site growth";
export const GROWTH_PANEL = "Server links by the day they were patched";
export const TRACES = "Operations portal traces";
export const TRACE_PANEL = "GET /racks/B2-06";
export const SERVICE_MAP_PANEL = "Service map of the request";
export const PROJECTION = "Asset records and their table";
export const PROJECTION_DOCS = "Servers in Hall B, as stored";
export const PROJECTION_TABLE = "The same servers as a table";
export const PATTERN = "Database servers and their spine switches";
export const TABLE = "Racks above 7 kW, last hour";
export const PROJECTED = "Hall B servers as a table";

/** The rules of the alerting scenes; the first one fires. */
export const RULES = {
  inlet: "Rack inlet above 27 °C",
  pue: "PUE above 1.45",
  network: "Site throughput below 40 Gbit/s",
  incidents: "Open critical incidents",
} as const;

/** The reports of the report scenes; the first one is opened in its editor. */
export const REPORTS = {
  daily: "Site Basalt, morning summary",
  weekly: "Hall B capacity, weekly",
  monthly: "Power and PUE, monthly",
} as const;

export interface MoreSeeded {
  traces: string;
  analysis: string;
  growth: string;
  traceBoard: string;
  projection: string;
  pattern: string;
  table: string;
  projected: string;
  firingRule: string;
  dailyReport: string;
}

function pipelineText(stages: unknown[]): string {
  return `[\n${stages.map((stage) => JSON.stringify(stage, null, 2)).join(",\n")}\n]`;
}

async function ok(answer: Awaited<ReturnType<Api["context"]["post"]>>, what: string) {
  expect(answer.ok(), `${what}: ${await answer.text()}`).toBe(true);
  return answer;
}

async function setServerSetting(api: Api, key: string, value: unknown): Promise<void> {
  const list = (await (await api.context.get("/api/admin/settings")).json()) as {
    items: { key: string; version: number }[];
  };
  const version = list.items.find((item) => item.key === key)?.version ?? 0;
  await ok(
    await api.context.patch(`/api/admin/settings/${key}`, { data: { value, version } }),
    `setting ${key}`,
  );
}

const network = (
  datasourceId: string,
  id: string,
  title: string,
  grid: { x: number; y: number; w: number; h: number },
  cypher: string,
  extra: Record<string, unknown> = {},
) => ({
  id,
  type: "network",
  title,
  grid,
  targets: [{ refId: "A", datasourceId, query: { cypher } }],
  options: {},
  ...extra,
});

export async function seedMore(
  owner: Api,
  ids: {
    sql: string;
    mongo: string;
    graph: string;
    overview: string;
    tracesUrl: string;
    smtpPort: number;
    webhookUrl: string;
  },
  members: string[],
): Promise<MoreSeeded> {
  const { sql, mongo, graph } = ids;
  // A mail server (the run's own stand-in, gallery/inbox.ts), so reports can be sent.
  const mail = (await (await owner.context.get("/api/admin/mail")).json()) as { version: number };
  await ok(
    await owner.context.put("/api/admin/mail", {
      data: {
        settings: {
          host: "127.0.0.1",
          port: ids.smtpPort,
          security: "none",
          fromName: "Kalzit at Site Basalt",
          fromAddress: "kalzit@basalt.example",
        },
        version: mail.version,
      },
    }),
    "mail server",
  );
  const traces = await owner.createSource("Operations portal (Jaeger)", "jaeger", {
    url: ids.tracesUrl,
  });

  // Graph algorithms as steps: PageRank sizes the nodes, Louvain finds the communities.
  const analysis = await owner.createDashboard({
    schemaVersion: 2,
    title: ANALYSIS,
    timeRange: { from: "now-24h", to: "now" },
    variables: [],
    panels: [
      network(
        graph,
        "ranked",
        ANALYSIS_PANEL,
        { x: 0, y: 0, w: 24, h: 20 },
        "MATCH (a)-[r:LINK|UPLINK|MOUNTED_IN|FEEDS]->(b) RETURN a, r, b",
        {
          transformations: [
            {
              id: "0199f0a0-2a01-7c3e-8d41-5b6c7d8e9f01",
              type: "centrality",
              frame: "A",
              measure: "pageRank",
            },
            {
              id: "0199f0a0-2a02-7c3e-8d41-5b6c7d8e9f02",
              type: "communities",
              frame: "A",
              algorithm: "louvain",
              seed: 42,
            },
          ],
        },
      ),
    ],
  });

  // The time bar: every server link carries the day it was patched.
  const growth = await owner.createDashboard({
    schemaVersion: 2,
    title: GROWTH,
    timeRange: { from: "now-24h", to: "now" },
    variables: [],
    panels: [
      network(
        graph,
        "growth",
        GROWTH_PANEL,
        { x: 0, y: 0, w: 24, h: 20 },
        "MATCH (s:Server)-[l:LINK]->(leaf:Switch)-[u:UPLINK]->(spine:Switch) RETURN s, l, leaf, u, spine",
      ),
    ],
  });

  // A trace as a waterfall and, through the explicit step, as a service map.
  const traceTarget = [{ refId: "A", datasourceId: traces, query: { traceId: RACK_TRACE_ID } }];
  const traceBoard = await owner.createDashboard({
    schemaVersion: 2,
    title: TRACES,
    timeRange: { from: "now-1h", to: "now" },
    variables: [],
    panels: [
      {
        id: "waterfall",
        type: "trace",
        title: TRACE_PANEL,
        grid: { x: 0, y: 0, w: 16, h: 20 },
        targets: traceTarget,
        options: {},
      },
      {
        id: "map",
        type: "network",
        title: SERVICE_MAP_PANEL,
        grid: { x: 16, y: 0, w: 8, h: 20 },
        targets: traceTarget,
        options: {},
        transformations: [
          { id: "0199f0a0-2a03-7c3e-8d41-5b6c7d8e9f03", type: "serviceMap", frame: "A" },
        ],
      },
    ],
  });

  // Documents in their own shape beside the same documents projected to a table.
  const hallB = [
    { $match: { "location.hall": "Hall B", status: "in service" } },
    { $sort: { powerDrawW: -1 } },
    { $limit: 14 },
    {
      $project: {
        _id: 0,
        hostname: 1,
        role: 1,
        vendor: 1,
        model: 1,
        location: 1,
        hardware: 1,
        firmware: 1,
        powerDrawW: 1,
      },
    },
  ];
  const mongoTarget = [
    {
      refId: "A",
      datasourceId: mongo,
      query: { collection: "assets", pipeline: pipelineText(hallB) },
    },
  ];
  const toFrame = {
    id: "0199f0a0-2a04-7c3e-8d41-5b6c7d8e9f04",
    type: "toFrame",
    frame: "A",
    columns: [
      { path: "hostname", name: "Host" },
      { path: "role", name: "Role" },
      { path: "vendor", name: "Vendor" },
      { path: "location.rack", name: "Rack" },
      { path: "hardware.memoryGb", name: "Memory GB" },
      { path: "firmware.bmc", name: "BMC" },
      { path: "powerDrawW", name: "Power W" },
    ],
  };
  const projection = await owner.createDashboard({
    schemaVersion: 2,
    title: PROJECTION,
    timeRange: { from: "now-24h", to: "now" },
    variables: [],
    panels: [
      {
        id: "docs",
        type: "documents",
        title: PROJECTION_DOCS,
        grid: { x: 0, y: 0, w: 10, h: 20 },
        targets: mongoTarget,
        options: {},
      },
      {
        id: "table",
        type: "table",
        title: PROJECTION_TABLE,
        grid: { x: 10, y: 0, w: 14, h: 20 },
        targets: mongoTarget,
        options: {},
        transformations: [toFrame],
      },
    ],
  });
  const projected = await owner.createAnalysis({
    schemaVersion: 1,
    title: PROJECTED,
    description: "The servers in service in Hall B, flattened to the columns a report needs.",
    timeRange: { from: "now-24h", to: "now" },
    targets: mongoTarget,
    steps: [toFrame],
    visualization: { type: "table", options: {} },
  });

  // The pattern builder: drawn, not typed.
  const pattern = await owner.createAnalysis({
    schemaVersion: 1,
    title: PATTERN,
    description: "Which spine switches carry the traffic of the database servers.",
    timeRange: null,
    targets: [
      {
        refId: "A",
        datasourceId: graph,
        query: {
          pattern: {
            nodes: [
              {
                id: "s",
                labels: ["Server"],
                conditions: [{ property: "role", op: "eq", value: { value: "database" } }],
              },
              {
                id: "l",
                labels: ["Switch"],
                conditions: [{ property: "tier", op: "eq", value: { value: "leaf" } }],
              },
              {
                id: "p",
                labels: ["Switch"],
                conditions: [{ property: "tier", op: "eq", value: { value: "spine" } }],
              },
            ],
            edges: [
              { id: "e1", from: "s", to: "l", types: ["LINK"], direction: "out" },
              { id: "e2", from: "l", to: "p", types: ["UPLINK"], direction: "out" },
            ],
            parameters: [],
          },
        },
      },
    ],
    steps: [],
    visualization: { type: "network" },
  });

  // The Explore table.
  const table = await owner.createAnalysis({
    schemaVersion: 1,
    title: TABLE,
    description: "Every rack that drew more than 7 kW on average in the last hour.",
    timeRange: { from: "now-1h", to: "now" },
    targets: [
      {
        refId: "A",
        datasourceId: sql,
        query: {
          sql: 'SELECT rack AS Rack, hall AS Hall, row AS Row, ROUND(AVG(power_w) / 1000.0, 2) AS "Avg kW", ROUND(MAX(power_w) / 1000.0, 2) AS "Peak kW", ROUND(AVG(inlet_c), 1) AS "Inlet °C", ROUND(AVG(cpu_pct), 1) AS "CPU %" FROM rack_metrics WHERE $__timeFilter(ts) GROUP BY rack, hall, row HAVING AVG(power_w) > 7000 ORDER BY 4 DESC',
        },
      },
    ],
    steps: [],
    visualization: { type: "table", options: {} },
  });

  // Alerting: the metrics and the inventory opted in, four rules evaluated every 10 seconds.
  // The server evaluates on its own clock, not the pictures' fixed one, so the rules read the
  // newest readings of the example data instead of a range that ends now.
  await setServerSetting(owner, "alerting.min_interval_secs", 10);
  for (const source of [sql, mongo]) {
    await ok(
      await owner.context.put(`/api/orgs/${owner.orgId}/datasources/${source}/alerting`, {
        data: { enabled: true },
      }),
      "alerting opt-in",
    );
  }
  const latest = "(SELECT MAX(ts) FROM rack_metrics)";
  const point = await ok(
    await owner.context.post(`/api/orgs/${owner.orgId}/alerting/contact-points`, {
      data: { name: "On-call facility", kind: "webhook", language: "en", url: ids.webhookUrl },
    }),
    "contact point",
  );
  const contactPoint = ((await point.json()) as { id: string }).id;
  const rule = async (
    name: string,
    datasourceId: string,
    query: Record<string, unknown>,
    reduce: Record<string, unknown>,
    condition: Record<string, unknown>,
    labels: Record<string, string>,
    description: string,
  ) => {
    const answer = await ok(
      await owner.context.post(`/api/orgs/${owner.orgId}/alerting/rules`, {
        data: {
          name,
          description,
          datasourceId,
          query: { query, steps: [], variables: {} },
          rangeSecs: 3600,
          reduce,
          condition,
          intervalSecs: 10,
          forSecs: 0,
          noDataState: "no_data",
          errorState: "error",
          labels,
          reminderSecs: 14_400,
          contactPointIds: [contactPoint],
        },
      }),
      `rule ${name}`,
    );
    return ((await answer.json()) as { id: string }).id;
  };
  const firingRule = await rule(
    RULES.inlet,
    sql,
    {
      sql: `SELECT ts AS time, MAX(inlet_c) AS inlet FROM rack_metrics WHERE hall = 'Hall B' AND ts > datetime(${latest}, '-2 hours') GROUP BY ts ORDER BY ts`,
    },
    { shape: "frame", function: "max" },
    { op: "gt", value: 27 },
    { team: "facility", hall: "B", severity: "warning" },
    "The warmest rack inlet in Hall B over the last two hours of readings.",
  );
  await rule(
    RULES.pue,
    sql,
    {
      sql: `SELECT ts AS time, SUM(facility_w) * 1.0 / SUM(it_w) AS pue FROM hall_power WHERE ts > datetime(${latest}, '-1 hour') GROUP BY ts ORDER BY ts`,
    },
    { shape: "frame", function: "mean" },
    { op: "gt", value: 1.45 },
    { team: "facility", severity: "info" },
    "The site's power usage effectiveness over the last hour of readings.",
  );
  await rule(
    RULES.network,
    sql,
    {
      sql: `SELECT ts AS time, SUM(ingress_bps + egress_bps) / 1e9 AS gbps FROM network WHERE ts > datetime(${latest}, '-30 minutes') GROUP BY ts ORDER BY ts`,
    },
    { shape: "frame", function: "min" },
    { op: "lt", value: 40 },
    { team: "network", severity: "critical" },
    "Total throughput of all halls; a drop below 40 Gbit/s means a lost uplink.",
  );
  await rule(
    RULES.incidents,
    mongo,
    {
      collection: "incidents",
      pipeline: pipelineText([{ $match: { status: "open", severity: "critical" } }]),
    },
    { shape: "documents", mode: "count" },
    { op: "gt", value: 3 },
    { team: "on-call", severity: "critical" },
    "More than three critical incidents open at once.",
  );

  // Reports on the overview dashboard.
  const report = async (
    name: string,
    schedule: Record<string, unknown>,
    formats: string[],
    recipients: string[],
  ) => {
    const answer = await ok(
      await owner.context.post(`/api/orgs/${owner.orgId}/reports`, {
        data: {
          name,
          dashboardId: ids.overview,
          schedule,
          timeZone: "Europe/Berlin",
          formats,
          language: "en",
          recipients: recipients.map((userId) => ({ userId })),
        },
      }),
      `report ${name}`,
    );
    return ((await answer.json()) as { id: string }).id;
  };
  const dailyReport = await report(
    REPORTS.daily,
    { kind: "daily", time: "06:30" },
    ["pdf"],
    members.slice(0, 3),
  );
  await report(
    REPORTS.weekly,
    { kind: "weekly", time: "07:00", weekdays: ["mon"] },
    ["pdf", "csv"],
    members.slice(1, 3),
  );
  await report(
    REPORTS.monthly,
    { kind: "monthly", time: "08:00", day: 1 },
    ["pdf"],
    members.slice(0, 2),
  );

  return {
    traces,
    analysis,
    growth,
    traceBoard,
    projection,
    pattern,
    table,
    projected,
    firingRule,
    dailyReport,
  };
}

/** Runs the connection test of every source, so the list shows each one connected. */
export async function testSources(owner: Api): Promise<void> {
  const list = (await (await owner.context.get(`/api/orgs/${owner.orgId}/datasources`)).json()) as
    | { items?: { id: string; name: string }[] }
    | { id: string; name: string }[];
  const items = Array.isArray(list) ? list : (list.items ?? []);
  expect(items.length).toBeGreaterThan(0);
  // Twice: the first answer of a source that starts up (Neo4j loading its library) is slow.
  for (const source of [...items, ...items]) {
    const answer = await owner.context.post(
      `/api/orgs/${owner.orgId}/datasources/${source.id}/health`,
    );
    const body = (await answer.json()) as { ok?: boolean };
    expect(body.ok, `connection test of ${source.name}: ${JSON.stringify(body)}`).toBe(true);
  }
}

export { DAY, GALLERY_MONGO, GALLERY_NOW, HALLS, HOUR };
