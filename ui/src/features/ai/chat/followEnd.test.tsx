import { act, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeServer, TEST_USER } from "../../../test/fakeServer";
import { renderApp } from "../../../test/renderApp";
import { chatMessages, fakeChat } from "./test/fakeAiChat";

/*
 * The end of the conversation stays in view while an answer grows, whatever grows: the row with
 * Copy, Helpful and Not helpful comes after the last words, with no new step and no new message.
 * jsdom lays nothing out, so the page here is 3000 px of conversation in a 768 px window, and
 * the growth is reported by hand.
 */

const LENGTH = 3000;
let top = 0;
let intoView: ReturnType<typeof vi.fn<(options?: ScrollIntoViewOptions) => void>>;
let watchers: { boxes: Set<Element>; report: () => void }[];

beforeEach(() => {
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
  vi.spyOn(document.documentElement, "scrollTop", "get").mockImplementation(() => top);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(0, LENGTH - top, 100, 0),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

/** The conversation got taller, with no new step and no new message. */
function grow() {
  const conversation = document.querySelector(".ask__messages");
  intoView.mockClear();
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

async function openChat() {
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
      messages: chatMessages("Wie hoch ist der Umsatz?", {
        rounds: [{ text: "Süd liegt vorn.", calls: [] }],
        usage: { inputTokens: 1, outputTokens: 1 },
        provider: { name: "Lokal", kind: "openai", model: "modell-1", host: "llm.intern" },
        outcome: "ok",
      }),
    }),
  ];
  renderApp("/ask?chat=c1");
  await screen.findByText("Süd liegt vorn.");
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
    scrollTo(LENGTH - window.innerHeight);
    grow();
    expect(intoView).toHaveBeenCalled();
  });

  it("lets go at the first small move up, although the end is still close", async () => {
    await openChat();
    scrollTo(LENGTH - window.innerHeight);
    scrollTo(LENGTH - window.innerHeight - 5);
    grow();
    expect(intoView).not.toHaveBeenCalled();
  });
});
