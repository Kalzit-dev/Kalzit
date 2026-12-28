import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeServer, TEST_USER } from "../../../test/fakeServer";
import { renderApp } from "../../../test/renderApp";
import { PG_ID } from "../../datasources/test/fakeDatasources";
import type { Turn } from "./api";
import { chatMessages, fakeChat } from "./test/fakeAiChat";

/*
 * The end of the conversation stays in view while an answer grows, whatever grows: the row with
 * Copy, Helpful and Not helpful comes after the last words, with no new step and no new message.
 * jsdom lays nothing out, so the page here is 3000 px of conversation in a 768 px window, and
 * the growth is reported by hand.
 */

const LENGTH = 3000;
/** Where the conversation ends on the page. */
let length = LENGTH;
let top = 0;
let intoView: ReturnType<typeof vi.fn<(options?: ScrollIntoViewOptions) => void>>;
let watchers: { boxes: Set<Element>; report: () => void }[];

beforeEach(() => {
  length = LENGTH;
  top = LENGTH - window.innerHeight;
  watchers = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      boxes = new Set<Element>();
      constructor(callback: ResizeObserverCallback) {
        watchers.push({
          boxes: this.boxes,
          report: () => callback([], this as unknown as ResizeObserver),
        });
      }
      observe(box: Element) {
        this.boxes.add(box);
      }
      unobserve(box: Element) {
        this.boxes.delete(box);
      }
      disconnect() {
        this.boxes.clear();
      }
    },
  );
  intoView = vi.fn();
  Element.prototype.scrollIntoView = intoView as unknown as Element["scrollIntoView"];
  Object.defineProperty(document.documentElement, "scrollTop", {
    configurable: true,
    get: () => top,
    set: (next: number) => {
      top = next;
    },
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(0, length - top, 100, 0),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  Reflect.deleteProperty(document.documentElement, "scrollTop");
});

/** The conversation got taller, with no new step and no new message. */
function grow() {
  const conversation = document.querySelector(".ask__messages");
  intoView.mockClear();
  length += 200;
  act(() => {
    for (const watcher of watchers) {
      if ([...watcher.boxes].some((box) => conversation?.contains(box))) watcher.report();
    }
  });
}

function scrollTo(next: number) {
  top = next;
  act(() => {
    document.dispatchEvent(new Event("scroll"));
  });
}

const TURN: Turn = {
  rounds: [
    {
      text: "",
      calls: [
        {
          id: "c1",
          name: "run_query",
          arguments: {},
          record: { status: "ok", query: { sql: "SELECT 1" } },
        },
      ],
    },
    { text: "Süd liegt vorn.", calls: [] },
  ],
  usage: { inputTokens: 1, outputTokens: 1 },
  provider: { name: "Lokal", kind: "openai", model: "modell-1", host: "llm.intern" },
  outcome: "ok",
};

async function openChat(path = "/ask?chat=c1") {
  const server = installFakeServer({
    signedIn: true,
    user: { ...TEST_USER, orgs: [{ id: "o1", name: "Org", role: "owner" }] },
  });
  server.areas.aiAdmin.status = {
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
      requests: 1,
      tokens: 5,
      requestsLimit: 0,
      tokensLimit: 0,
      orgTokensMonth: 0,
      orgTokensMonthLimit: 0,
    },
    maxRowsToModel: 200,
  };
  server.areas.aiChat.chats = [
    fakeChat({
      id: "c1",
      title: "Umsatz",
      messages: chatMessages("Wie hoch ist der Umsatz?", TURN),
    }),
  ];
  server.areas.aiChat.answer = {
    events: [
      { event: "text", data: { text: "Nord holt auf." } },
      { event: "done", data: { outcome: "ok" } },
    ],
    turn: { ...TURN, rounds: [{ text: "Nord holt auf.", calls: [] }] },
  };
  server.areas.aiAdmin.access = { [PG_ID]: { readable: true, excludedFields: [] } };
  const view = renderApp(path);
  await screen.findByRole("textbox", { name: "Question about your data" });
  if (path.includes("chat=")) await screen.findByText("Süd liegt vorn.");
  return view;
}

describe("the end of the conversation", () => {
  it("stays in view when the answer grows without a new step or message", async () => {
    await openChat();
    grow();
    expect(intoView).toHaveBeenCalledWith({ block: "nearest" });
  });

  it("lets a reader who scrolled up read on, and follows again once they are back", async () => {
    await openChat();
    scrollTo(LENGTH - window.innerHeight);
    scrollTo(500);
    grow();
    expect(intoView).not.toHaveBeenCalled();
    // Further down, but not at the end yet.
    scrollTo(900);
    grow();
    expect(intoView).not.toHaveBeenCalled();
    scrollTo(length - window.innerHeight);
    grow();
    expect(intoView).toHaveBeenCalled();
  });

  it("keeps what the reader opened in view", async () => {
    const { user } = await openChat();
    const call = document.querySelector(".ask-tool > summary") as HTMLElement;
    await user.click(call);
    grow();
    expect(intoView).not.toHaveBeenCalled();
    // Back at the end, the conversation is followed again.
    scrollTo(length - window.innerHeight);
    grow();
    expect(intoView).toHaveBeenCalled();
  });

  it("leaves a reader below the end where they are", async () => {
    await openChat();
    // A phone's page goes on below the conversation: its end is above the window.
    scrollTo(LENGTH + 100);
    grow();
    expect(intoView).not.toHaveBeenCalled();
  });

  it("goes to the end with a new question, wherever the reader was", async () => {
    const { user } = await openChat();
    scrollTo(LENGTH - window.innerHeight);
    scrollTo(500);
    await user.type(screen.getByRole("textbox", { name: "Question about your data" }), "Und Nord?");
    intoView.mockClear();
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(intoView).toHaveBeenCalledWith({ block: "end" });
    await screen.findByText("Nord holt auf.");
    grow();
    expect(intoView).toHaveBeenCalledWith({ block: "nearest" });
  });

  it("keeps the place of a reader who scrolled up when a new chat gets its address", async () => {
    const { user, location } = await openChat("/ask");
    // The answer waits until the reader has scrolled up.
    let answer = () => {};
    const waiting = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const answered = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST" && String(input).endsWith("/messages")) await waiting;
      return answered(input, init);
    });
    await user.type(screen.getByRole("textbox", { name: "Question about your data" }), "Und Nord?");
    await user.click(screen.getByRole("button", { name: "Send" }));
    scrollTo(LENGTH - window.innerHeight);
    scrollTo(500);
    answer();
    // With the address the page starts over from what was stored.
    await waitFor(() => expect(location().search).toMatchObject({ chat: "chat-1" }));
    await screen.findByText("Nord holt auf.");
    expect(top).toBe(500);
    grow();
    expect(intoView).not.toHaveBeenCalled();
  });

  it("lets go at the first small move up, although the end is still close", async () => {
    await openChat();
    scrollTo(LENGTH - window.innerHeight);
    scrollTo(LENGTH - window.innerHeight - 5);
    grow();
    expect(intoView).not.toHaveBeenCalled();
  });
});
