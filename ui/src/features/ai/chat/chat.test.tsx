import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { failWhile } from "../../../test/failWhile";
import { installFakeServer, TEST_USER } from "../../../test/fakeServer";
import { renderApp } from "../../../test/renderApp";
import { emptyModel } from "../../dashboards/model";
import { addDashboard } from "../../dashboards/test/fakeDashboards";
import { PG_ID, PROM_ID } from "../../datasources/test/fakeDatasources";
import type { ChatView, ToolRecord, Turn } from "./api";
import { type AskSource, choiceOf } from "./sources";
import { CHAT_T0, chatMessages, fakeChat } from "./test/fakeAiChat";
import { addCall, addText, daysLeft, queriesRun, queryText, setRecord, stepsOf } from "./turn";

const USABLE = {
  enabled: true,
  usable: true,
  orgProvidersAllowed: true,
  noticeAcknowledged: true,
  provider: {
    id: "p1",
    name: "Lokal",
    kind: "openai",
    model: "modell-1",
    host: "llm.intern",
    scope: "server",
    endpoint: "llm.intern:11434",
    leavesNetwork: false,
    leavesNetworkEstimated: true,
    usable: true,
    reachable: true,
    noticeAcknowledged: true,
  },
  usage: {
    requests: 46,
    tokens: 500,
    requestsLimit: 200,
    tokensLimit: 0,
    orgTokensMonth: 0,
    orgTokensMonthLimit: 0,
  },
  maxRowsToModel: 200,
};

const QUESTION = "Question about your data";

const QUERY_RECORD: ToolRecord = {
  status: "ok",
  datasource: { id: PG_ID, name: "Sales DB", kind: "postgres" },
  query: { sql: "SELECT region, sum(betrag) AS umsatz FROM bestellungen GROUP BY region" },
  results: [
    {
      refId: "A",
      datasourceId: PG_ID,
      rows: 2,
      truncated: false,
      excludedValues: 1,
      data: {
        shape: "frame",
        fields: [
          { name: "region", values: ["Nord", "Süd"] },
          { name: "umsatz", values: [412, 538] },
        ],
      },
    },
  ],
  durationMs: 84,
};

const TURN: Turn = {
  rounds: [
    {
      text: "",
      calls: [
        { id: "c1", name: "run_query", arguments: { datasourceId: PG_ID }, record: QUERY_RECORD },
      ],
    },
    { text: "Süd liegt vorn.", calls: [] },
  ],
  usage: { inputTokens: 1200, outputTokens: 34 },
  provider: { name: "Lokal", kind: "openai", model: "modell-1", host: "llm.intern" },
  outcome: "ok",
};

function open(
  path: string,
  status: Record<string, unknown> | null,
  role = "owner",
  isServerAdmin = false,
  fill?: (server: ReturnType<typeof installFakeServer>) => void,
) {
  const server = installFakeServer({
    signedIn: true,
    user: { ...TEST_USER, isServerAdmin, orgs: [{ id: "o1", name: "Org", role }] },
  });
  if (status !== null) {
    server.areas.aiAdmin.status = status;
  }
  server.areas.aiAdmin.access = {
    [PG_ID]: { readable: true, excludedFields: ["kunden.email"] },
  };
  fill?.(server);
  return { server, ...renderApp(path) };
}

describe("Ask: parts", () => {
  it("builds the same steps from a stored answer and from streamed events", () => {
    const stored = stepsOf(TURN);
    expect(stored.map((step) => step.kind)).toEqual(["call", "text"]);
    let live = addCall([], { id: "c1", name: "run_query", arguments: { datasourceId: PG_ID } });
    expect(queriesRun(live)).toBe(0);
    live = setRecord(live, "c1", QUERY_RECORD);
    live = addText(addText(live, "Süd liegt "), "vorn.");
    expect(live).toEqual(stored);
    expect(queriesRun(live)).toBe(1);
  });

  it("reads the query text and the days a chat has left", () => {
    expect(queryText({ sql: "SELECT 1" })).toBe("SELECT 1");
    expect(queryText({ collection: "orders", pipeline: "[]" })).toContain('"collection"');
    const day = 24 * 3600 * 1000;
    expect(daysLeft(CHAT_T0 + 3 * day, CHAT_T0)).toBe(3);
    expect(daysLeft(CHAT_T0 + 1, CHAT_T0)).toBe(1);
    expect(daysLeft(CHAT_T0 - 1, CHAT_T0)).toBe(0);
  });
});

/** What the provider streams for `TURN`. */
const EVENTS = [
  { event: "meta", data: { chatId: "chat-1", provider: USABLE.provider } },
  { event: "tool", data: { id: "c1", name: "run_query", arguments: { datasourceId: PG_ID } } },
  { event: "toolResult", data: { id: "c1", record: QUERY_RECORD } },
  { event: "text", data: { text: "Süd liegt " } },
  { event: "text", data: { text: "vorn." } },
  { event: "done", data: { usage: TURN.usage, outcome: "ok", toolCalls: 1 } },
];

/** A promise that is resolved by hand. */
function gate() {
  let open = () => {};
  const until = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { until, open };
}

/** Keeps every request that `holds` waiting until the gate opens; the fake server answers then. */
function holdRequests(holds: (url: string, method: string) => boolean) {
  const { until, open: release } = gate();
  const answered = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (holds(String(input), init?.method ?? "GET")) {
        await until;
      }
      return answered(input, init);
    }),
  );
  return { release };
}

const READS_SOURCES = /\/datasources(\?|$)/;
const fieldText = () =>
  (screen.getByRole("textbox", { name: QUESTION }) as HTMLTextAreaElement).value;

/** An answer as stored, opened at its address. */
function openTurn(
  turn: Turn,
  role = "owner",
  question = "Umsatz?",
  fill?: (server: ReturnType<typeof installFakeServer>, chat: ChatView) => void,
) {
  return open("/ask?chat=c-old", USABLE, role, false, (server) => {
    const chat = fakeChat({
      id: "c-old",
      title: "Umsatz",
      messages: chatMessages(question, structuredClone(turn)),
    });
    server.areas.aiChat.chats = [chat];
    fill?.(server, chat);
  });
}

const answerTo = (question: string) =>
  screen.findByRole("article", { name: `Answer to: ${question}` });

/** A result of `count` rows of which the model got the first `sent`. */
function rowsRecord(count: number, truncated = false): ToolRecord {
  return {
    ...QUERY_RECORD,
    results: [
      {
        refId: "A",
        datasourceId: PG_ID,
        rows: count,
        truncated,
        excludedValues: 0,
        data: {
          shape: "frame",
          fields: [
            {
              name: "kunde",
              type: "string",
              values: Array.from({ length: count }, (_, index) => `Kunde ${index + 1}`),
            },
          ],
        },
      },
    ],
  };
}

const turnWith = (record: ToolRecord, extra: Partial<Turn> = {}): Turn => ({
  rounds: [
    { text: "", calls: [{ id: "c1", name: "run_query", arguments: {}, record }] },
    { text: "So ist es.", calls: [] },
  ],
  outcome: "ok",
  ...extra,
});

describe("Ask: the page", () => {
  it("has no entry and no page while AI is off", async () => {
    const { server } = open("/ask", null);
    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeTruthy();
    await waitFor(() =>
      expect(server.calls.some((call) => call.path.endsWith("/ai/status"))).toBe(true),
    );
    expect(screen.queryByRole("link", { name: /^Ask/ })).toBeNull();
  });

  it("starts with what can be asked, of which sources, and the last chats", async () => {
    const { user } = open("/ask", USABLE, "owner", false, (server) => {
      server.areas.aiChat.chats = [fakeChat({ id: "c-old", title: "Umsatz je Region" })];
    });
    const nav = await screen.findByRole("navigation", { name: "Main navigation" });
    expect(await within(nav).findByRole("link", { name: "Ask Beta" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Ask", level: 1 })).toBeTruthy();
    const sources = await screen.findByRole("region", { name: "Sources you can ask" });
    expect(within(sources).getByText("Sales DB")).toBeTruthy();
    expect(within(sources).getByText(/^AI may not read/)).toBeTruthy();
    expect(
      within(await screen.findByRole("region", { name: "Recent" })).getByRole("link", {
        name: "Umsatz je Region",
      }),
    ).toBeTruthy();
    // A suggestion goes into the field to be read first; nothing is sent.
    await user.click(screen.getByRole("button", { name: "What is in Sales DB?" }));
    const field = screen.getByRole("textbox", { name: QUESTION }) as HTMLTextAreaElement;
    expect(field.value).toBe("What is in Sales DB?");
    expect(document.activeElement).toBe(field);
  });

  it("says where to open a source when none is, only to who may", async () => {
    open("/ask", USABLE, "owner", false, (server) => {
      server.areas.aiAdmin.access = {};
    });
    const none = await screen.findByRole("region", { name: "No source is open to AI yet" });
    expect(within(none).getByRole("link", { name: "To the data sources" })).toBeTruthy();
  });

  it("shows no history where chats are not kept", async () => {
    open("/ask", USABLE, "owner", false, (server) => {
      server.areas.aiChat.retentionDays = 0;
    });
    await screen.findByRole("textbox", { name: QUESTION });
    await waitFor(() => expect(screen.queryByRole("button", { name: "History" })).toBeNull());
  });

  it("offers New chat in the top bar and the chats by day in a drawer", async () => {
    const { user } = open("/ask", USABLE, "owner", false, (server) => {
      server.areas.aiChat.chats = [
        fakeChat({ id: "now", title: "Heute gefragt", updatedAt: Date.now() }),
        fakeChat({ id: "old", title: "Lange her" }),
      ];
    });
    await screen.findByRole("textbox", { name: QUESTION });
    const bar = document.querySelector(".top-bar") as HTMLElement;
    expect(within(bar).getByRole("link", { name: "New chat" }).getAttribute("href")).toBe("/ask");
    await user.click(await within(bar).findByRole("button", { name: "History" }));
    const drawer = await screen.findByRole("dialog", { name: "History" });
    const today = await within(drawer).findByRole("region", { name: "Today" });
    expect(within(today).getByRole("link", { name: "Heute gefragt" })).toBeTruthy();
    const older = within(drawer).getByRole("region", { name: "Older" });
    expect(within(older).getByRole("link", { name: "Lange her" })).toBeTruthy();
    await user.type(within(drawer).getByRole("searchbox", { name: "Search chats" }), "lange");
    await waitFor(() => expect(within(drawer).queryByText("Heute gefragt")).toBeNull());
    await user.click(await within(drawer).findByRole("link", { name: "Lange her" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "History" })).toBeNull());
  });

  it("says that the chats could not be loaded, not that there are none", async () => {
    const { user } = open("/ask", USABLE);
    await screen.findByRole("textbox", { name: QUESTION });
    const outage = failWhile(/\/ai\/chats\?q=/);
    await user.click(await screen.findByRole("button", { name: "History" }));
    const drawer = await screen.findByRole("dialog", { name: "History" });
    await user.type(within(drawer).getByRole("searchbox"), "x");
    expect(await within(drawer).findByText("The chats could not be loaded.")).toBeTruthy();
    expect(within(drawer).queryByText("No chats yet.")).toBeNull();
    outage.mend();
    await user.click(within(drawer).getByRole("button", { name: "Try again" }));
    expect(await within(drawer).findByText("No chat matches the search.")).toBeTruthy();
  });
});

describe("Ask: the composer", () => {
  async function facts(user: ReturnType<typeof open>["user"]) {
    await user.click(await screen.findByRole("button", { name: /modell-1 · in the own network/ }));
    return screen.findByRole("dialog", { name: "Model and data" });
  }
  const ownProvider = { ...USABLE, provider: { ...USABLE.provider, scope: "org" } };

  it("names the model and where data goes, with the whole of it on demand", async () => {
    const { user } = open("/ask", USABLE);
    const box = await facts(user);
    expect(within(box).getByText("Lokal · modell-1")).toBeTruthy();
    expect(within(box).getByText("llm.intern:11434")).toBeTruthy();
    expect(within(box).getByText("Last check passed")).toBeTruthy();
    expect(
      within(box).getByText("By its address in the own network; a gateway there may forward"),
    ).toBeTruthy();
  });

  it.each([
    // Under the server's provider: who chooses it, and the organization's own page.
    ["an organization admin", USABLE, "admin", false, "/admin/org/ai"],
    ["an organization admin with an own provider", ownProvider, "admin", false, "/admin/org/ai"],
    // Also without the right to change the organization's settings.
    ["a server admin", USABLE, "viewer", true, "/admin/server/ai"],
    ["a server admin who runs the organization", ownProvider, "owner", true, "/admin/org/ai"],
  ] as const)("links %s only to the page they can open", async (_, status, role, root, href) => {
    const { user } = open("/ask", status, role, root);
    const links = within(await facts(user)).getAllByRole("link", { name: /^Settings > AI/ });
    expect(links.map((link) => link.getAttribute("href"))).toEqual([href]);
  });

  it.each([
    [
      { ...USABLE, orgProvidersAllowed: false },
      "admin",
      false,
      "Server administrators choose model and provider.",
    ],
    [ownProvider, "viewer", true, "This organization’s administrators choose its provider."],
    [USABLE, "viewer", false, undefined],
  ] as const)(
    "says who chooses the provider where there is no page to open",
    async (status, role, root, text) => {
      const { user } = open("/ask", status, role, root);
      const box = await facts(user);
      expect(within(box).queryByRole("link", { name: /^Settings > AI/ })).toBeNull();
      if (text === undefined) {
        expect(within(box).queryByText(/choose/)).toBeNull();
      } else {
        expect(within(box).getByText(text)).toBeTruthy();
      }
    },
  );

  it("asks all open sources, or those chosen; a closed one says why it cannot be", async () => {
    const { server, user } = open("/ask", USABLE, "owner", false, (fake) => {
      fake.areas.aiAdmin.access[PROM_ID] = { readable: true, excludedFields: [] };
    });
    const sources = await screen.findByRole("button", {
      name: "Sources for this chat: All sources open to AI",
    });
    await user.click(sources);
    await user.click(await screen.findByRole("menuitemcheckbox", { name: /Metrics/ }));
    await user.keyboard("{Escape}");
    expect(
      await screen.findByRole("button", { name: "Sources for this chat: Sales DB" }),
    ).toBeTruthy();
    await user.type(screen.getByRole("textbox", { name: QUESTION }), "Frage{Enter}");
    await waitFor(() => expect(server.areas.aiChat.asks).toHaveLength(1));
    expect(server.areas.aiChat.asks[0]?.body.datasourceIds).toEqual([PG_ID]);
  });

  it("does not send a question to no source at all", async () => {
    const { server, user } = open("/ask", USABLE, "owner", false, (fake) => {
      fake.areas.aiAdmin.access[PROM_ID] = { readable: true, excludedFields: [] };
    });
    await user.click(await screen.findByRole("button", { name: /^Sources for this chat/ }));
    await user.click(await screen.findByRole("menuitemcheckbox", { name: /Metrics/ }));
    await user.click(screen.getByRole("menuitemcheckbox", { name: /Sales DB/ }));
    await user.keyboard("{Escape}");
    await user.type(screen.getByRole("textbox", { name: QUESTION }), "Frage{Enter}");
    expect((await screen.findAllByText("Choose at least one source.")).length).toBeGreaterThan(0);
    expect(server.areas.aiChat.asks).toHaveLength(0);
  });

  it("asks about a dashboard chosen as context, and takes it off again", async () => {
    const { server, user } = open("/ask", USABLE);
    addDashboard(server.areas.dashboards, "d-region", emptyModel("Umsatz nach Region"));
    const pick = async () => {
      await user.click(await screen.findByRole("button", { name: "Context" }));
      const box = await screen.findByRole("dialog", { name: "Choose a context" });
      expect(document.activeElement).toBe(within(box).getByRole("searchbox"));
      await user.click(await within(box).findByRole("button", { name: "Umsatz nach Region" }));
    };
    await pick();
    await user.click(screen.getByRole("button", { name: "Remove the dashboard context" }));
    expect(screen.queryByText("Umsatz nach Region")).toBeNull();
    await pick();
    await user.type(screen.getByRole("textbox", { name: QUESTION }), "Was fällt auf?{Enter}");
    await waitFor(() => expect(server.areas.aiChat.asks).toHaveLength(1));
    expect(server.areas.aiChat.asks[0]?.body.dashboardId).toBe("d-region");
  });

  it("says that the dashboards to choose from could not be loaded, and loads them", async () => {
    const { server, user } = open("/ask", USABLE);
    addDashboard(server.areas.dashboards, "d-region", emptyModel("Umsatz nach Region"));
    const button = await screen.findByRole("button", { name: "Context" });
    const outage = failWhile(/\/dashboards(\?|$)/);
    await user.click(button);
    const box = await screen.findByRole("dialog", { name: "Choose a context" });
    expect(await within(box).findByText("The dashboards could not be loaded.")).toBeTruthy();
    expect(within(box).queryByText("No dashboard matches.")).toBeNull();
    outage.mend();
    await user.click(within(box).getByRole("button", { name: "Try again" }));
    expect(await within(box).findByRole("button", { name: "Umsatz nach Region" })).toBeTruthy();
  });

  it("says how many requests are left only when few are", async () => {
    open("/ask", { ...USABLE, usage: { ...USABLE.usage, requests: 188 } });
    expect(await screen.findByText("12 requests left today")).toBeTruthy();
  });

  it("sends nothing once the daily limit is used up, and says why", async () => {
    const { server, user } = open("/ask", {
      ...USABLE,
      usage: { ...USABLE.usage, requests: 200 },
    });
    await user.type(await screen.findByRole("textbox", { name: QUESTION }), "Frage{Enter}");
    expect(
      (await screen.findAllByText(/You used your 200 AI calls for today/)).length,
    ).toBeGreaterThan(0);
    expect(server.areas.aiChat.asks).toHaveLength(0);
  });
});

describe("Ask: asking", () => {
  it("asks for the notice, then shows words, result and one line, and keeps the chat", async () => {
    const { server, user, location } = open("/ask", { ...USABLE, noticeAcknowledged: false });
    server.areas.aiChat.answer = { events: EVENTS, turn: TURN };
    const field = (await screen.findByRole("textbox", { name: QUESTION })) as HTMLTextAreaElement;
    await user.type(field, "Umsatz je Region?{Enter}");
    const notice = await screen.findByRole("dialog", { name: "Before you use AI" });
    expect(within(notice).getByText(/For “Ask”, your questions/)).toBeTruthy();
    // Closing it sends nothing and keeps the question.
    await user.keyboard("{Escape}");
    expect(field.value).toBe("Umsatz je Region?");
    expect(server.areas.aiChat.asks).toHaveLength(0);
    await user.type(field, "{Enter}");
    await user.click(await screen.findByRole("button", { name: "Got it" }));

    const answer = await answerTo("Umsatz je Region?");
    expect(await within(answer).findByText("Süd liegt vorn.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Umsatz je Region?", level: 2 })).toBeTruthy();
    const result = within(answer).getByRole("figure", { name: "Result: Table, 2 rows" });
    expect(within(result).getByRole("cell", { name: "Süd" })).toBeTruthy();
    // The query is there, one press away.
    const how = await within(answer).findByRole("button", { name: /How this was answered/ });
    expect(how.getAttribute("aria-expanded")).toBe("false");
    expect(how.textContent).toContain("Sales DB · 1 query, read-only");
    await user.click(how);
    expect(within(answer).getByRole("button", { name: "Copy the query" })).toBeTruthy();
    expect(answer.textContent).toContain("SELECT region, sum(betrag)");
    expect(answer.textContent).toContain("2 rows, 1 values excluded");
    expect(answer.textContent).toContain("1,234 tokens");
    expect(server.areas.aiChat.asks).toEqual([
      {
        chatId: "chat-1",
        body: { text: "Umsatz je Region?", datasourceIds: [], language: "en" },
      },
    ]);
    // The new chat gets its address, and the answer stays the same element.
    await waitFor(() => expect(location().search).toEqual({ chat: "chat-1" }));
    expect(answer.isConnected).toBe(true);
    expect(await within(answer).findByRole("button", { name: "Helpful" })).toBeTruthy();
  });

  it("keeps what is typed while the first answer of a new chat comes (DATA-30)", async () => {
    const { server, user, location } = open("/ask", USABLE);
    const { until, open: finish } = gate();
    server.areas.aiChat.answer = { events: EVENTS, turn: TURN, until };
    const field = (await screen.findByRole("textbox", { name: QUESTION })) as HTMLTextAreaElement;
    await user.type(field, "Erste Frage{Enter}");
    await screen.findByRole("button", { name: "Stop" });
    await user.type(field, "Und die zweite");
    finish();
    await waitFor(() => expect(location().search).toEqual({ chat: "chat-1" }));
    await screen.findByRole("button", { name: "Helpful" });
    const now = screen.getByRole("textbox", { name: QUESTION }) as HTMLTextAreaElement;
    expect(now.value).toBe("Und die zweite");
    expect(document.activeElement).toBe(now);
  });

  it("starts over for another chat and for a new one, without the draft", async () => {
    const { server, user } = openTurn(TURN);
    server.areas.aiChat.chats.push(fakeChat({ id: "c-2", title: "Anderer" }));
    await answerTo("Umsatz?");
    await user.type(screen.getByRole("textbox", { name: QUESTION }), "Entwurf");
    await user.click(screen.getByRole("link", { name: "New chat" }));
    await screen.findByRole("heading", { name: "Ask your data" });
    expect((screen.getByRole("textbox", { name: QUESTION }) as HTMLTextAreaElement).value).toBe("");
  });

  const REFUSAL = {
    status: 429,
    code: "rate_limited",
    reason: "ai.limit_user_requests",
    params: { max: "200" },
  };

  it("gives a refused question back to the field with the reason", async () => {
    const { server, user } = open("/ask", USABLE);
    server.areas.aiChat.answer = { refusal: REFUSAL };
    const field = (await screen.findByRole("textbox", { name: QUESTION })) as HTMLTextAreaElement;
    await user.type(field, "Noch eine Frage{Enter}");
    expect(await screen.findByText(/You used your 200 AI calls for today/)).toBeTruthy();
    expect(field.value).toBe("Noch eine Frage");
  });

  it("never writes over what was typed when a question is refused (DATA-31)", async () => {
    const { server, user } = open("/ask", USABLE);
    const { until, open: refuse } = gate();
    server.areas.aiChat.answer = { refusal: REFUSAL, until };
    const field = (await screen.findByRole("textbox", { name: QUESTION })) as HTMLTextAreaElement;
    await user.type(field, "Erste Frage{Enter}");
    await waitFor(() => expect(server.areas.aiChat.asks).toHaveLength(1));
    await user.type(field, "Schon die zweite");
    refuse();
    expect(await screen.findByText("Not sent: Erste Frage")).toBeTruthy();
    expect(field.value).toBe("Schon die zweite");
    // The refused one is asked again from the notice; the field stays as it is.
    server.areas.aiChat.answer = { events: EVENTS, turn: TURN };
    await user.click(screen.getByRole("button", { name: "Ask again" }));
    await answerTo("Erste Frage");
    expect(field.value).toBe("Schon die zweite");
  });

  it("begins a new chat when the server deleted this one", async () => {
    const { server, user, location } = openTurn(TURN);
    await answerTo("Umsatz?");
    server.areas.aiChat.chats = [];
    server.areas.aiChat.answer = { events: EVENTS, turn: TURN };
    await user.type(screen.getByRole("textbox", { name: QUESTION }), "Und jetzt?{Enter}");
    await answerTo("Und jetzt?");
    expect(screen.getByText("This chat was deleted. Your question starts a new one.")).toBeTruthy();
    await waitFor(() => expect(location().search).toEqual({ chat: "chat-1" }));
    expect(screen.queryByRole("heading", { name: "Umsatz?" })).toBeNull();
  });

  it("stops with Escape and keeps what came", async () => {
    const { server, user } = open("/ask", USABLE);
    server.areas.aiChat.answer = {
      events: EVENTS.slice(0, 4),
      turn: { ...TURN, outcome: "stopped" },
      hang: true,
    };
    const field = await screen.findByRole("textbox", { name: QUESTION });
    await user.type(field, "Umsatz?{Enter}");
    expect(await screen.findByText(/Süd liegt/)).toBeTruthy();
    await user.type(field, "{Escape}");
    expect(await screen.findByText("Stopped. What arrived until then is kept.")).toBeTruthy();
    expect(screen.getByText("Answer stopped")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Ask again" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  });

  it("keeps a question asked right after a stop, while the stopped answer is stored", async () => {
    const { server, user } = openTurn(TURN);
    await answerTo("Umsatz?");
    const late = gate();
    server.areas.aiChat.answer = {
      events: EVENTS.slice(0, 4),
      turn: { ...TURN, outcome: "stopped" },
      hang: true,
      storedAfter: late.until,
    };
    const field = screen.getByRole("textbox", { name: QUESTION });
    await user.type(field, "Erste{Enter}");
    const first = await answerTo("Erste");
    await within(first).findByText(/Süd liegt/);
    await user.type(field, "{Escape}");
    const second = gate();
    server.areas.aiChat.answer = { events: EVENTS, turn: TURN, until: second.until };
    await user.type(field, "Zweite{Enter}");
    await answerTo("Zweite");
    // The stopped one stays where it was, and its answer settles under the one that runs.
    expect(within(first).getByText(/Süd liegt/)).toBeTruthy();
    late.open();
    await waitFor(() => expect(server.areas.aiChat.asks).toHaveLength(2));
    expect(await within(first).findByRole("button", { name: "Helpful" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Zweite", level: 2 })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
    second.open();
    expect(
      await within(await answerTo("Zweite")).findByRole("button", { name: "Helpful" }),
    ).toBeTruthy();
    const talk = screen.getByRole("region", { name: "Conversation" });
    expect(
      within(talk)
        .getAllByRole("heading", { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual(["Umsatz?", "Erste", "Zweite"]);
  });

  it("gives a question back that was stopped before the server had it", async () => {
    const { server, user, location } = open("/ask", USABLE);
    const held = holdRequests((url, method) => method === "POST" && url.endsWith("/ai/chats"));
    const field = await screen.findByRole("textbox", { name: QUESTION });
    await user.type(field, "Umsatz je Region?{Enter}");
    await screen.findByRole("button", { name: "Stop" });
    await user.keyboard("{Escape}");
    held.release();
    await waitFor(() => expect(fieldText()).toBe("Umsatz je Region?"));
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Ask your data" })).toBeTruthy();
    expect(server.areas.aiChat.asks).toHaveLength(0);
    expect(location().search).toEqual({});
    // The chat made for it takes the next try.
    await user.type(field, "{Enter}");
    await answerTo("Umsatz je Region?");
    expect(server.areas.aiChat.chats).toHaveLength(1);
  });

  it("keeps the chat when only what a question names is not found", async () => {
    const { server, user } = openTurn(TURN);
    await answerTo("Umsatz?");
    server.areas.aiChat.answer = { refusal: { status: 404, code: "not_found" } };
    await user.type(screen.getByRole("textbox", { name: QUESTION }), "Und jetzt?{Enter}");
    await waitFor(() => expect(fieldText()).toBe("Und jetzt?"));
    expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
    expect(server.areas.aiChat.chats.map((chat) => chat.id)).toEqual(["c-old"]);
    expect(screen.queryByText(/This chat was deleted/)).toBeNull();
    expect(screen.getByRole("heading", { name: "Umsatz?", level: 2 })).toBeTruthy();
  });

  it("starts over with New chat while the first answer of a new chat is written", async () => {
    const { server, user } = open("/ask", USABLE);
    server.areas.aiChat.answer = { events: EVENTS.slice(0, 4), turn: TURN, hang: true };
    await user.type(await screen.findByRole("textbox", { name: QUESTION }), "Umsatz?{Enter}");
    await screen.findByText(/Süd liegt/);
    await user.click(screen.getByRole("link", { name: "New chat" }));
    expect(await screen.findByRole("heading", { name: "Ask your data" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    expect(screen.queryByText(/Süd liegt/)).toBeNull();
  });

  it("sends nothing unasked: the notice stays open while it is saved", async () => {
    const { server, user } = open("/ask", { ...USABLE, noticeAcknowledged: false });
    const held = holdRequests((url, method) => method !== "GET" && url.includes("/ai/notice"));
    await user.type(await screen.findByRole("textbox", { name: QUESTION }), "Umsatz?{Enter}");
    await user.click(await screen.findByRole("button", { name: "Got it" }));
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog", { name: "Before you use AI" })).toBeTruthy();
    held.release();
    await waitFor(() => expect(server.areas.aiChat.asks).toHaveLength(1));
  });

  it("closes a menu of the composer with Escape without stopping the answer", async () => {
    const { server, user } = open("/ask", USABLE);
    server.areas.aiChat.answer = { events: [], turn: TURN, hang: true };
    await user.type(await screen.findByRole("textbox", { name: QUESTION }), "Frage{Enter}");
    expect(await screen.findByRole("button", { name: "Stop" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Context" }));
    await screen.findByRole("dialog", { name: "Choose a context" });
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Choose a context" })).toBeNull(),
    );
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
  });

  it("offers questions to go on with under the last answer, into the field", async () => {
    const { user } = openTurn({ ...TURN, followUps: ["Und im Vorjahr?"] });
    const answer = await answerTo("Umsatz?");
    await user.click(within(answer).getByRole("button", { name: "Und im Vorjahr?" }));
    expect(fieldText()).toBe("Und im Vorjahr?");
    // What is written already stays: the suggestion stands below it.
    await user.type(screen.getByRole("textbox", { name: QUESTION }), " Nur Süd.");
    await user.click(within(answer).getByRole("button", { name: "Und im Vorjahr?" }));
    expect(fieldText()).toBe("Und im Vorjahr? Nur Süd.\nUnd im Vorjahr?");
  });
});

describe("Ask: which sources a question goes to", () => {
  const both = (server: ReturnType<typeof installFakeServer>) => {
    server.areas.aiAdmin.access[PROM_ID] = { readable: true, excludedFields: [] };
  };
  const source = (id: string, open = true): AskSource => ({
    id,
    name: id,
    kind: "postgres",
    open,
    mayQuery: true,
  });
  const choose = (fields: Partial<Parameters<typeof choiceOf>[0]>) =>
    choiceOf({
      sources: [source("a"), source("b"), source("c", false)],
      state: "ready",
      picked: null,
      stored: [],
      isNew: true,
      ...fields,
    });

  it("names none only where the person sees that all are asked", () => {
    expect(choose({})).toMatchObject({ chosen: ["a", "b"], send: [], create: [] });
    expect(choose({ picked: ["a", "b"] })).toMatchObject({ send: [] });
    expect(choose({ picked: ["a"] })).toMatchObject({ send: ["a"], create: ["a"] });
    // What the chat holds stays named, also while it happens to be every open source.
    expect(choose({ stored: ["a", "b"], isNew: false }).send).toEqual(["a", "b"]);
    // The only open one, chosen by a link, is no "all".
    expect(choose({ sources: [source("a")], picked: ["a"] }).send).toEqual(["a"]);
  });

  it.each(["loading", "failed"] as const)("sends no empty list while the lists are %s", (state) => {
    const nothing = { sources: [], state };
    expect(choose(nothing)).toMatchObject({ send: undefined, create: undefined, blocked: state });
    expect(choose({ ...nothing, isNew: false })).toMatchObject({ send: undefined });
    expect(choose({ ...nothing, isNew: false }).blocked).toBeUndefined();
    expect(choose({ ...nothing, picked: ["a"] })).toMatchObject({ send: ["a"], create: ["a"] });
    expect(choose({ ...nothing, stored: ["a"], isNew: false }).send).toEqual(["a"]);
    expect(choose({ ...nothing, stored: undefined, isNew: false }).blocked).toBe("loading");
  });

  it("asks nothing once every chosen source is gone", () => {
    expect(choose({ stored: ["gone"], isNew: false })).toMatchObject({
      send: undefined,
      blocked: "none",
    });
    expect(choose({ picked: [] }).blocked).toBe("none");
    expect(choose({ stored: ["gone", "b"], isNew: false }).send).toEqual(["b"]);
  });

  it("asks the source of a link, also before the lists are there", async () => {
    const { server, user } = open(
      `/ask?source=${PG_ID}&q=Umsatz`,
      USABLE,
      "owner",
      false,
      (fake) => {
        both(fake);
        holdRequests((url, method) => method === "GET" && READS_SOURCES.test(url));
      },
    );
    await user.type(await screen.findByRole("textbox", { name: QUESTION }), "{Enter}");
    await waitFor(() => expect(server.areas.aiChat.asks).toHaveLength(1));
    expect(server.areas.aiChat.asks[0]?.body.datasourceIds).toEqual([PG_ID]);
    expect(server.areas.aiChat.chats[0]?.datasourceIds).toEqual([PG_ID]);
  });

  it("waits with a new question until the lists are there", async () => {
    let held = { release: () => {} };
    const { server, user } = open("/ask", USABLE, "owner", false, (fake) => {
      both(fake);
      held = holdRequests((url, method) => method === "GET" && READS_SOURCES.test(url));
    });
    const field = await screen.findByRole("textbox", { name: QUESTION });
    await user.type(field, "Umsatz?{Enter}");
    expect(
      (await screen.findAllByText("The data sources are still loading.")).length,
    ).toBeGreaterThan(0);
    expect(fieldText()).toBe("Umsatz?");
    expect(server.areas.aiChat.chats).toHaveLength(0);
    held.release();
    await screen.findByRole("button", { name: "Sources for this chat: All sources open to AI" });
    await user.type(field, "{Enter}");
    await waitFor(() => expect(server.areas.aiChat.asks).toHaveLength(1));
  });

  it("says that the lists could not be loaded and asks nothing until they are", async () => {
    let outage = { mend: () => {} };
    const { server, user } = open("/ask", USABLE, "owner", false, () => {
      outage = failWhile(READS_SOURCES);
    });
    const field = await screen.findByRole("textbox", { name: QUESTION });
    await screen.findAllByText("The data sources could not be loaded.");
    await user.type(field, "Umsatz?{Enter}");
    expect(server.areas.aiChat.chats).toHaveLength(0);
    outage.mend();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(screen.queryByText("The data sources could not be loaded.")).toBeNull(),
    );
    await user.type(field, "{Enter}");
    await waitFor(() => expect(server.areas.aiChat.asks).toHaveLength(1));
    expect(server.areas.aiChat.asks[0]?.body.datasourceIds).toEqual([]);
  });

  it("does not ask every source when the chosen one is gone and the answer is tried again", async () => {
    const failed: Turn = {
      rounds: [],
      outcome: "failed",
      error: { code: "ai_error", message: "The provider did not answer." },
    };
    const { server, user } = openTurn(failed, "owner", "Umsatz?", (fake, chat) => {
      both(fake);
      chat.datasourceIds = ["gone"];
    });
    const answer = await answerTo("Umsatz?");
    await screen.findByRole("button", { name: /^Sources for this chat/ });
    await user.click(within(answer).getByRole("button", { name: "Try again" }));
    const note = (await screen.findByText("Not sent: Umsatz?")).closest("[role=alert]");
    expect(note?.textContent).toContain("Choose at least one source.");
    expect(server.areas.aiChat.asks).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: /^Sources for this chat/ }));
    await user.click(await screen.findByRole("menuitemcheckbox", { name: /Sales DB/ }));
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Ask again" }));
    await waitFor(() => expect(server.areas.aiChat.asks).toHaveLength(1));
    expect(server.areas.aiChat.asks[0]?.body.datasourceIds).toEqual([PG_ID]);
  });

  it("keeps the sources of the chat for the next question and after a failure", async () => {
    const { server, user } = openTurn(TURN, "owner", "Umsatz?", (fake, chat) => {
      both(fake);
      chat.datasourceIds = [PG_ID];
    });
    await answerTo("Umsatz?");
    server.areas.aiChat.answer = {
      events: [],
      turn: { rounds: [], outcome: "failed", error: { code: "ai_error", message: "no" } },
    };
    await user.type(screen.getByRole("textbox", { name: QUESTION }), "Und jetzt?{Enter}");
    const answer = await answerTo("Und jetzt?");
    await user.click(await within(answer).findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(server.areas.aiChat.asks).toHaveLength(2));
    expect(server.areas.aiChat.asks.map((one) => one.body.datasourceIds)).toEqual([
      [PG_ID],
      [PG_ID],
    ]);
  });
});

describe("Ask: an answer", () => {
  it("opens its query in Explore without running it", async () => {
    const { server, user, location } = openTurn(TURN);
    const answer = await answerTo("Umsatz?");
    const before = server.areas.datasources.queries.length;
    await user.click(within(answer).getByRole("button", { name: "Open in Explore" }));
    await waitFor(() => expect(location().pathname).toBe("/explore"));
    expect(server.areas.datasources.queries.length).toBe(before);
  });

  it("is rated, and a second press takes the rating back", async () => {
    const { server, user } = openTurn(TURN);
    const answer = await answerTo("Umsatz?");
    const helpful = within(answer).getByRole("button", { name: "Helpful" });
    await user.click(helpful);
    await waitFor(() => expect(helpful.getAttribute("aria-pressed")).toBe("true"));
    await user.click(within(answer).getByRole("button", { name: "Not helpful" }));
    await user.click(within(answer).getByRole("button", { name: "Not helpful" }));
    await waitFor(() =>
      expect(server.areas.aiChat.ratings).toEqual([
        { chatId: "c-old", seq: 2, rating: "helpful" },
        { chatId: "c-old", seq: 2, rating: "notHelpful" },
        { chatId: "c-old", seq: 2, rating: null },
      ]),
    );
    expect(helpful.getAttribute("aria-pressed")).toBe("false");
  });

  it("shows the model's Markdown as text and elements, never as HTML", async () => {
    openTurn({
      rounds: [
        {
          text: '**Süd** liegt vorn.\n\n- Nord stabil\n- Ost fällt\n\n<img src="x" onerror="alert(1)">\n\nSiehe [Bericht](https://evil.example/x?d=1) und [Start](/dashboards).',
          calls: [],
        },
      ],
      outcome: "ok",
    });
    const answer = await answerTo("Umsatz?");
    expect((await within(answer).findByText("Süd")).tagName).toBe("STRONG");
    expect(within(answer).getAllByRole("listitem")).toHaveLength(2);
    expect(answer.querySelector("img")).toBeNull();
    expect(within(answer).getByText(/<img src="x"/)).toBeTruthy();
    // A link that leaves Kalzit is text with its host; one inside Kalzit stays a link.
    expect(within(answer).queryByRole("link", { name: "Bericht" })).toBeNull();
    expect(within(answer).getByText("(evil.example)")).toBeTruthy();
    expect(within(answer).getByRole("link", { name: "Start" }).getAttribute("href")).toBe(
      "/dashboards",
    );
  });

  it("shows ten rows first, then all the model got", async () => {
    const { user } = openTurn(turnWith(rowsRecord(25)));
    const answer = await answerTo("Umsatz?");
    expect(within(answer).getAllByRole("row")).toHaveLength(11);
    await user.click(within(answer).getByRole("button", { name: "Show all 25 rows" }));
    expect(within(answer).getAllByRole("row")).toHaveLength(26);
  });

  it("loads all rows for reading only: nothing goes to a model or into the chat", async () => {
    const { server, user } = openTurn(turnWith(rowsRecord(12, true)));
    const answer = await answerTo("Umsatz?");
    expect(within(answer).getByText(/First 12 rows, as the model got them/)).toBeTruthy();
    const queries = server.areas.datasources.queries.length;
    const before = server.calls.length;
    await user.click(within(answer).getByRole("button", { name: "Load all rows" }));
    expect(await within(answer).findByText(/not stored, not sent to a model/)).toBeTruthy();
    expect(server.areas.datasources.queries.length).toBe(queries + 1);
    expect(server.areas.datasources.queries.at(-1)?.queries).toEqual([
      { refId: "A", datasourceId: PG_ID, query: QUERY_RECORD.query },
    ]);
    expect(
      server.calls
        .slice(before)
        .filter((call) => call.path.includes("/ai/") && call.method !== "GET"),
    ).toEqual([]);
    await user.click(within(answer).getByRole("button", { name: "Back to the first 12" }));
    expect(within(answer).queryByText(/not stored, not sent/)).toBeNull();
  });

  it("leads to the dashboard for the rest of a panel's rows", async () => {
    openTurn(
      turnWith({
        ...rowsRecord(12, true),
        query: undefined,
        dashboard: { id: "d1", title: "Vertrieb", panelId: "p1", panelTitle: "Kunden" },
      }),
    );
    const answer = await answerTo("Umsatz?");
    expect(within(answer).getByText(/First 12 rows, as the model got them/)).toBeTruthy();
    // Its variables and steps are the dashboard's: run without them it would be another result.
    expect(within(answer).queryByRole("button", { name: "Load all rows" })).toBeNull();
    expect(within(answer).getByRole("button", { name: "Open the dashboard" })).toBeTruthy();
  });

  it("says how many of the loaded rows are drawn, and where all are", async () => {
    const { user, location } = openTurn(turnWith(rowsRecord(12, true)));
    const answer = await answerTo("Umsatz?");
    const answered = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method !== "POST" || !String(input).endsWith("/query")) {
          return answered(input, init);
        }
        const values = Array.from({ length: 1001 }, (_, index) => `Kunde ${index + 1}`);
        const frame = { fields: [{ name: "kunde", type: "string", values }] };
        return new Response(
          JSON.stringify({ results: { A: { result: { shape: "frame", frame } } } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }),
    );
    await user.click(within(answer).getByRole("button", { name: "Load all rows" }));
    expect(await within(answer).findByText(/1,000 of 1,001 rows are shown\./)).toBeTruthy();
    const result = within(answer).getByRole("figure");
    expect(within(result).getAllByRole("row")).toHaveLength(1001);
    await user.click(within(result).getByRole("button", { name: "Open in Explore" }));
    await waitFor(() => expect(location().pathname).toBe("/explore"));
  });

  it("keeps the change to a query while its line is closed", async () => {
    const { user } = openTurn(TURN);
    const answer = await answerTo("Umsatz?");
    const how = within(answer).getByRole("button", { name: /How this was answered/ });
    await user.click(how);
    await user.click(within(answer).getByRole("button", { name: "Edit the query" }));
    const editor = await within(answer).findByRole("region", { name: "Edit the query" });
    await user.click(how);
    expect(how.getAttribute("aria-expanded")).toBe("false");
    await user.click(how);
    expect(within(answer).getByRole("region", { name: "Edit the query" })).toBe(editor);
  });

  it("shows a result over time as a time series, or as a table", async () => {
    const { user } = openTurn(
      turnWith({
        ...QUERY_RECORD,
        results: [
          {
            refId: "A",
            rows: 3,
            truncated: false,
            excludedValues: 0,
            data: {
              shape: "frame",
              fields: [
                { name: "tag", type: "time", values: [CHAT_T0, CHAT_T0 + 1000, CHAT_T0 + 2000] },
                { name: "umsatz", type: "number", values: [1, 3, 2] },
              ],
            },
          },
        ],
      }),
    );
    const answer = await answerTo("Umsatz?");
    expect(
      within(answer).getByRole("figure", { name: "Result: Time series, 3 rows" }),
    ).toBeTruthy();
    await user.click(within(answer).getByRole("radio", { name: "Table" }));
    const table = within(answer).getByRole("table");
    // Number columns are marked to be end-aligned; the others are not.
    const numeric = (name: string) =>
      within(table).getByRole("columnheader", { name }).classList.contains("table__number");
    expect(numeric("umsatz")).toBe(true);
    expect(numeric("tag")).toBe(false);
  });

  it("runs a changed query without asking the model, and says whose text it is", async () => {
    const { server, user } = openTurn(TURN);
    server.areas.aiChat.changeAnswer = rowsRecord(3);
    const answer = await answerTo("Umsatz?");
    await user.click(within(answer).getByRole("button", { name: /How this was answered/ }));
    await user.click(within(answer).getByRole("button", { name: "Edit the query" }));
    const editor = await within(answer).findByRole("region", { name: "Edit the query" });
    await user.click(within(editor).getByRole("button", { name: "Run" }));
    expect(await within(answer).findByText("The text belongs to the first query.")).toBeTruthy();
    expect(server.areas.aiChat.changes).toEqual([
      { chatId: "c-old", seq: 2, callId: "c1", query: QUERY_RECORD.query },
    ]);
    expect(server.areas.aiChat.asks).toHaveLength(0);
    expect(within(answer).getByRole("cell", { name: "Kunde 3" })).toBeTruthy();
    expect(answer.textContent).toContain("changed by you, read-only");
    // Back and forth between the two, and a new answer about the changed result.
    await user.click(within(answer).getByRole("button", { name: "Back to the first query" }));
    expect(within(answer).getByRole("cell", { name: "Süd" })).toBeTruthy();
    await user.click(within(answer).getByRole("button", { name: "To the changed query" }));
    await user.click(within(answer).getByRole("button", { name: "Summarize again" }));
    await waitFor(() =>
      expect(server.areas.aiChat.asks).toEqual([
        { chatId: "c-old", body: { resultId: "r1", language: "en" } },
      ]),
    );
    expect(await answerTo("Summarize again: result of the changed query")).toBeTruthy();
  });

  it("becomes a panel of a dashboard without leaving the chat", async () => {
    const { server, user, location } = openTurn(TURN, "owner", "Umsatz je Region?");
    addDashboard(server.areas.dashboards, "d-region", emptyModel("Umsatz nach Region"));
    const answer = await answerTo("Umsatz je Region?");
    await user.click(within(answer).getByRole("button", { name: "Save as panel…" }));
    const dialog = await screen.findByRole("dialog", { name: "Save as panel" });
    expect((within(dialog).getByLabelText("Title") as HTMLInputElement).value).toBe(
      "Umsatz je Region",
    );
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Choose a dashboard.")).toBeTruthy();
    await user.click(await within(dialog).findByRole("combobox", { name: "Dashboard" }));
    await user.click(await screen.findByRole("option", { name: "Umsatz nach Region" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Panel saved")).toBeTruthy();
    expect(location().pathname).toBe("/ask");
    const stored = server.areas.dashboards.dashboards.find((one) => one.id === "d-region");
    expect(stored?.versions.at(-1)?.model.panels).toMatchObject([
      {
        type: "table",
        title: "Umsatz je Region",
        targets: [{ refId: "A", datasourceId: PG_ID, query: QUERY_RECORD.query }],
      },
    ]);
  });

  it("offers viewers neither saving nor changing nor Explore", async () => {
    openTurn(TURN, "viewer");
    const answer = await answerTo("Umsatz?");
    expect(within(answer).queryByRole("button", { name: /^Save as panel/ })).toBeNull();
    expect(within(answer).queryByRole("button", { name: "Open in Explore" })).toBeNull();
    expect(within(answer).getByRole("button", { name: "Copy the answer" })).toBeTruthy();
  });

  it("shows a withheld result and a stopped answer as such", async () => {
    openTurn({
      rounds: [
        {
          text: "",
          calls: [
            {
              id: "c1",
              name: "run_query",
              arguments: {},
              record: { ...QUERY_RECORD, withheld: true, results: [] },
            },
            { id: "c2", name: "get_schema", arguments: {} },
          ],
        },
      ],
      outcome: "stopped",
    });
    const result = await screen.findByRole("figure", { name: "Result: hidden" });
    expect(within(result).getByText(/No longer available/)).toBeTruthy();
    expect(screen.getByText("Stopped. What arrived until then is kept.")).toBeTruthy();
    expect(screen.queryByText(/Answer withheld/)).toBeNull();
  });

  it("shows a failed call in plain words with the code as a technical detail", async () => {
    openTurn({
      rounds: [
        {
          text: "",
          calls: [
            {
              id: "c1",
              name: "run_query",
              arguments: {},
              record: {
                status: "error",
                error: {
                  code: "datasource_error",
                  message: "server text",
                  reason: "ai.error_withheld",
                  params: { cause: "postgres.query_failed" },
                },
              },
            },
          ],
        },
      ],
      outcome: "ok",
    });
    const answer = await answerTo("Umsatz?");
    // Said beside the words; the closed steps below name it once more.
    const [text] = within(answer).getAllByText(/^The data source reported an error\. /);
    expect(text?.textContent).not.toContain("query_failed");
    const [code] = within(answer).getAllByText("postgres.query_failed · datasource_error");
    expect(code?.parentElement?.textContent).toMatch(/^Technical details: /);
  });

  it("offers to ask again after a failure, and admins the settings", async () => {
    const failed: Turn = {
      rounds: [],
      provider: { name: "Lokal", kind: "openai", model: "modell-1", host: "llm.intern" },
      outcome: "failed",
      error: { code: "ai_error", message: "The provider did not answer." },
    };
    const { server, user } = openTurn(failed);
    const answer = await answerTo("Umsatz?");
    expect(within(answer).getByRole("alert").textContent).toContain("tell an administrator");
    expect(within(answer).queryByRole("button", { name: "Helpful" })).toBeNull();
    expect(within(answer).getByRole("button", { name: /What happened/ })).toBeTruthy();
    await user.click(within(answer).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(server.areas.aiChat.asks[0]?.body.text).toBe("Umsatz?"));
  });

  it("says why the words of an answer are withheld and offers none of its queries", async () => {
    openTurn({
      rounds: [
        {
          text: "",
          calls: [
            {
              id: "c1",
              name: "run_query",
              arguments: {},
              record: { ...QUERY_RECORD, query: undefined },
            },
          ],
        },
        { text: "", calls: [] },
      ],
      outcome: "ok",
      withheld: true,
    });
    const answer = await answerTo("Umsatz?");
    expect(
      within(answer).getByText(
        "Answer withheld because access to its data changed. The remaining results are shown as the rules apply now.",
      ),
    ).toBeTruthy();
    // The result as the rules allow now stays; nothing of the model's is offered to save.
    expect(within(answer).getByText("Süd")).toBeTruthy();
    expect(within(answer).queryByRole("button", { name: /^Save as panel/ })).toBeNull();
  });
});

describe("Ask: all chats", () => {
  it("lists the chats with when they are deleted, and deletes one after a confirmation", async () => {
    const { server, user } = open("/ask/history", USABLE);
    const day = 24 * 3600 * 1000;
    server.areas.aiChat.chats = [
      fakeChat({
        id: "a",
        title: "Umsatz je Region",
        expiresAt: Date.now() + 29.5 * day,
        datasources: [{ id: PG_ID, name: "Sales DB", kind: "postgres" }],
      }),
      fakeChat({ id: "b", title: "Retouren im September", expiresAt: Date.now() + 2.5 * day }),
    ];
    expect(await screen.findByRole("heading", { name: "History", level: 1 })).toBeTruthy();
    expect(
      await screen.findByText(/Chats are deleted 30 days after their last message/),
    ).toBeTruthy();
    expect(await screen.findByRole("link", { name: "Umsatz je Region" })).toBeTruthy();
    expect(screen.getByText(/ · Sales DB · 30 days left$/)).toBeTruthy();
    expect(screen.getByText(/ · 3 days left$/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Delete Retouren im September" }));
    const confirm = await screen.findByRole("dialog", { name: "Delete the chat?" });
    await user.click(within(confirm).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(server.areas.aiChat.chats.map((chat) => chat.id)).toEqual(["a"]));
    await waitFor(() => expect(screen.queryByText("Retouren im September")).toBeNull());

    await user.click(screen.getByRole("button", { name: "Delete all" }));
    const all = await screen.findByRole("dialog", { name: "Delete all chats?" });
    await user.click(within(all).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(server.areas.aiChat.chats).toEqual([]));
    expect(await screen.findByText("No chats yet.")).toBeTruthy();
  });
});
