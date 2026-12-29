/**
 * One record of each kind whose content the server keeps as JSON (make.mjs), with the fields and
 * values that are not the defaults. The release that made them and, after going back, the release
 * before must answer them as they were sent, take them again and run their queries. What one of
 * them does not know it refuses or drops, and no migration tells of it.
 *
 * All values are made up.
 */

import { readFileSync } from "node:fs";

const HOUR = 3_600_000;
const SALES = "SELECT ts AS time, region, amount FROM sales WHERE region <> 'Ost' ORDER BY ts LIMIT 50";
const TIME_RANGE = { from: "now-7d", to: "now" };

/** Of each panel type the most detailed entry of what the UI saves (`panels/contract.test.ts`). */
function panelOptions() {
  const file = new URL("../../src/dashboards/panel_options_fixture.json", import.meta.url);
  const most = new Map();
  for (const entry of JSON.parse(readFileSync(file, "utf8"))) {
    const known = most.get(entry.type);
    if (known === undefined || JSON.stringify(entry).length > JSON.stringify(known).length) most.set(entry.type, entry);
  }
  return [...most.values()];
}

const steps = [
  { id: "s1", type: "calculate", frame: "A", name: "Doppelt", expression: "amount * 2" },
  {
    id: "s2",
    type: "filterRows",
    frame: "A",
    mode: "keep",
    match: "any",
    conditions: [
      { field: "amount", op: "between", value: 1, to: 1000 },
      { field: "region", op: "contains", value: "Nord" },
    ],
  },
  { id: "s3", type: "sort", frame: "A", by: [{ field: "amount", desc: true }], disabled: true },
  { id: "s4", type: "limit", frame: "A", count: 20, from: "last" },
];

/**
 * `path` below the organization takes the `body`, and `path/{id}` answers it; `hidden` names what
 * no answer shows. `change` is the request that saves it again, by default the body and the version.
 * `runs` names panels whose stored query must answer rows; with `unreachable` its source is not there,
 * and the error must say that. `since` is the first version that knows the query: the known exceptions,
 * which an older release must refuse with `query.invalid_form`. Such an entry needs the line on it in
 * docs/operations/updates.md, "Returning to an earlier version".
 */
export const FORMS = [
  {
    name: "dashboard",
    path: "dashboards",
    body: ({ source }) => ({
      model: {
        schemaVersion: 2,
        title: "Jedes Feld",
        tags: ["Prüfung"],
        timeRange: TIME_RANGE,
        refreshSeconds: 60,
        refreshIntervals: [10, 60, 300],
        timeZone: "Europe/Berlin",
        weekStart: "sunday",
        fiscalYearStartMonth: 4,
        nowDelay: "1m",
        sharedCursor: "tooltip",
        variables: [
          {
            name: "region",
            type: "custom",
            label: "Region",
            options: ["Nord", "Süd"],
            current: ["Nord"],
            multi: true,
            includeAll: true,
            allValue: "alle",
            allowCustom: true,
          },
          {
            name: "filiale",
            type: "query",
            datasourceId: source,
            query: { sql: "SELECT DISTINCT region FROM sales" },
            regex: "N.*",
            sort: "alphabeticalDesc",
            refresh: "timeRange",
            staticOptions: [{ value: "x", label: "Andere" }],
            hide: "label",
          },
          { name: "quelle", type: "datasource", datasourceKind: "sqlite", current: source },
          { name: "netto", type: "switch", onValue: "ja", offValue: "nein", current: "ja" },
        ],
        rows: [{ id: "r1", title: "Je Region", collapsed: true, repeat: { variable: "region" } }],
        annotations: [
          {
            id: "a1",
            name: "Preise",
            datasourceId: source,
            query: { sql: "SELECT ts AS time, region AS text FROM sales LIMIT 3" },
            enabled: false,
            color: 3,
          },
        ],
        links: [
          { type: "dashboards", tag: "Vertrieb", title: "Weitere", newTab: true },
          { type: "url", title: "Hilfe", url: "https://hilfe.example.test/?r=${region}", newTab: true },
        ],
        panels: [
          {
            id: "p1",
            type: "timeseries",
            title: "Umsatz",
            description: "Zwei Sätze.\nMit Umbruch.",
            grid: { x: 0, y: 0, w: 12, h: 8 },
            targets: [
              { refId: "A", datasourceId: source, query: { sql: SALES } },
              { refId: "B", datasourceId: "$quelle", query: { sql: "SELECT 1 AS eins" }, hide: true },
            ],
            transformations: steps,
            timeFrom: "now-24h",
            timeShift: "1d",
            hideTimeNote: true,
            maxDataPoints: 500,
            minInterval: "30s",
            cacheTimeout: "5m",
            transparent: true,
            links: [{ title: "Zur Liste", url: "/dashboards", newTab: true }],
            repeat: { variable: "region", direction: "horizontal", maxPerRow: 3 },
            interplay: { give: true, take: true, fields: [{ field: "region", key: "region" }] },
          },
          {
            id: "p2",
            type: "table",
            title: "In der Zeile",
            rowId: "r1",
            grid: { x: 0, y: 0, w: 24, h: 8 },
            targets: [{ refId: "A", datasourceId: source, query: { sql: SALES } }],
          },
        ],
      },
    }),
    runs: [{ panel: "p1" }],
  },
  {
    name: "panel options",
    path: "dashboards",
    body: () => ({
      model: {
        schemaVersion: 2,
        title: "Jede Panel-Art",
        timeRange: TIME_RANGE,
        panels: panelOptions().map(({ type, options, fieldConfig }, i) => ({
          id: `p${i + 1}`,
          type,
          title: type,
          grid: { x: 12 * (i % 2), y: 8 * Math.floor(i / 2), w: 12, h: 8 },
          options,
          fieldConfig,
        })),
      },
    }),
  },
  {
    name: "analysis",
    path: "analyses",
    body: ({ source }) => {
      const { type, options, fieldConfig } = panelOptions().find((entry) => entry.type === "table");
      return {
        model: {
          schemaVersion: 1,
          title: "Jeder Schritt",
          description: "Für die Prüfung",
          timeRange: TIME_RANGE,
          targets: [{ refId: "A", datasourceId: source, query: { sql: SALES } }],
          steps: [
            ...steps,
            {
              id: "s5",
              type: "group",
              frame: "A",
              by: ["region"],
              aggregations: [{ field: "amount", op: "median", name: "Mitte" }],
            },
          ],
          visualization: { type, options, fieldConfig },
        },
      };
    },
  },
  {
    name: "data source",
    path: "datasources",
    body: () => ({
      name: "Archiv mit Grenzen",
      kind: "postgres",
      settings: {
        host: "archiv.example.test",
        port: 5433,
        database: "archiv",
        user: "kalzit",
        sslMode: "require",
        queryTimeoutSecs: 20,
        maxRows: 5000,
        cacheEnabled: true,
        cacheTtlSecs: 120,
      },
      secrets: { password: "geheim-archiv" },
    }),
    hidden: ["secrets"],
    change: changeSource,
  },
  {
    name: "Zabbix data source",
    path: "datasources",
    body: () => ({
      name: "Zabbix",
      kind: "zabbix",
      settings: { url: "https://127.0.0.1:9/zabbix/", tlsSkipVerify: true },
      secrets: { apiToken: "zabbix-schluessel" },
    }),
    hidden: ["secrets"],
    change: changeSource,
  },
  {
    name: "Zabbix dashboard",
    path: "dashboards",
    body: ({ forms }) => {
      const panel = (id, query) => ({
        id,
        type: "timeseries",
        title: id,
        grid: { x: 0, y: 0, w: 12, h: 8 },
        targets: [{ refId: "A", datasourceId: forms["Zabbix data source"], query }],
      });
      return {
        model: {
          schemaVersion: 2,
          title: "Zabbix",
          timeRange: TIME_RANGE,
          panels: [
            panel("p1", { key: "system.cpu.load[all,avg1]", host: "web-01", history: 0 }),
            panel("p2", { itemid: "23296", latest: true }),
            panel("p3", { itemid: "23296", values: "trends" }),
            panel("p4", { itemid: "23296", trend: "max" }),
          ],
        },
      };
    },
    // Raw values, hourly values and their minimum or maximum are a choice from 0.9.0 on.
    runs: [
      { panel: "p1", unreachable: true },
      { panel: "p2", unreachable: true },
      { panel: "p3", unreachable: true, since: "0.9.0" },
      { panel: "p4", unreachable: true, since: "0.9.0" },
    ],
  },
  {
    name: "mail contact point",
    path: "alerting/contact-points",
    body: () => ({
      name: "Bereitschaft per Mail",
      kind: "mail",
      language: "en",
      recipients: ["nacht@example.test", "tag@example.test"],
    }),
  },
  {
    name: "webhook contact point",
    path: "alerting/contact-points",
    body: () => ({
      name: "Eigener Empfänger",
      kind: "webhook",
      language: "de",
      url: "https://127.0.0.1:9/kalzit",
      tlsSkipVerify: true,
    }),
  },
  {
    name: "Jira contact point",
    path: "alerting/contact-points",
    body: () => ({
      name: "Jira Betrieb",
      kind: "jira",
      language: "de",
      token: "jira-schluessel",
      jira: {
        deployment: "cloud",
        url: "https://127.0.0.1:9/",
        email: "kalzit@example.test",
        project: "OPS",
        issueType: "10004",
        issueTypeName: "Störung",
        summary: "[Kalzit] {group}: {count} feuern",
        intro: "Gemeldet von Kalzit",
        labels: ["kalzit", "betrieb"],
        priorityLabel: "stufe",
        priorities: [{ value: "critical", id: "1", name: "Höchste" }],
        onResolve: "transition",
        resolveStatus: { id: "31", name: "Fertig" },
      },
    }),
    hidden: ["token"],
  },
  {
    name: "alert rule",
    path: "alerting/rules",
    body: ({ source, forms }) => ({
      name: "Umsatz außerhalb",
      description: "Zu hoch oder zu niedrig",
      datasourceId: source,
      query: {
        query: { sql: "SELECT region, amount FROM sales WHERE region <> $region" },
        variables: { region: "Ost" },
      },
      reduce: { shape: "frame", function: "min" },
      condition: { op: "outside", low: 10.5, high: 200 },
      intervalSecs: 3600,
      forSecs: 7200,
      labels: { stufe: "critical" },
      routing: "direct",
      contactPointIds: [forms["mail contact point"]],
    }),
    // Paused, else it runs whenever it likes.
    then: "pause",
  },
  {
    // Only its form counts: no rule is asked here whether its source answers graphs.
    name: "alert rule on a graph",
    path: "alerting/rules",
    body: ({ source }) => ({
      name: "Einflussreiches Konto",
      datasourceId: source,
      query: {
        query: { cypher: "MATCH (k:Konto)-[z]->(m) RETURN k, z, m" },
        steps: [{ id: "p", type: "centrality", frame: "A", measure: "pageRank" }],
      },
      reduce: { shape: "graph", measure: "nodesBeyond", step: "p", beyond: "above", threshold: 0.25 },
      condition: { op: "gt", value: 3 },
      intervalSecs: 3600,
      forSecs: 0,
    }),
    then: "pause",
  },
  {
    name: "report",
    path: "reports",
    body: ({ admin, forms }) => ({
      name: "Monatsbericht",
      description: "Auch nach außen",
      dashboardId: forms.dashboard,
      panelIds: ["p1"],
      timeRange: TIME_RANGE,
      variables: { region: ["Süd"] },
      schedule: { kind: "cron", expression: "0 6 * * 1-5" },
      timeZone: "Europe/Berlin",
      formats: ["pdf", "csv"],
      language: "en",
      recipients: [{ userId: admin }, { email: "extern@example.org" }],
      paused: true,
    }),
  },
];

/** A data source is changed without its kind, against the time of its last change. */
function changeSource({ name, settings, secrets }, now) {
  return { method: "PATCH", body: { name, settings, secrets, expectedUpdatedAt: now.updatedAt } };
}

/** The last hour, as a panel asks for its data. */
export function lastHour() {
  return { from: Date.now() - HOUR, to: Date.now() };
}
