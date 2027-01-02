import { mkdirSync } from "node:fs";
import type { Page } from "@playwright/test";
import { OWNER } from "./support/api";
import { aiInUse } from "./support/mocks";
import { expect, signInByRequest, test } from "./support/test";

test.use({ locale: "de-DE", timezoneId: "Europe/Berlin" });
const OUT = process.env.ASK_PICTURES ?? "ask-pictures";
mkdirSync(OUT, { recursive: true });
const DAY = 24 * 3600 * 1000;
const NOW = Date.now();
const SQL =
  "SELECT region, sum(betrag) AS umsatz, count(*) AS bestellungen\nFROM verkauf\nWHERE datum >= date('now', '-30 days')\nGROUP BY region\nORDER BY umsatz DESC";
const provider = { name: "Lokales Gateway", kind: "openai", model: "qwen3-30b", host: "127.0.0.1" };
const field = (name: string, type: string, values: unknown[]) => ({ name, type, values });
const table = [
  field("region", "string", ["Süd", "West", "Nord", "Ost"]),
  field("umsatz", "number", [53840.5, 47120, 41210.25, 29875]),
  field("bestellungen", "number", [412, 377, 301, 244]),
];
const days = Array.from({ length: 60 }, (_, i) => NOW - (60 - i) * DAY);
const series = [
  field("tag", "time", days),
  field(
    "umsatz",
    "number",
    days.map((_, i) => Math.round(4000 + 900 * Math.sin(i / 5) + i * 25)),
  ),
];
const nodes = {
  nodes: ["Anna", "Ben", "Cem", "Dora", "Emil"].map((name, i) => ({
    id: `n${i}`,
    labels: ["Person"],
    properties: { name },
  })),
  edges: [
    [0, 1],
    [0, 2],
    [1, 3],
    [2, 3],
    [3, 4],
  ].map(([a, b], i) => ({
    id: `e${i}`,
    type: "KENNT",
    from: `n${a}`,
    to: `n${b}`,
    properties: {},
  })),
};

interface Ask {
  ds: string;
}
function call(ds: Ask, data: unknown, rows: number, more: Record<string, unknown> = {}) {
  return {
    id: `c${Math.random()}`,
    name: "run_query",
    arguments: {},
    record: {
      status: "ok",
      datasource: { id: ds.ds, name: "Vertrieb", kind: "sqlite" },
      query: { sql: SQL },
      durationMs: 84,
      results: [
        {
          refId: "A",
          datasourceId: ds.ds,
          rows,
          truncated: false,
          excludedValues: 0,
          data,
          ...more,
        },
      ],
    },
  };
}
const usage = { inputTokens: 1830, outputTokens: 240, totalTokens: 2070 };
function pair(seq: number, text: string, content: Record<string, unknown>) {
  const at = NOW - DAY / 8 + seq * 60_000;
  return [
    { seq, role: "user", createdAt: at, content: { text } },
    {
      seq: seq + 1,
      role: "assistant",
      createdAt: at + 9000,
      content: { outcome: "ok", provider, usage, ...content },
    },
  ];
}
const schema = (ds: Ask) => ({
  id: "s1",
  name: "get_schema",
  arguments: {},
  record: { status: "ok", datasource: { id: ds.ds, name: "Vertrieb", kind: "sqlite" } },
});
const answers = (ds: Ask) => ({
  region: {
    rounds: [
      { text: "", calls: [schema(ds), call(ds, { shape: "frame", fields: table }, 4)] },
      {
        text: "**Süd liegt vorn**: In den letzten 30 Tagen kamen dort 53.840,50 zusammen, rund 14 % mehr als im Westen.\n\n- Nord liegt auf Platz drei.\n- Ost ist am schwächsten, mit 244 Bestellungen.",
        calls: [],
      },
    ],
    followUps: [
      "Wie war es im Monat davor?",
      "Welche Produkte tragen Süd?",
      "Zeig den Umsatz je Tag.",
    ],
  },
  time: {
    rounds: [
      { text: "", calls: [call(ds, { shape: "frame", fields: series }, 60)] },
      {
        text: "Der Umsatz steigt über die zwei Monate leicht und schwankt dabei etwa alle 30 Tage.",
        calls: [],
      },
    ],
  },
  cut: {
    rounds: [
      {
        text: "",
        calls: [
          call(
            ds,
            {
              shape: "frame",
              fields: [
                field(
                  "kunde",
                  "string",
                  Array.from({ length: 200 }, (_, i) => `Kunde ${i + 1}`),
                ),
                field(
                  "umsatz",
                  "number",
                  Array.from({ length: 200 }, (_, i) => 9000 - i * 37),
                ),
              ],
            },
            200,
            { truncated: true },
          ),
        ],
      },
      {
        text: "Die meisten Umsätze kommen von wenigen Kunden: Die ersten zehn stehen für fast ein Drittel.",
        calls: [],
      },
    ],
  },
  graph: {
    rounds: [
      { text: "", calls: [call(ds, { shape: "graph", ...nodes }, 5)] },
      { text: "Dora verbindet die beiden Gruppen: Alle Wege zu Emil führen über sie.", calls: [] },
    ],
  },
  failed: {
    rounds: [],
    outcome: "failed",
    error: {
      code: "upstream",
      reason: "ai.provider_timeout",
      message: "The provider did not answer.",
    },
  },
});
const CHATS = (ds: Ask) => {
  const a = answers(ds);
  return {
    "pic-answer": pair(
      1,
      "Welche Region hatte in den letzten 30 Tagen den meisten Umsatz?",
      a.region,
    ),
    "pic-long": [
      ...pair(1, "Welche Region hatte in den letzten 30 Tagen den meisten Umsatz?", {
        ...a.region,
        followUps: [],
      }),
      ...pair(3, "Zeig den Umsatz je Tag.", a.time),
      ...pair(5, "Wer verbindet die Kundengruppen?", a.graph),
      ...pair(7, "Und welche Kunden tragen das meiste?", {
        ...a.cut,
        followUps: ["Wie viele Kunden sind neu?"],
      }),
    ],
    "pic-error": pair(1, "Warum ist der Umsatz im Osten gefallen?", a.failed),
  } as Record<string, unknown[]>;
};

async function prepare(page: Page, sourceId: string) {
  await aiInUse(page);
  await page.route(/\/api\/me\/preferences$/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const answer = await route.fetch();
    return route.fulfill({ json: { ...((await answer.json()) as object), language: "de" } });
  });
  await page.route(/\/api\/orgs\/[^/]+\/datasources(\?.*)?$/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const answer = await route.fetch();
    const body = (await answer.json()) as
      | { items?: Record<string, unknown>[] }
      | Record<string, unknown>[];
    const items = Array.isArray(body) ? body : (body.items ?? []);
    const own = items.find((one) => one.id === sourceId) ?? {};
    const shown = [
      { ...own, name: "Vertrieb" },
      { ...own, id: "pic-metrics", name: "Metriken", kind: "prometheus" },
      { ...own, id: "pic-graph", name: "Kundennetz", kind: "neo4j" },
    ];
    return route.fulfill({ json: Array.isArray(body) ? shown : { ...body, items: shown } });
  });
  await page.route(/\/ai\/datasources(\?.*)?$/, async (route) => {
    const answer = await route.fetch();
    const body = (await answer.json()) as Record<string, unknown>;
    return route.fulfill({
      json: {
        ...body,
        items: [sourceId, "pic-metrics"].map((id) => ({ id, datasourceId: id, readable: true })),
        ids: [sourceId, "pic-metrics"],
        datasourceIds: [sourceId, "pic-metrics"],
      },
    });
  });
  const chats = CHATS({ ds: sourceId });
  const summary = (id: string, title: string, ago: number) => ({
    id,
    title,
    createdAt: NOW - ago,
    updatedAt: NOW - ago,
    expiresAt: NOW - ago + 30 * DAY,
    datasourceIds: [],
    datasources: [{ id: sourceId, name: "Vertrieb", kind: "sqlite" }],
  });
  const list = [
    summary("pic-answer", "Umsatz je Region", DAY / 24),
    summary("pic-long", "Umsatz, Kunden und ihr Netz", DAY / 10),
    summary("pic-error", "Umsatz im Osten", DAY * 1.2),
    summary("o1", "Retouren im September", DAY * 4),
    summary("o2", "Langsame Abfragen im Checkout", DAY * 12),
  ];
  await page.route(/\/ai\/chats(\?.*)?$/, (route) =>
    route.fulfill({ json: { items: list, retentionDays: 30 } }),
  );
  await page.route(/\/ai\/chats\/[^/?]+$/, (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1) ?? "";
    const one = list.find((chat) => chat.id === id) ?? list[0];
    return route.fulfill({ json: { ...one, messages: chats[id] ?? [] } });
  });
}

for (const scheme of ["light", "dark"] as const) {
  for (const width of [360, 1280, 2560]) {
    test(`pictures ${scheme} ${width}`, async ({ page, world, consoleGuard }) => {
      test.setTimeout(120_000);
      consoleGuard.allow(/GPU stall due to ReadPixels/);
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.setViewportSize({
        width,
        height: width === 360 ? 780 : width === 1280 ? 800 : 1300,
      });
      await prepare(page, world.sourceId);
      await signInByRequest(page, OWNER.email, OWNER.password);
      const shoot = async (name: string) => {
        await page.waitForTimeout(700);
        await page.screenshot({ path: `${OUT}/${name}-${width}-${scheme}.png` });
      };
      await page.goto("/ask");
      await expect(page.locator(".ask-start")).toBeVisible();
      await expect(page.getByText("Umsatz je Region").first()).toBeVisible();
      await shoot("1-leer");
      await page.goto("/ask?chat=pic-answer");
      await expect(page.getByRole("figure")).toBeVisible();
      await shoot("2-antwort");
      await page.getByRole("button", { name: /So wurde das beantwortet/ }).click();
      await shoot("3-antwort-schritte");
      await page.getByRole("button", { name: "Abfrage bearbeiten" }).click();
      await shoot("4-abfrage-bearbeiten");
      await page.goto("/ask?chat=pic-long");
      await expect(page.getByRole("figure").first()).toBeVisible();
      await shoot("5-langer-chat");
      const main = page.locator(".shell__main");
      await main.evaluate((box) => {
        box.scrollTo(0, 0);
        window.scrollTo(0, 0);
      });
      await shoot("6-langer-chat-anfang");
      await main.evaluate((box) => {
        box.scrollTo(0, box.scrollHeight * 0.45);
        window.scrollTo(0, document.documentElement.scrollHeight * 0.45);
      });
      await shoot("7-langer-chat-mitte");
      await page.goto("/ask?chat=pic-error");
      await expect(page.locator(".ask-answer [role=alert]")).toBeVisible();
      await shoot("8-fehler");
      await page.goto("/ask/history");
      await expect(page.getByText("Umsatz je Region").first()).toBeVisible();
      await shoot("9-verlauf");
    });
  }
}
