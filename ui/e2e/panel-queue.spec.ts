import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Api, unique } from "./support/api";
import { expect, signInOwner, test } from "./support/test";

/** Each step gets its own limit, so a failure names the step instead of the test's timeout. */
const STEP_MS = 15_000;

/** A JSON API on a free loopback port that keeps every request waiting until `release`. */
async function startSlowApi(): Promise<{ server: Server; base: string; release: () => void }> {
  let released = false;
  const waiting: (() => void)[] = [];
  const server = createServer((_request, response) => {
    const answer = () => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify([{ city: "Hamburg" }]));
    };
    if (released) answer();
    else waiting.push(answer);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  return {
    server,
    base: `http://127.0.0.1:${port}/`,
    release: () => {
      released = true;
      for (const answer of waiting.splice(0)) answer();
    },
  };
}

test("panels of a slow source hold up neither other panels nor the page's own requests", async ({
  page,
}) => {
  const slow = await startSlowApi();
  const quick = await startSlowApi();
  quick.release();
  try {
    const owner = await Api.owner();
    let dashboardId = "";
    try {
      const slowId = await owner.createSource(unique("Slow"), "http_json", { url: slow.base });
      const quickId = await owner.createSource(unique("Quick"), "http_json", { url: quick.base });
      const panel = (title: string, datasourceId: string, y: number) => ({
        id: title.toLowerCase().replace(" ", "-"),
        type: "documents",
        title,
        grid: { x: 0, y, w: 24, h: 6 },
        targets: [{ refId: "A", datasourceId, query: { path: "orders" } }],
      });
      dashboardId = await owner.createDashboard({
        schemaVersion: 1,
        title: unique("Queue"),
        timeRange: { from: "now-1h", to: "now" },
        // More slow panels than the browser has connections, and the quick one below them all.
        panels: [
          ...Array.from({ length: 8 }, (_, i) => panel(`Slow ${i}`, slowId, i * 6)),
          panel("Quick", quickId, 48),
        ],
      });
    } finally {
      await owner.dispose();
    }

    await test.step("the quick panel answers while the slow ones still run", async () => {
      await signInOwner(page);
      await page.goto(`/dashboards/${dashboardId}`, { timeout: STEP_MS });
      await expect(page.getByRole("article", { name: "Quick", exact: true })).toContainText(
        "1 document.",
        { timeout: STEP_MS },
      );
      await expect(page.getByRole("article", { name: "Slow 0", exact: true })).toHaveAttribute(
        "aria-busy",
        "true",
      );
    });

    await test.step("another request of the page finds a connection", async () => {
      const status = await page.evaluate(async () => {
        const answer = await fetch("/api/me", { signal: AbortSignal.timeout(5_000) });
        return answer.status;
      });
      expect(status).toBe(200);
    });

    await test.step("every slow panel gets its answer in the end", async () => {
      slow.release();
      for (let i = 0; i < 8; i += 1) {
        await expect(page.getByRole("article", { name: `Slow ${i}`, exact: true })).toContainText(
          "1 document.",
          { timeout: STEP_MS },
        );
      }
    });
  } finally {
    for (const api of [slow, quick]) {
      // Kalzit keeps its connections open for reuse; close them, or close would wait for them.
      api.release();
      api.server.closeAllConnections();
      await new Promise<void>((done) => api.server.close(() => done()));
    }
  }
});
