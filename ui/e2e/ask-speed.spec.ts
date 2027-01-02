import type { CDPSession, Page } from "@playwright/test";
import { OWNER } from "./support/api";
import { aiInUse } from "./support/mocks";
import { expect, signInByRequest, test } from "./support/test";

const NOW = Date.now();
const ANSWERS = 50;

function messages(ds: string) {
  return Array.from({ length: ANSWERS }, (_, n) => {
    const values = Array.from({ length: 10 }, (_, row) => `Kunde ${n}-${row}`);
    const data = {
      shape: "frame",
      fields: [
        { name: "kunde", type: "string", values },
        { name: "umsatz", type: "number", values: values.map((_, row) => row * 100 + n) },
      ],
    };
    const record = {
      status: "ok",
      datasource: { id: ds, name: "Vertrieb", kind: "sqlite" },
      query: { sql: `SELECT kunde, umsatz FROM t WHERE n = ${n}` },
      durationMs: 84,
      results: [
        { refId: "A", datasourceId: ds, rows: 10, truncated: false, excludedValues: 0, data },
      ],
    };
    const text = `**Kunde ${n}** liegt vorn.\n\n- Nord liegt auf Platz drei.\n- Ost ist am schwächsten.\n\nDie übrigen Kunden folgen mit Abstand, und der Trend hält seit drei Monaten an.`;
    return [
      { seq: n * 2 + 1, role: "user", createdAt: NOW, content: { text: `Frage ${n}?` } },
      {
        seq: n * 2 + 2,
        role: "assistant",
        createdAt: NOW,
        content: {
          outcome: "ok",
          provider: { name: "Lokal", kind: "openai", model: "m", host: "h" },
          usage: { inputTokens: 1000, outputTokens: 50 },
          rounds: [
            { text: "", calls: [{ id: `c${n}`, name: "run_query", arguments: {}, record }] },
            { text, calls: [] },
          ],
        },
      },
    ];
  }).flat();
}

async function spent(cdp: CDPSession) {
  const { metrics } = await cdp.send("Performance.getMetrics");
  const of = (name: string) => (metrics.find((one) => one.name === name)?.value ?? 0) * 1000;
  return { script: of("ScriptDuration"), task: of("TaskDuration") };
}

async function open(page: Page, ds: string) {
  await aiInUse(page);
  const chat = {
    id: "fifty",
    title: "Fünfzig",
    createdAt: NOW,
    updatedAt: NOW,
    expiresAt: NOW + 1e9,
    datasourceIds: [],
    datasources: [],
  };
  await page.route(/\/ai\/chats(\?.*)?$/, (route) =>
    route.fulfill({ json: { items: [chat], retentionDays: 30 } }),
  );
  await page.route(/\/ai\/chats\/[^/?]+$/, (route) =>
    route.fulfill({ json: { ...chat, messages: messages(ds) } }),
  );
  // An answer of 200 parts, one every 20 ms.
  await page.addInitScript(() => {
    const real = window.fetch;
    window.fetch = async (input, init) => {
      if (init?.method !== "POST" || !String(input).endsWith("/messages")) {
        return real(input, init);
      }
      const encoder = new TextEncoder();
      const send = (event: string, data: unknown) =>
        encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      const body = new ReadableStream({
        async start(controller) {
          controller.enqueue(send("meta", { chatId: "fifty" }));
          for (let part = 0; part < 200; part++) {
            await new Promise((resolve) => setTimeout(resolve, 20));
            controller.enqueue(send("text", { text: `Wort ${part} und noch eines. ` }));
          }
          controller.enqueue(send("text", { text: "ENDE" }));
          controller.enqueue(send("done", { outcome: "ok" }));
          controller.close();
        },
      });
      return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
    };
  });
}

test("speed of a chat with 50 answers", async ({ page, world }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, world.sourceId);
  await signInByRequest(page, OWNER.email, OWNER.password);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  await page.goto("/ask?chat=fifty");
  await expect(page.getByRole("figure")).toHaveCount(ANSWERS);
  await page.waitForTimeout(1500);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const field = page.locator("textarea");
  await field.click();
  for (const round of [1, 2, 3]) {
    const before = await spent(cdp);
    const keys = await page.evaluate(async () => {
      const times: number[] = [];
      for (let key = 0; key < 60; key++) {
        const start = performance.now();
        document.execCommand("insertText", false, "a");
        await new Promise((resolve) => setTimeout(resolve, 0));
        times.push(performance.now() - start);
        await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
      }
      return times.sort((a, b) => a - b);
    });
    const after = await spent(cdp);
    console.log(
      `SPEED typing ${round}: per key median ${keys[30]?.toFixed(1)} ms, p95 ${keys[56]?.toFixed(1)} ms, script ${((after.script - before.script) / 60).toFixed(1)} ms, all work ${((after.task - before.task) / 60).toFixed(1)} ms`,
    );
  }
  await field.fill("Und jetzt?");
  const before = await spent(cdp);
  await page.keyboard.press("Enter");
  await expect(page.getByText("Wort 199 ")).toBeVisible({ timeout: 120_000 });
  const after = await spent(cdp);
  console.log(
    `SPEED streaming 200 parts: script ${((after.script - before.script) / 200).toFixed(1)} ms per part, all work ${((after.task - before.task) / 200).toFixed(1)} ms per part`,
  );
});
