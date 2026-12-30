import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Locator } from "@playwright/test";
import { Api, unique } from "./support/api";
import { t } from "./support/i18n";
import { expect, signInOwner, test } from "./support/test";

/**
 * A panel that shows hourly averages says so below its drawing: in a small panel the note is one
 * line and covers nothing, and a visitor of a public link reads it without learning the source.
 */

const HOUR = 3_600;

/** The API of a Zabbix with one item, as far as hourly values need it. */
async function startZabbix(): Promise<{ server: Server; url: string }> {
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const call = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
      id: number;
      method: string;
      params: { time_from: number; time_till: number };
    };
    const item = {
      itemid: "1",
      name: "CPU load",
      key_: "system.cpu.load",
      value_type: "0",
      units: "",
      delay: "60",
      history: "31d",
      trends: "365d",
      hosts: [{ hostid: "1", host: "web-01" }],
    };
    let result: unknown = [];
    if (call.method === "item.get") result = [item];
    if (call.method === "trend.get") {
      const first = Math.ceil(call.params.time_from / HOUR);
      const last = Math.floor(Date.now() / 1000 / HOUR) - 1;
      result = Array.from({ length: Math.max(0, last - first + 1) }, (_, n) => ({
        itemid: "1",
        clock: String((first + n) * HOUR),
        value_avg: String(2 + Math.sin(n / 3)),
      }));
    }
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ jsonrpc: "2.0", result, id: call.id }));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  return { server, url: `http://127.0.0.1:${port}` };
}

/** The note stands on one line below the drawing, inside the panel, and leaves it its room. */
async function expectBelowTheDrawing(card: Locator, note: Locator): Promise<void> {
  await expect(card.locator("canvas").first()).toBeVisible();
  await expect(note).toBeVisible();
  const [chart, line, panel] = await Promise.all([
    card.locator(".panel-content__viz").boundingBox(),
    note.boundingBox(),
    card.boundingBox(),
  ]);
  if (chart === null || line === null || panel === null) throw new Error("no boxes");
  expect(line.y, "below the drawing").toBeGreaterThanOrEqual(chart.y + chart.height - 0.5);
  expect(line.y + line.height, "inside the panel").toBeLessThanOrEqual(panel.y + panel.height);
  expect(line.x + line.width, "inside the panel").toBeLessThanOrEqual(panel.x + panel.width);
  expect(line.height, "one line").toBeLessThan(24);
  expect(chart.height, "most of the panel is the drawing").toBeGreaterThan(line.height * 3);
}

test("a small panel says below its drawing that its values are hourly averages", async ({
  page,
}) => {
  const zabbix = await startZabbix();
  const owner = await Api.owner();
  try {
    const source = await owner.createSource(
      unique("Zabbix"),
      "zabbix",
      { url: zabbix.url },
      { apiToken: "e2e-token-0123456789" },
    );
    const id = await owner.createDashboard({
      schemaVersion: 1,
      title: unique("Load"),
      timeRange: { from: "now-24h", to: "now" },
      variables: [],
      panels: [
        {
          id: "load",
          type: "timeseries",
          title: "Load",
          grid: { x: 0, y: 0, w: 5, h: 4 },
          targets: [{ refId: "A", datasourceId: source, query: { itemid: "1", values: "trends" } }],
        },
      ],
    });
    await signInOwner(page);
    await page.goto(`/dashboards/${id}`);
    const card = page.locator('[data-panel-id="load"]');
    await expectBelowTheDrawing(card, card.getByText(t("datasources.reason.values.hourly_avg")));
  } finally {
    await owner.dispose();
    zabbix.server.closeAllConnections();
    await new Promise<void>((done) => zabbix.server.close(() => done()));
  }
});

test("a visitor of a public link reads the same note, which names no source", async ({ page }) => {
  // The routes answer as the server does for people without an account: the bare code
  // (server/src/sharing.rs, `public_response`).
  const token = "e2eValuesNotePublicLinkToken0123456789abcde";
  const base = `/api/public/dashboards/${token}`;
  const now = Date.now();
  await page.route(`**${base}`, (route) =>
    route.fulfill({
      json: {
        dashboard: {
          title: "Load",
          variables: [],
          rows: [],
          panels: [
            {
              id: "load",
              type: "timeseries",
              title: "Load",
              grid: { x: 0, y: 0, w: 5, h: 4 },
              transparent: false,
              targets: [{ refId: "A", hide: false }],
              options: {},
              fieldConfig: {},
            },
          ],
        },
        timeRange: { from: "now-24h", to: "now" },
        maxWindowMs: 7 * 24 * HOUR * 1000,
        expiresAt: now + 30 * 24 * HOUR * 1000,
        now,
      },
    }),
  );
  const clocks = Array.from({ length: 24 }, (_, n) => now - (24 - n) * HOUR * 1000);
  await page.route(`**${base}/panels/load/query`, (route) =>
    route.fulfill({
      json: {
        results: {
          A: {
            result: {
              shape: "frame",
              frame: {
                fields: [
                  { name: "time", type: "time", values: clocks },
                  { name: "Load", type: "number", values: clocks.map((_, n) => n % 5) },
                ],
                meta: {
                  rowsTruncated: false,
                  notices: [{ severity: "warning", code: "values.hourly_avg", text: "" }],
                },
              },
            },
          },
        },
      },
    }),
  );
  await page.goto(`/public/dashboards/${token}`);
  const card = page.getByRole("article", { name: "Load" });
  await expectBelowTheDrawing(card, card.getByText(t("datasources.reason.values.hourly_avg")));
  await expect(page.locator("body")).not.toContainText(/zabbix/i);
});
